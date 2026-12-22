// What the tests of the worker share: a worker with a stand-in for Orca and for Ollama, and a page that asks it.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { start } from '../worker/main.mjs'
import { LOCAL_ID } from '../worker/servers.mjs'
import { createTlsAgent } from '../worker/trust.mjs'
import { makeAuthority } from './certificates.mjs'
import { startOllama } from './fake-ollama.mjs'
import { fakeOrca } from './fake-orca.mjs'
import { NO_START } from './fake-ollama-command.mjs'
import { NO_SSH } from './fake-ssh.mjs'

export const TOKEN = 'Secret-Token-123'
const folder = mkdtempSync(join(tmpdir(), 'ollama-manager-worker-'))
after(() => rmSync(folder, { recursive: true, force: true }))
let made // only for tests that use https, because it needs `openssl`
export const authority = { issue: names => (made ??= makeAuthority()).issue(names) }
export function tlsAgent() {
  const bundle = join(folder, 'bundle.crt')
  writeFileSync(bundle, (made ??= makeAuthority()).cert)
  return createTlsAgent({ platform: 'linux', bundles: [bundle] })
}

// The times of the plugin, a hundred times faster: a second takes 10 ms here.
export const FAST = { presentMs: 100, hereMs: 30, sureMs: 0, stateMs: 250, gapMs: 3, memoryMs: 50, checkMs: 300, startMs: 100, barMs: 600 }
const PRESENT_LIMIT = 1200
// With these a closed panel is noticed only when something asks for it.
export const LATE = { ...FAST, presentMs: 60_000, memoryMs: 60_000, checkMs: 60_000 }

export async function until(check, what = 'waited in vain') {
  for (const end = Date.now() + 15_000; Date.now() < end;) {
    const value = await check()
    if (value) return value
    await wait(10)
  }
  assert.fail(what)
}

// A pull ends while `path`, which a refresh asked, has no answer. With `late` that times out before the pull has read its list.
export async function pullBeside({ far, path, late, refresh, pull }) {
  const asked = async (path, act) => {
    const count = paths(far, path)
    const done = act()
    await until(() => paths(far, path) > count)
    return { done }
  }
  far.behavior[path] = { silent: true }
  const refreshed = await asked(path, refresh)
  const held = Promise.withResolvers()
  delete far.behavior[path]
  if (late) far.behavior['/api/tags'] = { until: held.promise }
  await asked('/api/tags', pull)
  if (late) delete far.behavior['/api/tags'] // what is asked from now on is answered
  await refreshed.done
  held.resolve()
}

// A page as the panel is one: a request that is always pending says that it is there, and it has no timer.
export function openPage(orca, name = randomUUID(), panel = randomUUID(), presentLimit = PRESENT_LIMIT) {
  const stop = new AbortController()
  let hidden = false
  const errors = []
  const keep = async () => {
    while (!hidden && !stop.signal.aborted) {
      const { again, retryAfterMs } = await orca.request('present', { page: name }, { signal: stop.signal, timeoutMs: presentLimit, panel })
        .catch(error => { if (!hidden && !stop.signal.aborted && !error.retryAfterMs) errors.push(error.message); return error })
      if (!again) await wait(retryAfterMs ?? 5) // the worker is ending, or Orca took no more
    }
  }
  keep()
  const ask = (request, input) => orca.request(request, input, { signal: stop.signal, timeoutMs: 60_000, panel })
  const state = () => ask('state', { worker: null, since: 0 })
  return {
    errors, ask, state, panel,
    close: () => { hidden = true }, // Orca 1.4.317 ends nothing that a closed panel asked
    closeWindow: () => stop.abort(),
    async list(kind, between = () => {}) {
      const { [kind]: head } = (await state()).lists
      const items = []
      let { version } = head
      for (let from = 0; from !== null;) {
        const part = await ask('list', { kind, serverId: head.serverId, dest: head.dest, version, from })
        assert.ok(part.ok, JSON.stringify(part.error))
        if (part.version !== version) { items.length = 0; version = part.version }
        items.push(...part.items)
        from = part.next
        await between(part)
      }
      return Object.assign(items, { version, head })
    },
    server: async (check, id) => until(async () => {
      const servers = []
      const { servers: head } = (await state()).lists
      for (let from = 0; from !== null;) {
        const part = await ask('list', { kind: 'servers', serverId: null, dest: null, version: head.version, from })
        servers.push(...part.items)
        from = part.next
      }
      const found = servers.find(server => id ? server.id === id : server.id !== LOCAL_ID)
      return found && check(found) && found
    }, `the server never became what was waited for: ${check}`)
  }
}

export async function setup(t, { local = {}, orca = fakeOrca(), page = true, presentLimit, ...deps } = {}) {
  const ollama = await startOllama(local)
  const worker = await start(orca, { ssh: NO_SSH, computer: NO_START, timings: FAST, localUrl: ollama.url, tlsAgent, runOrca: async () => { throw new Error('no Orca here') }, ...deps }).catch(async error => {
    await ollama.close()
    throw error
  })
  const pages = []
  const open = (...about) => { const made = openPage(orca, ...about); pages.push(made); return made }
  t.after(async () => { for (const each of pages) each.close(); await worker.close(); await ollama.close() })
  return { orca, ollama, worker, open, page: page ? open(undefined, undefined, presentLimit) : undefined }
}
export async function another(t, options) {
  const ollama = await startOllama(options)
  t.after(() => ollama.close())
  return ollama
}
export const add = async (page, input, more = {}) => {
  const answer = await page.ask('server.save', { id: null, dest: null, input: { kind: 'address', name: '', ...input }, ...more })
  assert.ok(answer.ok, JSON.stringify(answer.error))
  return { id: answer.id, dest: answer.dest }
}
export const paths = (ollama, path) => ollama.requests.filter(request => request.path === path).length
export const running = server => server.state === 'running'
