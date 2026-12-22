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
export const FAST = { presentMs: 500, stateMs: 250, gapMs: 3, memoryMs: 50, checkMs: 300, startMs: 100, barMs: 600 }
const PRESENT_LIMIT = 1200

export async function until(check, what = 'waited in vain') {
  for (const end = Date.now() + 15_000; Date.now() < end;) {
    const value = await check()
    if (value) return value
    await wait(10)
  }
  assert.fail(what)
}

// A page as the panel is one: two requests say that it is there, and it has no timer.
export function openPage(orca, name = randomUUID()) {
  const stop = new AbortController()
  const errors = []
  const keep = async () => {
    while (!stop.signal.aborted) {
      const start = Date.now()
      await orca.request('present', { page: name }, { signal: stop.signal, timeoutMs: PRESENT_LIMIT })
        .catch(error => { if (!stop.signal.aborted) errors.push(error.message) })
      if (Date.now() - start < 5) await wait(5) // the worker is ending
    }
  }
  keep()
  keep()
  const ask = (request, input) => orca.request(request, input, { signal: stop.signal, timeoutMs: 60_000 })
  const state = () => ask('state', { worker: null, since: 0 })
  return {
    errors, ask, state, close: () => stop.abort(),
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

export async function setup(t, { local = {}, orca = fakeOrca(), page = true, ...deps } = {}) {
  const ollama = await startOllama(local)
  const worker = await start(orca, { ssh: NO_SSH, computer: NO_START, timings: FAST, localUrl: ollama.url, tlsAgent, runOrca: async () => { throw new Error('no Orca here') }, ...deps }).catch(async error => {
    await ollama.close()
    throw error
  })
  const pages = []
  const open = name => { const made = openPage(orca, name); pages.push(made); return made }
  t.after(async () => { for (const each of pages) each.close(); await worker.close(); await ollama.close() })
  return { orca, ollama, worker, open, page: page ? open() : undefined }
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
