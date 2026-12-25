// A stand-in for an Ollama server. `behavior['/api/tags']`, or `behavior['*']`, changes how a path
// answers: { silent }, { endless }, { redirect }, { status, body }, { text }, { delay }, { until: a promise }.
// `behavior.pull` is the script of a pull, or gives it for a model: an object is a line, a string is sent as it is, a number
// waits, as a promise does, and 'close' ends the connection. `behavior.chat` is one for a chat, or gives it for the request. With `{ close }` it ends after the answer, with `{ drop }`
// before one, with `{ reset }` it is reset there, and with `{ half }` it ends within one. `once` is for one request.
import http from 'node:http'
import https from 'node:https'
import { setTimeout as wait } from 'node:timers/promises'

const KEEP = { '5m': 5, '30m': 30, '1h': 60 }

// Two parts of an answer, and the last line with its numbers.
export const says = text => ({ message: { role: 'assistant', content: text }, done: false })
export const DONE = { message: { role: 'assistant', content: '' }, done: true, eval_count: 120, eval_duration: 4_000_000_000, total_duration: 6_200_000_000 }

const same = name => String(name).toLowerCase().replace(/:latest$/, '')

export const model = (name, more = {}) => ({
  name, model: name, digest: `sha256:${Buffer.from(name).toString('hex').padEnd(64, '0').slice(0, 64)}`,
  size: 1_000_000, modified_at: '2026-01-02T03:04:05Z',
  details: { format: 'gguf', family: 'gemma3', parameter_size: '4B', quantization_level: 'Q4_K_M' },
  ...more
})

export async function startOllama({ port: wanted = 0, version = '0.40.25', models = [], tls, token, behavior = {} } = {}) {
  const requests = []
  const sockets = new Set()
  const loaded = []
  const stats = { connections: 0, open: 0, active: 0, most: 0 }

  const answer = async (request, response, body) => {
    const path = new URL(request.url, 'http://host').pathname
    const api = path.slice(path.indexOf('/api/'))
    const rule = behavior[api] ?? behavior['*'] ?? {}
    const json = (value, status = 200) => {
      response.writeHead(status, { 'content-type': 'application/json' })
      response.end(JSON.stringify(value))
    }
    if (rule.delay) await wait(rule.delay)
    await rule.until
    if (rule.once) delete behavior[api]
    if (rule.close) response.setHeader('connection', 'close')
    if (rule.drop) return request.socket.destroy()
    if (rule.reset) return request.socket.resetAndDestroy()
    if (rule.half) return response.writeHead(200, { 'content-length': 100 }).write('{', () => request.socket.destroy())
    if (rule.silent) return
    if (rule.endless) {
      response.writeHead(200, { 'content-type': 'application/json' })
      const more = () => { while (!response.destroyed && response.write(rule.endless)); }
      response.on('drain', more)
      return more()
    }
    if (rule.redirect) return response.writeHead(302, { location: rule.redirect }).end()
    if ('text' in rule) return response.writeHead(rule.status ?? 200, { 'content-type': 'text/html' }).end(rule.text)
    if (rule.status) return json(rule.body ?? { error: `status ${rule.status}` }, rule.status)
    if (rule.body) return json(rule.body)
    if (token && request.headers.authorization !== `Bearer ${token}`) return json({ error: 'unauthorized' }, 401)

    const find = () => models.find(m => same(m.name) === same(body.model))
    const missing = () => json({ error: `model '${body.model}' not found` }, 404)
    if (api === '/api/version') return json({ version })
    if (api === '/api/tags') return json({ models })
    if (api === '/api/ps') return json({ models: loaded })
    if (api === '/api/show') {
      const found = find()
      return found ? json({ details: found.details, model_info: { 'gemma3.context_length': 131072 }, ...found.show }) : missing()
    }
    if (api === '/api/delete') {
      if (!find()) return missing()
      models.splice(models.indexOf(find()), 1)
      return response.writeHead(200).end()
    }
    if (api === '/api/generate' || api === '/api/embed') {
      const found = find()
      if (!found) return missing()
      const at = loaded.findIndex(m => m.name === found.name)
      if (at >= 0) loaded.splice(at, 1)
      if (body.keep_alive === 0) return json({ model: found.name, done: true, done_reason: 'unload' })
      if (api === '/api/generate' && found.embedding) return json({ error: `"${found.name}" does not support generate` }, 400)
      loaded.push({
        ...found, size_vram: found.size, context_length: 4096,
        expires_at: body.keep_alive === -1 ? '2318-01-01T00:00:00Z' : new Date(Date.now() + (KEEP[body.keep_alive] ?? 5) * 60_000).toISOString()
      })
      return json(api === '/api/embed' ? { model: found.name, embeddings: [] } : { model: found.name, done: true, done_reason: 'load' })
    }
    if (api === '/api/chat' && !find()) return missing()
    if (api === '/api/pull' || api === '/api/chat') {
      response.writeHead(200, { 'content-type': 'application/x-ndjson' })
      const asked = api === '/api/pull' ? behavior.pull : behavior.chat
      const script = typeof asked === 'function' ? asked(api === '/api/pull' ? body.model : body) : asked
      for (const step of script ?? (api === '/api/pull' ? [{ status: 'pulling manifest' }, { status: 'success' }] : [says('Hello'), says(' there'), DONE])) {
        if (response.destroyed) return
        if (step === 'close') return request.socket.destroy()
        if (step instanceof Promise) await step
        else if (typeof step === 'number') await wait(step, undefined, { ref: false })
        else {
          if (step.status === 'success' && !find()) models.push(model(body.model))
          await new Promise(resolve => response.write(typeof step === 'string' ? step : `${JSON.stringify(step)}\n`, resolve))
        }
      }
      return response.end()
    }
    json({ error: 'not found' }, 404)
  }

  const listener = (request, response) => {
    stats.active++
    stats.most = Math.max(stats.most, stats.active)
    response.on('close', () => stats.active--)
    const chunks = []
    request.on('data', chunk => chunks.push(chunk))
    request.on('end', () => {
      const text = Buffer.concat(chunks).toString()
      const body = text ? JSON.parse(text) : undefined
      requests.push({ method: request.method, path: request.url, headers: request.headers, body, port: request.socket.remotePort })
      answer(request, response, body)
    })
  }
  const server = tls ? https.createServer(tls, listener) : http.createServer(listener)
  server.on(tls ? 'secureConnection' : 'connection', () => stats.connections++)
  server.on('connection', socket => {
    sockets.add(socket)
    stats.open = Math.max(stats.open, sockets.size)
    socket.on('error', () => {})
    socket.on('close', () => sockets.delete(socket))
  })
  server.on('tlsClientError', () => {})
  server.keepAliveTimeout = 0 // Ollama closes no idle connection
  await new Promise(resolve => server.listen(wanted, '127.0.0.1', resolve))
  const { port } = server.address()
  return {
    url: `${tls ? 'https' : 'http'}://127.0.0.1:${port}`, port, requests, models, loaded, behavior, stats, sockets,
    close: () => new Promise(resolve => {
      server.close(resolve)
      for (const socket of sockets) socket.destroy()
    })
  }
}
