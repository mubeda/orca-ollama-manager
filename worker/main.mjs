import { LIMITS, OllamaError, cancelled, createClient, cutText } from './ollama.mjs'
import { createChats } from './chat.mjs'
import { createLocal } from './local.mjs'
import { createOffers } from './offers.mjs'
import { openOperations } from './operations.mjs'
import { InputError, LOCAL_ID, openServers } from './servers.mjs'
import { hostSuggestions } from './ssh-command.mjs'
import { createSshConnection } from './ssh.mjs'
import { TIMINGS, createState, unless } from './state.mjs'
import { createStatus, orcaRunner } from './status.mjs'
import { createTlsAgent } from './trust.mjs'

const MOST = { bytes: 1024 * 1024, objects: 10_000 } // Orca drops a larger answer

// Orca refuses a value that has a field without a value, which JSON leaves out.
const plain = value => JSON.parse(JSON.stringify(value))
const objects = value => value && typeof value === 'object' ? 1 + Object.values(value).reduce((sum, part) => sum + objects(part), 0) : 0

const shorten = text => text.slice(0, 2000).replace(/[\ud800-\udbff]$/, '') // not in the middle of a character
const LONG_TEXTS = ['license', 'template', 'parameters']

// The whole answer has to stay below Orca's limit, however the characters are written in JSON.
function cutDetails({ capabilities, ...details }) {
  const cut = new Set()
  const short = (name, text, kept) => {
    if (kept !== text) cut.add(name)
    return kept
  }
  const shown = Object.fromEntries(Object.entries(details).map(([name, value]) => [name,
    typeof value !== 'string' ? value : short(name, value, LONG_TEXTS.includes(name) ? cutText(value, 250_000) : shorten(value))]))
  if (capabilities) {
    let left = 20_000
    const all = capabilities.map(text => short('capabilities', text, shorten(text)))
    shown.capabilities = all.filter(text => (left -= Buffer.byteLength(JSON.stringify(text))) >= 0)
    if (left < 0) cut.add('capabilities')
  }
  return { details: shown, cut: [...cut] }
}

export async function start(orca, { now, connect, tlsAgent = createTlsAgent, timings = TIMINGS, limits = LIMITS, localUrl, runOrca = orcaRunner(), computer, ssh: { home, ...ssh } = {} } = {}) {
  const report = error => {
    try { orca.log(error.stack) } catch {}
  }

  let ended = false
  // Orca passes only a code on when a handler throws, so every failure is an answer too.
  const handle = (name, run) => orca.panels.handle(name, async (input, context) => {
    let answer
    try {
      if (ended) throw cancelled()
      answer = plain({ ok: true, ...await run(input ?? {}, context) })
      if (objects(answer) > MOST.objects || Buffer.byteLength(JSON.stringify(answer)) > MOST.bytes) {
        answer = { ok: false, error: { field: null, kind: 'too-large', message: 'The answer is too large to be shown.' } }
      }
    } catch (error) {
      if (!error.kind && !(error instanceof InputError)) report(error)
      answer = { ok: false, error: { field: error.field ?? null, kind: error.kind ?? (error.field ? 'input' : 'failed'), message: error.message.slice(0, 2000), ...error.command && { command: error.command } } }
    }
    return answer
  })

  const storage = { get: key => orca.storage.get(key), set: (key, value) => orca.storage.set(key, plain(value)) }
  const servers = await openServers({
    storage, secrets: orca.secrets, localUrl, busy: id => operations.busy(id) ?? chats.busy(id), chatted: id => chats.about(id).chatted,
    onWrite(moved) {
      state.sync(moved)
      operations.sync(moved)
      chats.sync(moved)
      offers.show() // a host that got a server is offered no longer, and one that lost its server is again
    },
    protection: async () => (await unless(AbortSignal.timeout(limits.checkMs), orca.host.call('secrets.protection', {}))).status
  })

  function open(server, token, link) {
    if (server.kind === 'ssh') {
      const { agent, ...about } = createSshConnection({ server, ...ssh, ...link })
      const client = createClient({ base: `http://127.0.0.1:${server.port}`, agent, atOnce: true, limits: { ...limits, checkMs: limits.sshMs } })
      return { client, ...about, close: client.close }
    }
    const client = createClient({ base: server.url, token, limits, agent: server.url.startsWith('https:') ? () => tlsAgent() : undefined })
    return { client, close: client.close }
  }
  const noKeyStore = () => new OllamaError('timeout', 'This computer’s key store did not answer in time.')
  connect ??= async (server, link) => open(server, server.url && await unless(AbortSignal.timeout(limits.checkMs), servers.tokenFor(server.id, server.url), noKeyStore), link)
  const [{ url, dest }] = servers.list()
  const local = createLocal({
    ...computer, localUrl: url, watched: () => state.opened(),
    onChange(ended) {
      state.changed()
      if (ended) state.check(LOCAL_ID).catch(report)
    },
    async answers(signal) {
      try { await (await state.clientFor(LOCAL_ID, dest)).version({ signal, when: state.stillOpen }) } catch (error) { return error.kind }
    }
  })
  const state = createState({ servers, connect, local, chat: { about: id => chats.about(id), shown: window => chats.shown(window) }, now, timings, problem: () => [servers.problem(), operations.problem()].filter(Boolean).join(' ') || null, onError: report })
  const chats = createChats({ servers, state, timings, blocked: at => operations.blocked(at), onError: report })
  const operations = await openOperations({ storage, servers, state, writes: chats.writes, now, onError: report })
  const offers = createOffers({ state, servers, runOrca, names: () => hostSuggestions({ home }) })

  // Nothing is sent to a destination that was changed meanwhile, and an answer from it is none.
  async function during({ serverId, dest }, run) {
    servers.get(serverId, dest)
    try { return await run() } finally { servers.get(serverId, dest) }
  }
  // For a request that is of no use without the panel. Orca 1.4.317 does not end the page's own one when that closes.
  const whileOpen = signal => ({ signal: AbortSignal.any([signal, state.opened() ?? AbortSignal.abort()]), when: state.stillOpen })
  const withServer = (at, run) => during(at, async () => run(await state.clientFor(at.serverId, at.dest)))

  handle('present', async ({ page }, { signal, panel }) => ({ again: await state.enter(page, signal, panel?.id) }))
  handle('state', ({ worker, since, page }, { signal, panel }) => state.wait(worker, since, signal, panel?.id, page))
  handle('list', ({ kind, serverId, dest, version, from }) => state.list(kind, serverId, dest, version, from))
  handle('select', async ({ serverId, dest }) => {
    await servers.select(serverId, dest)
    state.connect(serverId) // also when it was selected already
  })
  handle('connect', at => during(at, () => state.check(at.serverId)))
  for (const act of ['start', 'stop']) {
    handle(`local.${act}`, async ({ which, named = [] }) => {
      // `named` are the operations that the question before Stop named.
      if (act === 'stop' && [...operations.runsOn(LOCAL_ID), ...chats.answers(LOCAL_ID).map(({ id }) => id)].some(id => !named.includes(id))) {
        throw new InputError(null, 'Something was started on this computer meanwhile, so Ollama was not stopped.')
      }
      await local[act](which)
      await state.refresh(LOCAL_ID)
    })
  }
  handle('ssh.hosts', async () => ({ hosts: await hostSuggestions({ home }) }))
  handle('hosts.read', async () => { await offers.read() })
  handle('refresh', at => during(at, () => state.refresh(at.serverId, at.dest)))
  handle('server.test', (form, { signal }) => {
    const at = { serverId: form.id, dest: form.dest }
    const ask = async client => ({ version: await client.version(whileOpen(signal)) })
    const test = async () => {
      const gone = form.id ? state.gone(form.id, form.dest) : state.signal
      const { server, token, same } = await unless(gone, servers.trial(form))
      if (same && !state.rests(form.id, form.dest)) return ask(await unless(gone, state.clientFor(form.id, form.dest)))
      if (gone.aborted) throw cancelled()
      const { client, close } = open(server, token)
      gone.addEventListener('abort', close)
      try { return await ask(client) } finally {
        gone.removeEventListener('abort', close)
        close()
      }
    }
    return form.id ? during(at, test) : test()
  })
  handle('server.save', async form => {
    const saved = await servers.save(form)
    state.connect(saved.id)
    return saved
  })
  handle('server.remove', ({ serverId, dest, chat }) => servers.remove(serverId, dest, { chat }))
  handle('model.show', (input, { signal }) => withServer(input, async client => {
    try { return cutDetails(await client.show(input.model, whileOpen(signal))) } catch (error) {
      if (error.status === 404) error.kind = 'missing'
      throw error
    }
  }))

  handle('model.pull', input => operations.pull(input))
  handle('model.update', input => operations.update(input))
  handle('model.delete', input => operations.remove(input))
  handle('model.load', input => operations.load(input))
  handle('model.unload', input => operations.unload(input))
  handle('operation.cancel', async ({ id }) => { operations.cancel(id) })
  handle('operation.resume', ({ id }) => operations.resume(id))
  handle('operation.dismiss', async ({ id }) => { operations.dismiss(id) })
  handle('operation.clearEnded', async () => { operations.clearEnded() })

  handle('chat.view', async ({ shown }, { panel }) => { chats.view(panel?.id, shown) })
  handle('chat.read', (input, { signal, panel }) => chats.read(input, { signal, window: panel?.id }))
  handle('chat.model', input => chats.model(input))
  handle('chat.send', (input, { panel }) => chats.send(input, panel?.id))
  handle('chat.regenerate', (input, { panel }) => chats.regenerate(input, panel?.id))
  handle('chat.stop', input => chats.stop(input))
  handle('chat.new', input => chats.discard(input))

  // Last, because it has timers and nobody could end them if something above failed.
  const status = createStatus({ orca, state, operations, running: () => operations.running() + chats.answers().length, timings, runOrca, onError: report })

  return {
    state,
    servers,
    operations,
    async close() {
      ended = true
      status.close()
      offers.close()
      servers.close()
      await Promise.all([local.close(), operations.close(), chats.close(), state.close()])
    }
  }
}

let running

export default async function activate(orca) {
  running = start(orca)
  await running
}

export async function deactivate() {
  await (await running?.catch(() => {}))?.close()
}
