import http from 'node:http'
import https from 'node:https'
import { hideThinking, hideToken } from './chat-text.mjs'

export const LIMITS = { answerBytes: 16 * 1024 * 1024, lineBytes: 1024 * 1024, checkMs: 8000, sshMs: 20_000, requestMs: 30_000, longMs: 600_000, silenceMs: 120_000 }
export const IDLE_MS = 60_000 // an unused connection is closed, so none is found dead after a pause
const OLDEST = [0, 5, 0]
export const MASK = '[token]'
const FOREVER_MS = 10 * 365 * 24 * 3600 * 1000 // Ollama writes "until unloaded" as a date 292 years ahead

export class OllamaError extends Error {
  constructor(kind, message, status) {
    super(message)
    this.name = 'OllamaError'
    this.kind = kind
    if (status) this.status = status
  }
}

// Some errors come with a command that a person can run in a terminal.
export const inWords = ({ message, command }) => command ? `${message} ${command}` : message

export function canonicalName(name) {
  const path = name.trim().toLowerCase().replace(/^https?:\/\//, '')
  const colon = path.lastIndexOf(':')
  const tagged = colon > path.lastIndexOf('/')
  const parts = (tagged ? path.slice(0, colon) : path).split('/')
  const model = parts.pop()
  const namespace = parts.pop() ?? 'library'
  return `${parts.join('/') || 'registry.ollama.ai'}/${namespace}/${model}:${tagged ? path.slice(colon + 1) : 'latest'}`
}

export const redact = (text, token) => token ? text.replaceAll(token, MASK) : text

const jsonBytes = char => {
  const code = char.codePointAt(0)
  if (code < 0x20) return '\b\t\n\f\r'.includes(char) ? 2 : 6
  if (char === '"' || char === '\\') return 2
  if (code < 0x80) return 1
  if (code < 0x800) return 2
  if (code >= 0xd800 && code < 0xe000) return 6
  return code < 0x10000 ? 3 : 4
}

export function cutText(text, bytes) {
  let end = 0
  for (const char of text) {
    bytes -= jsonBytes(char)
    if (bytes < 0) return text.slice(0, end)
    end += char.length
  }
  return text
}

const NETWORK = {
  ECONNREFUSED: 'Nothing answers at this address and port.',
  ENOTFOUND: 'This host name is not known.',
  EAI_AGAIN: 'The host name could not be looked up.',
  EHOSTUNREACH: 'The host cannot be reached.',
  ENETUNREACH: 'The network cannot be reached.',
  ETIMEDOUT: 'The host did not answer in time.'
}

function networkError(error) {
  if (error instanceof OllamaError) return error
  if (error.code?.startsWith('HPE_')) return new OllamaError('not-ollama', 'Something else answers at this address.')
  if (error.code === 'ECONNRESET' || error.code === 'EPIPE') return new OllamaError('lost', 'The connection was closed before the answer was complete.')
  return new OllamaError('unreachable', NETWORK[error.code] ?? `The server cannot be reached (${error.code ?? 'unknown error'}).`)
}

const late = () => new OllamaError('timeout', 'The server did not answer in time.')
const notOllama = () => new OllamaError('not-ollama', 'The answer is not one that Ollama gives.')
export const cancelled = () => new OllamaError('cancelled', 'Cancelled.')
const string = value => typeof value === 'string' && value ? value : undefined
const number = value => Number.isFinite(value) ? value : undefined
const object = value => value && typeof value === 'object' ? value : {}
// Fields a server does not send are left out.
const known = fields => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined))

// With `atOnce` a new connection takes a request before it is through, as that of `ssh` does.
export function createClient({ base, agent, atOnce, token, limits = LIMITS }) {
  const url = new URL(base)
  const secure = url.protocol === 'https:'
  if (secure && !agent) throw new Error('An https address needs an agent that asks the computer about certificates.')
  if (token && !secure) throw new Error('A token is only sent over https.')
  agent ??= () => new http.Agent({ keepAlive: true, maxSockets: 1, timeout: IDLE_MS })
  const root = url.pathname.replace(/\/$/, '')

  // Every text of every answer passes here, so the token cannot come back in a server's words.
  // `success` ends a pull and is no text to show.
  const parse = text => JSON.parse(text, (key, value) =>
    typeof value === 'string' && !(key === 'status' && value === 'success') ? redact(value, token) : value)

  // A name or digest that held the token has lost its real characters and could act on another
  // model, so such a model is left out and counted.
  function usable(models, fields) {
    if (!Array.isArray(models)) throw notOllama()
    const list = models.map(object)
      .map(m => known({ name: string(m.name) ?? string(m.model), digest: string(m.digest), ...fields(m) }))
      .filter(m => m.name)
    if (models.length && !list.length) throw notOllama()
    const kept = list.filter(m => !token || !`${m.name} ${m.digest}`.includes(MASK))
    return Object.assign(kept, { hidden: list.length - kept.length })
  }

  function serverError(status, text) {
    let message
    try {
      const { error } = object(parse(text))
      message = string(error) ?? string(object(error).message)
    } catch {}
    return new OllamaError('server', message?.slice(0, 2000) ?? `The server reported an error${status ? ` (${status})` : ''}.`, status)
  }

  function statusError(response) {
    const status = response.statusCode
    if (status >= 300 && status < 400) {
      let host = ''
      // An address is written in small letters once it is read, so the token is looked for in both forms.
      try { host = ` to ${redact(new URL(redact(response.headers.location, token), url).host, token?.toLowerCase())}` } catch {}
      return new OllamaError('redirect', `The server redirects${host}. Redirects are not followed.`, status)
    }
    if (status === 401 || status === 403) return new OllamaError('signin', 'The server asks for a sign-in.', status)
  }

  // One agent with one queue: a request starts when the one before it has let go of its connection,
  // because Node's agent does not hold `maxSockets` while a connection is still being checked.
  function connection(role) {
    const pool = agent(role)
    const running = new Set()
    const queue = { free: Promise.resolve() }
    let closed = false

    function send(options, released) {
      const { method, path, body, ms, silenceMs, onLine, raw, signal } = options
      return new Promise((resolve, reject) => {
        const start = Date.now()
        const stop = new AbortController()
        const payload = body && JSON.stringify(body)
        let timer
        let request
        let stale = false // so it is sent a second time
        // The first outcome counts. The turn ends later, when the socket is free or gone.
        const fail = error => {
          reject(networkError(error))
          request.destroy()
          stop.abort()
        }
        const again = async () => {
          const yes = await may(options)
          const left = start + ms - Date.now()
          if (yes && left > 0) return send({ ...options, ms: left }, released)
          released()
          throw yes ? late() : cancelled()
        }
        const go = async () => {
          if (!await may(options, atOnce && !request.reusedSocket ? 0 : undefined)) return fail(cancelled())
          if (!request.destroyed) request.end(payload)
        }
        const watch = time => {
          clearTimeout(timer)
          timer = setTimeout(() => fail(late()), time)
        }
        const abort = () => fail(cancelled())
        try {
          request = (secure ? https : http).request({
            protocol: url.protocol, hostname: url.hostname.replace(/^\[|\]$/g, ''), port: url.port || undefined, path: root + path, method, agent: pool,
            headers: {
              accept: 'application/json',
              ...payload && { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) },
              ...token && { authorization: `Bearer ${token}` }
            },
            cancel: stop.signal // an agent that takes a while to connect has to give up and call back when this aborts
          })
        } catch (error) {
          reject(networkError(error))
          return released()
        }
        request.on('error', error => {
          // The server closed the kept connection in the moment the request went out. Reading twice changes nothing.
          stale = method === 'GET' && request.reusedSocket && !request.res && ['ECONNRESET', 'EPIPE'].includes(error.code)
          if (!stale) reject(networkError(error))
        })
        request.on('close', () => {
          clearTimeout(timer)
          signal?.removeEventListener('abort', abort)
          running.delete(fail)
          if (stale && !stop.signal.aborted) return again().then(resolve, reject)
          reject(new OllamaError('lost', 'The connection was closed before the answer was complete.'))
          released()
        })
        request.on('response', response => {
          const status = response.statusCode
          response.on('error', () => {})
          const refused = statusError(response)
          if (refused) return fail(refused)
          const lines = onLine && status < 300
          const limit = lines ? limits.lineBytes : limits.answerBytes
          let chunks = []
          let size = 0
          let done = false
          const add = chunk => {
            size += chunk.length
            if (size > limit) {
              fail(new OllamaError('too-large', 'The answer was too large and was ended.'))
              return false
            }
            chunks.push(chunk)
            return true
          }
          const take = () => {
            const text = Buffer.concat(chunks).toString()
            chunks = []
            size = 0
            return text
          }
          const line = () => {
            const text = take()
            if (!text.trim()) return
            let event
            try { event = object(raw ? JSON.parse(text) : parse(text)) } catch {
              return fail(new OllamaError('lost', 'The connection was closed before the answer was complete.'))
            }
            if (event.error !== undefined) return fail(serverError(undefined, text))
            const complete = () => {
              done = true
              resolve()
              watch(1000) // the server has said its last word, it only has to end the answer
            }
            try { onLine(event, { complete, watch }) } catch (error) { // nobody else would catch it here
              reject(error)
              fail(error)
            }
          }
          response.on('data', chunk => {
            if (!lines) return add(chunk)
            if (done) return
            if (!raw) watch(silenceMs)
            let start = 0
            for (let end; (end = chunk.indexOf(10, start)) >= 0; start = end + 1) {
              if (!add(chunk.subarray(start, end))) return
              line()
              if (done || request.destroyed) return
            }
            add(chunk.subarray(start))
          })
          response.on('end', () => {
            if (lines) return line()
            if (status >= 200 && status < 300) resolve(take())
            else reject(serverError(status, take()))
          })
        })
        running.add(fail)
        signal?.addEventListener('abort', abort, { once: true })
        watch(silenceMs ?? ms)
        // Nothing is sent before `end`, and a connection can take long, too.
        request.on('socket', socket => { if (socket.connecting) socket.once('connect', go); else go() })
      })
    }

    // `when` is asked before a connection is made and again right before a request is sent, because waiting for a turn can take long.
    // It ends within the 3 s a page has to answer, so a time limit, an abort or a close can show that much later.
    const may = async ({ when, signal }, within) => {
      const wanted = () => !closed && !signal?.aborted
      return wanted() && (!when || await when(within)) && wanted()
    }

    function request({ line = queue, ...options }) {
      const { signal } = options
      return new Promise((resolve, reject) => {
        const give = () => reject(cancelled())
        if (closed || signal?.aborted) return give()
        signal?.addEventListener('abort', give, { once: true })
        line.free = line.free.then(async () => {
          const yes = await may(options)
          signal?.removeEventListener('abort', give)
          if (!yes) return give()
          return new Promise(released => send(options, released).then(resolve, reject))
        })
      })
    }

    // Gives `work` one turn for several requests, so that no other comes between them. It starts when
    // the turn has come, and its requests pass its `line` on.
    async function together(work) {
      const before = queue.free
      const line = { free: before }
      const { promise, resolve } = Promise.withResolvers()
      queue.free = promise
      await before
      try { return await work(line) } finally { line.free.then(resolve) }
    }

    async function json(options) {
      const text = await request({ ms: limits.checkMs, ...options })
      if (!text && options.method === 'DELETE') return {}
      let answer
      try { answer = parse(text) } catch {}
      if (!answer || typeof answer !== 'object' || Array.isArray(answer)) throw notOllama()
      if (answer.error !== undefined) throw serverError(undefined, text)
      return answer
    }

    const post = (path, body, options) => json({ method: 'POST', path, body, ms: limits.requestMs, ...options })

    // Without a prompt this loads a model, or unloads it with `keep_alive` 0.
    async function generate(body, options) {
      if ((await post('/api/generate', { ...body, stream: false }, options)).done !== true) throw notOllama()
    }

    return {
      json,
      post,
      generate,
      request,
      together,
      place: () => pool.place ?? null,
      async tags({ signal, line, when } = {}) {
        const { models } = await json({ method: 'GET', path: '/api/tags', signal, line, when })
        return usable(models, m => {
          const details = object(m.details)
          return {
            size: number(m.size), modified: string(m.modified_at),
            family: string(details.family), parameters: string(details.parameter_size), quantization: string(details.quantization_level),
            remote: Boolean(m.remote_host || m.remote_model),
            chat: Array.isArray(m.capabilities) ? m.capabilities.includes(redact('completion', token)) : undefined
          }
        })
      },
      seal() {
        pool.createConnection = (options, ready) => {
          process.nextTick(ready, new OllamaError('lost', 'The connection was closed.'))
        }
      },
      close() {
        closed = true
        for (const fail of running) fail(cancelled())
        pool.destroy()
      }
    }
  }

  const shared = connection('shared')
  return {
    async version({ signal, when } = {}) {
      let version
      try {
        version = string((await shared.json({ method: 'GET', path: '/api/version', signal, when })).version)?.slice(0, 100)
      } catch (error) {
        if (error.kind !== 'server' || error.status >= 500) throw error
      }
      if (!/^\d+\.\d+\.\d+(?=$|[-+])/.test(version)) throw new OllamaError('not-ollama', 'Something else answers at this address.')
      const parts = version.split(/[.+-]/).map(Number)
      const differs = OLDEST.findIndex((part, i) => part !== parts[i])
      if (differs >= 0 && !(parts[differs] > OLDEST[differs])) {
        throw new OllamaError('too-old', `This server runs Ollama ${version.slice(0, 100)}. Version 0.5.0 or later is needed.`)
      }
      return version
    },
    tags: shared.tags,
    together: shared.together,
    async remove(model, { signal, line, when } = {}) {
      await shared.json({ method: 'DELETE', path: '/api/delete', body: { model }, ms: limits.requestMs, signal, line, when })
    },
    async ps({ signal, when } = {}) {
      const { models } = await shared.json({ method: 'GET', path: '/api/ps', signal, when })
      return usable(models, m => {
        const expires = Date.parse(string(m.expires_at))
        return {
          size: number(m.size), vram: number(m.size_vram), context: number(m.context_length) || undefined,
          expires: expires > Date.now() + FOREVER_MS ? null : expires > 0 ? m.expires_at : undefined
        }
      })
    },
    async show(model, { signal, when } = {}) {
      const answer = await shared.post('/api/show', { model }, { signal, when })
      const details = object(answer.details)
      const context = Object.entries(object(answer.model_info)).find(([key]) => key.endsWith('.context_length'))
      return known({
        family: string(details.family), parameterSize: string(details.parameter_size), quantization: string(details.quantization_level),
        format: string(details.format), context: number(context?.[1]),
        capabilities: Array.isArray(answer.capabilities) ? answer.capabilities.filter(string) : undefined,
        parameters: string(answer.parameters), template: string(answer.template),
        license: Array.isArray(answer.licenses) ? string(answer.licenses.filter(string).join('\n\n')) : string(answer.license)
      })
    },
    async unload(model, { signal, when } = {}) {
      await shared.generate({ model, keep_alive: 0 }, { signal, when })
    },
    own() {
      const { tags, post, generate, request, place, seal, close } = connection('own')
      return {
        tags,
        place, // what the SSH settings made of the server for this connection
        seal,
        close,
        pull: (model, { signal, onEvent, silenceMs = limits.longMs } = {}) =>
          request({
            method: 'POST', path: '/api/pull', body: { model, stream: true }, silenceMs, signal,
            onLine({ status, digest, total, completed }, { complete }) {
              if (status === 'success') complete() // first, so that who listens cannot change how the pull ends
              onEvent?.(known({ status: string(status) && redact(status, token), digest: string(digest), total: number(total), completed: number(completed) }))
            }
          }),
        // Gives the numbers of the answer. Its lines are read `raw`, because a token can be cut between two of them, and be a part of a mark.
        async chat({ model, messages }, { signal, onText, onThinking }) {
          const thinking = hideThinking()
          const secret = hideToken(token)
          let stats = null
          const give = text => { if (text) onText(text) }
          let limit = limits.longMs
          await request({
            method: 'POST', path: '/api/chat', body: { model, messages, stream: true }, silenceMs: limit, raw: true, signal,
            onLine({ message, done, eval_count: tokens, eval_duration: spent, total_duration: total }, { complete, watch }) {
              const { content, thinking: apart } = object(message)
              const { text, hidden } = thinking.add(string(content) ?? '')
              const thought = hidden + Buffer.byteLength(string(apart) ?? '')
              if (string(content) || thought) watch(limit = limits.silenceMs)
              if (thought) onThinking(thought)
              give(secret.add(text))
              if (done !== true || signal?.aborted) return
              give(secret.add(thinking.end()) + secret.end())
              const [count, ns, all] = [tokens, spent, total].map(value => number(value) >= 0 ? value : undefined)
              const numbers = known({ tokens: count, perSecond: ns > 0 ? number(count * 1e9 / ns) : undefined, seconds: number(all / 1e9) })
              if (Object.keys(numbers).length) stats = numbers
              complete()
            }
          }).catch(error => {
            throw error.kind === 'timeout' ? new OllamaError('timeout', `The server sent nothing for ${limit / 60_000} minutes.`) : error
          })
          return stats
        },
        async load(model, { signal, keepAlive } = {}) {
          const end = Date.now() + limits.longMs
          const body = { model, ...keepAlive != null && { keep_alive: keepAlive } }
          try {
            await generate(body, { signal, ms: limits.longMs })
          } catch (error) {
            // Only the server knows what a model can do. An embedding model is loaded by embedding nothing.
            if (error.status !== 400 || !error.message.includes('does not support generate')) throw error
            const { embeddings } = await post('/api/embed', { ...body, input: [] }, { signal, ms: Math.max(1, end - Date.now()) })
            if (!Array.isArray(embeddings)) throw notOllama()
          }
        }
      }
    },
    close: shared.close
  }
}
