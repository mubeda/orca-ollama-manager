import assert from 'node:assert/strict'
import { execFileSync, fork } from 'node:child_process'
import { subscribe } from 'node:diagnostics_channel'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { LIMITS, OllamaError } from '../worker/ollama.mjs'
import { createSshConnection } from '../worker/ssh.mjs'
import { sshProgram } from '../worker/ssh-command.mjs'
import { model } from './fake-ollama.mjs'
import { fakeOrca } from './fake-orca.mjs'
import { fakeSsh } from './fake-ssh.mjs'
import { FAST, LATE, add, another, paths, pullBeside, setup } from './plugin.mjs'
import { at, configuration, startSshd } from './sshd.mjs'

const WINDOWS = process.platform === 'win32'
const RUNS = [{ status: 'pulling' }, 60_000]
const SILENT = { silent: true }
const LOOKS = 500 // in this time the plugin's timers look for work more than once
const short = ms => ms * 5 // a limit for SSH that a test shortens: the first reading waits for three programs, which need seconds to start on a busy machine

async function soon(check, what = 'waited 15 s in vain', ms = 15_000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(10)) {
    const value = await check()
    if (value) return value
  }
  assert.fail(what)
}

const lives = pid => { try { return process.kill(pid, 0) } catch { return false } }
const end = pid => { try { process.kill(pid, 'SIGKILL') } catch {} }
// A program that ran out of its time has said nothing, so that is never taken for its "no".
const late = error => { if (error.code === 'ETIMEDOUT') throw error }

function processes() {
  if (WINDOWS) {
    return JSON.parse(execFileSync('powershell', ['-NoProfile', '-Command', 'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,CommandLine | ConvertTo-Json -Compress'], { encoding: 'utf8', timeout: 60_000, maxBuffer: 1e8 }))
      .map(({ ProcessId, ParentProcessId, CommandLine }) => ({ pid: ProcessId, parent: ParentProcessId, line: CommandLine ?? '' }))
  }
  return execFileSync('ps', ['-axo', 'pid=,ppid=,command='], { encoding: 'utf8', maxBuffer: 1e8, timeout: 60_000 }).split('\n').filter(Boolean)
    .map(text => /^\s*(\d+)\s+(\d+)\s(.*)$/.exec(text)).map(([, pid, parent, line]) => ({ pid: Number(pid), parent: Number(parent), line }))
}
const below = (pid, all = processes()) => all.filter(({ parent }) => parent === pid).flatMap(one => [one.pid, ...below(one.pid, all)])

function listening(pids) {
  const lines = (...command) => { try { return execFileSync(...command, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 60_000 }).split(/\r?\n/).filter(Boolean) } catch (error) { late(error); return [] } }
  if (WINDOWS) return lines('netstat', ['-ano', '-p', 'TCP']).filter(line => /LISTENING/.test(line) && pids.includes(Number(line.trim().split(/\s+/).at(-1))))
  if (process.platform === 'linux') return lines('ss', ['-Hltnp']).filter(line => pids.some(pid => line.includes(`pid=${pid},`)))
  return lines('lsof', ['-nP', '-a', '-iTCP', '-sTCP:LISTEN', '-p', pids.join()]).slice(1)
}

// The client: the stand-in, or the real one with an sshd of the test, where the host is behind a jump host.

// Every process of this file, the moment it is started. What the stand-in writes into its log comes later, on a busy machine much later.
const started = []
subscribe('child_process', ({ process }) => started.push(process))

function standIn({ hosts }) {
  const ssh = fakeSsh({ hosts: { 'gpu-box': { helper: true }, ...hosts } })
  const runs = () => ssh.runs().filter(({ query }) => !query)
  return {
    ssh: { program: ssh.program, home: ssh.folder }, all: ssh.runs, runs, starts: () => started.filter(({ spawnfile }) => spawnfile === ssh.program).map(({ spawnargs }) => spawnargs.includes('-G') ? '-G' : '-W'), set: ssh.set, remove: ssh.remove, pidAt: ssh.pidAt,
    alive: () => runs().flatMap(({ pid, helps }) => [pid, helps]).filter(pid => pid && lives(pid))
  }
}

const sshd = await startSshd()
test.after(() => sshd?.close())

function folder(t) {
  const path = mkdtempSync(join(tmpdir(), 'ollama ssh '))
  t.after(() => rmSync(path, { recursive: true, force: true }))
  return path
}

const hosts = () => ({ 'Host hop': at(sshd), 'Host gpu-box': at(sshd, { ProxyJump: 'hop' }) })

function realClient() {
  const path = mkdtempSync(join(tmpdir(), 'ollama ssh '))
  const configFile = configuration(join(path, 'config'), hosts())
  return {
    ssh: { configFile, home: path }, remove: () => rmSync(path, { recursive: true, force: true }),
    alive: () => processes().filter(({ line }) => line.includes(configFile)).map(({ pid }) => pid)
  }
}

function each(name, run) {
  test(name, t => run(t, standIn))
  if (sshd) test(`${name}, with the real client`, t => run(t, realClient))
  else test(`${name}, with the real client (not executed: no sshd on this system)`, { skip: true })
}

const reached = async (page, { serverId }, state) => soon(async () => {
  const found = await page.server(() => true, serverId)
  return found.state === state && found
}, `the server never became ${state}`)
const operations = async page => (await page.list('operations')).map(({ kind, model, state, reason, result, resumable }) => ({ kind, model, state, reason, result, resumable }))
const ended = (page, model) => soon(async () => (await operations(page)).find(op => op.model === model && op.state !== 'running'))
const heads = async page => (await page.state()).lists

// An SSH server that was added, selected and has answered, unless `state` says what else becomes of it.
async function behind(t, { client = standIn, hosts, far = {}, port, idleMs, state = 'running', ...options } = {}) {
  const ollama = await another(t, far)
  const { ssh, remove, ...about } = client({ hosts })
  const made = await setup(t, { ssh: { ...ssh, idleMs }, ...options })
  t.after(remove)
  const { page } = made
  const { id: serverId, dest } = await add(page, { kind: 'ssh', host: 'gpu-box', port: String(port ?? ollama.port) })
  const here = { serverId, dest }
  assert.ok((await page.ask('select', here)).ok)
  const server = await reached(page, here, state)
  if (state === 'running') await soon(async () => { const { models, memory } = await heads(page); return !models.stale && models.readAt && memory.readAt })
  return { ...made, ...about, far: ollama, here, server, endOf: path => end(about.pidAt(ollama.requests.findLast(request => request.path === path).port)), ask: async (name, more) => {
    const answer = await page.ask(name, { ...here, ...more })
    assert.ok(answer.ok, JSON.stringify(answer.error))
    return answer
  } }
}

// Connections

each('an Ollama that listens on its own machine only gives its models, and ten requests use one connection', async (t, client) => {
  const { page, far, server } = await behind(t, { client, far: { models: [model('gemma3')] } })
  assert.deepEqual([server.address, server.installed], ['gpu-box', 1])
  assert.deepEqual((await page.list('models')).map(({ name }) => name), ['gemma3'])
  await soon(() => far.requests.length >= 10)
  assert.equal(far.stats.connections, 1)
})

test('a second window leaves the reading that goes on and its connection alone', async t => {
  const { far, open, runs } = await behind(t, { timings: { ...FAST, checkMs: 60_000 } })
  const answer = Promise.withResolvers()
  far.behavior['/api/ps'] = { until: answer.promise }
  const before = paths(far, '/api/ps')
  await soon(() => paths(far, '/api/ps') > before)
  const checks = paths(far, '/api/version')
  open()
  await wait(100)
  answer.resolve()
  await soon(() => paths(far, '/api/version') > checks)
  assert.equal(runs().length, 1)
})

each('a pull and a load have a connection each, and all end with the worker within 2 s', async (t, client) => {
  const { worker, far, ask, alive } = await behind(t, { client, far: { models: [model('one')], behavior: { pull: RUNS, '/api/generate': SILENT } } })
  await ask('model.pull', { model: 'new' })
  await ask('model.load', { model: 'one', keepAlive: null })
  await soon(() => paths(far, '/api/pull') && paths(far, '/api/generate'))
  assert.equal(far.stats.connections, 3)
  assert.ok(alive().length >= 3)
  const start = Date.now()
  await worker.close()
  await soon(() => !alive().length)
  assert.ok(Date.now() - start < 2000)
})

test('every process leads a session of its own, without a terminal and without a way to ask', async t => {
  const { all, runs } = await behind(t)
  assert.ok(all().every(({ askpass }) => askpass === 'never'))
  if (!WINDOWS) assert.ok(runs().every(({ ownSession }) => ownSession))
})

each('an unused connection ends after its time, with all that it started, and is not reported as lost', async (t, client) => {
  const { page, worker, far, ask, alive } = await behind(t, { client, idleMs: 300, far: { behavior: { pull: RUNS } } })
  const { id } = await ask('model.pull', { model: 'new' })
  await soon(() => paths(far, '/api/pull'))
  page.close()
  await soon(() => far.sockets.size === 1)
  await wait(LOOKS)
  assert.equal(far.sockets.size, 1, 'the pull still uses its own')
  worker.operations.cancel(id)
  await soon(() => !alive().length && !far.sockets.size)
  const { length } = far.requests
  await wait(LOOKS)
  assert.deepEqual([far.requests.length, alive().length], [length, 0])
  const { state, reason, checkedAt } = worker.state.selected()
  assert.deepEqual([state, checkedAt], ['not-connected', null])
  assert.doesNotMatch(reason, /lost/)
})

test('a worker that ends while the client is asked leaves nothing behind', async t => {
  const far = await another(t)
  const { ssh, all, remove } = standIn({ hosts: { 'gpu-box': { slow: 20_000 } } })
  const { page, worker } = await setup(t, { ssh })
  t.after(() => {
    for (const { pid } of all()) end(pid)
    remove()
  })
  await add(page, { kind: 'ssh', host: 'gpu-box', port: String(far.port) })
  await soon(() => all().length)
  const start = Date.now()
  await worker.close()
  // On Windows the stand-in is two processes, and only the first is what the plugin started.
  await soon(() => WINDOWS ? !processes().some(({ line }) => line.includes(ssh.program)) : all().every(({ pid }) => !lives(pid)))
  assert.ok(Date.now() - start < (WINDOWS ? 6000 : 2000)) // where it takes a while to look
})

test('what a lost connection had started ends with it', async t => {
  const { page, here, runs } = await behind(t)
  const [{ pid, helps }] = runs()
  // On Windows the stand-in is two processes, and the first is the one that the plugin started.
  end(WINDOWS ? processes().find(one => one.pid === pid).parent : pid)
  await reached(page, here, 'not-connected')
  await soon(() => !lives(pid) && !lives(helps))
})

test('what a connection had started ends with it, too, where the other side closed it', async t => {
  const { far, runs } = await behind(t, { timings: { ...FAST, memoryMs: 60_000, checkMs: 60_000 } })
  const [{ pid, helps }] = runs()
  assert.ok(lives(helps))
  for (const socket of far.sockets) socket.end()
  await soon(() => !lives(pid) && !lives(helps))
})

// The connection alone, without the plugin around it

async function alone(t, { hosts, ...options } = {}) {
  const far = await another(t)
  const { ssh, remove, ...about } = standIn({ hosts })
  t.after(remove)
  const connection = createSshConnection({ server: { sshHost: 'gpu-box', port: far.port }, program: ssh.program, ...options })
  const get = path => http.get({ agent: connection.agent('own'), path, cancel: new AbortController().signal }).on('error', () => {})
  return { far, get, ...connection, ...about }
}

test('what was still in the pipe of an ended connection says nothing', async t => {
  const answers = [], held = Promise.withResolvers()
  const { far, get, links } = await alone(t, { onAnswer: role => answers.push(role) })
  far.behavior['/api/ps'] = { until: held.promise }
  const request = get('/api/ps')
  await soon(() => paths(far, '/api/ps'))
  held.resolve()
  for (let i = 0; i < 20; i++) await new Promise(process.nextTick) // it is sent, and nothing is read yet
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300) // the answer arrives while nobody looks
  request.destroy()
  await wait(200)
  assert.deepEqual([answers, links().length], [[], 0])
})

test('no process starts when the last connection is lost while the client is asked', async t => {
  let reason
  const { get, all, runs } = await alone(t, { hosts: { 'gpu-box': { slow: 300 } }, held: () => reason })
  const failed = once(get('/api/ps'), 'error')
  await soon(() => all().length)
  reason = new OllamaError('resting', 'lost')
  assert.equal((await failed)[0], reason)
  await wait(100)
  assert.equal(runs().length, 0)
})

test('a process whose request is cancelled in the moment it starts is ended', async t => {
  const stop = new AbortController()
  let looks = 0
  const { agent, alive, links } = await alone(t, { held() { if (++looks === 2) queueMicrotask(() => stop.abort()) } })
  const link = await new Promise(resolve => agent('own').createConnection({ cancel: stop.signal }, (error, link) => resolve(link)))
  assert.deepEqual([link, links().length], [undefined, 0])
  await soon(() => !alive().length)
})

// A worker in a process of its own

async function elsewhere(t, input) {
  const { NODE_TEST_CONTEXT, ...env } = process.env
  const child = fork(fileURLToPath(new URL('ssh-worker.mjs', import.meta.url)), [JSON.stringify(input)], { env, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] })
  t.after(() => { try { for (const pid of below(child.pid)) end(pid) } finally { end(child.pid) } }) // the worker also when the others could not be found
  const idle = new Promise(resolve => child.once('message', resolve))
  return { child, idle }
}

each('neither the worker nor its SSH processes listen on a port', async (t, client) => {
  const far = await another(t, { behavior: { pull: RUNS } })
  const { ssh, remove, alive } = client({})
  const { child } = await elsewhere(t, { ssh, host: 'gpu-box', port: far.port, pull: 'new' })
  t.after(remove)
  await soon(() => paths(far, '/api/pull') && paths(far, '/api/ps'))
  const all = [child.pid, ...below(child.pid)]
  assert.ok(alive().length >= 2 && alive().every(pid => all.includes(pid)))
  assert.ok(listening([process.pid]).length, 'the check finds a port that is open')
  assert.deepEqual(listening(all), [])
})

const hasClient = (() => { try { execFileSync(sshProgram(), ['-V'], { stdio: 'ignore', timeout: 60_000 }); return true } catch (error) { late(error); return false } })()
const withSshd = sshd ? test : (name, run) => test(`${name} (not executed: no sshd on this system)`, { skip: true }, run)
const withClient = hasClient || process.env.GITHUB_ACTIONS ? test : (name, run) => test(`${name} (not executed: no ssh on this system)`, { skip: true }, run)

// Ends the worker by force and gives how long its SSH processes lived on.
async function orphans({ child }, ms) {
  const all = below(child.pid)
  assert.ok(all.length)
  const start = Date.now()
  child.kill('SIGKILL')
  await soon(() => !all.some(lives), `left after ${ms} ms`, ms)
  return Date.now() - start
}

withSshd('a worker that is killed leaves no connection behind, whatever it was doing', async t => {
  for (const [name, behavior, input, ready] of [
    ['idle', {}, { idle: true }],
    ['a silent request', { '/api/version': SILENT }, {}, far => paths(far, '/api/version')],
    ['a pull', { pull: RUNS }, { pull: 'new' }, far => paths(far, '/api/pull') && paths(far, '/api/ps')]
  ]) {
    const far = await another(t, { behavior })
    const { ssh, remove } = realClient()
    t.after(remove)
    const worker = await elsewhere(t, { ssh, host: 'gpu-box', port: far.port, ...input })
    await (ready ? soon(() => ready(far)) : worker.idle)
    t.diagnostic(`${name}: ${await orphans(worker, 5000)} ms`)
    await soon(() => !far.sockets.size)
  }
})

// Accepts and says nothing, as a host behind a firewall can.
async function silent(t) {
  const sockets = []
  const server = createServer(socket => { sockets.push(socket.on('error', () => {})) }).listen(0, '127.0.0.1')
  await new Promise(resolve => server.once('listening', resolve))
  t.after(() => { for (const socket of sockets) socket.destroy(); server.close() })
  return { port: server.address().port, sockets }
}

withClient(`a worker that is killed leaves nothing after 20 s where a host does not answer${sshd ? '' : ' (without a jump host that answers: no sshd on this system)'}`, { timeout: 60_000 }, async t => {
  const mute = async () => {
    const { port, sockets } = await silent(t)
    return { sockets, host: { HostName: '127.0.0.1', Port: port } }
  }
  await Promise.all(Object.entries({
    'the host': host => ({ 'Host gpu-box': host }),
    'the jump host': host => ({ 'Host hop': host, 'Host gpu-box': { ...host, ProxyJump: 'hop' } }),
    ...sshd && { 'the host behind a jump host': host => ({ 'Host hop': at(sshd), 'Host gpu-box': { ...host, ProxyJump: 'hop' } }) }
  }).map(async ([name, blocks]) => {
    const { sockets, host } = await mute()
    const worker = await elsewhere(t, { ssh: { configFile: configuration(join(folder(t), 'config'), blocks(host)) }, host: 'gpu-box', port: 1 })
    await soon(() => sockets.length)
    t.diagnostic(`${name}: ${await orphans(worker, 20_000)} ms`)
  }))
})

// Lost connections

each('when the only connection is lost, what was asked ends within 2 s, and only a person brings it back', async (t, client) => {
  const { page, far, here, ask, alive } = await behind(t, { client, far: { models: [model('one')] } })
  const held = Promise.withResolvers()
  far.behavior['/api/show'] = { until: held.promise }
  const shown = page.ask('model.show', { ...here, model: 'one' })
  await soon(() => paths(far, '/api/show'))
  const start = Date.now()
  end(alive()[0])
  assert.match((await shown).error.message, /^The SSH connection to gpu-box.* was lost\.$/)
  const { reason, next, checkedAt } = await reached(page, here, 'not-connected')
  assert.ok(Date.now() - start < 2000)
  assert.match(reason, /^The SSH connection to gpu-box.* was lost\.$/)
  assert.equal(next, 'connect')
  assert.ok(checkedAt)
  await wait(LOOKS)
  assert.equal(far.stats.connections, 1)
  assert.equal((await page.server(() => true, here.serverId)).state, 'not-connected')

  // What the lost connection was asked for comes too late, and says nothing about the new one.
  far.behavior['/api/show'] = {}
  far.models[0].name = 'other'
  await ask('connect')
  await reached(page, here, 'running')
  held.resolve()
  await wait(100)
  assert.equal(far.stats.connections, 2)
  assert.deepEqual([(await page.list('models')).map(({ name }) => name), (await heads(page)).models.stale], [['other'], false])
})

// The connection for reading, and an update and a load with one each.
async function busy(t, options = {}) {
  const pull = Promise.withResolvers(), load = Promise.withResolvers()
  const made = await behind(t, { far: { models: [model('one'), model('two')], behavior: { pull: [{ status: 'pulling' }, pull.promise, { status: 'success' }], '/api/generate': { until: load.promise } } }, ...options })
  const { ask, far, runs, page } = made
  const { id: pullId } = await ask('model.update', { model: 'one' })
  await soon(() => paths(far, '/api/pull'))
  const { id: loadId } = await ask('model.load', { model: 'two', keepAlive: null })
  await soon(() => paths(far, '/api/generate'))
  assert.equal(runs().length, 3)
  return {
    ...made, pull, load, pullId, loadId,
    async loseReading() {
      made.endOf('/api/ps')
      return soon(async () => { const now = await heads(page); return now.models.stale && now.memory.stale && now })
    }
  }
}

test('a second window that opens while a connection fails does not try it again', async t => {
  const { page, here, open, runs } = await behind(t, { hosts: { 'gpu-box': { refuse: 'denied', after: 700 } }, state: 'not-checked' })
  await soon(() => runs().length)
  open()
  await reached(page, here, 'not-connected')
  await wait(500)
  assert.equal((await reached(page, here, 'not-connected')).state, 'not-connected')
  assert.equal(runs().length, 1)
})

test('a second window that opens while a saved SSH server is about to connect does not stop that', async t => {
  const orca = fakeOrca()
  const { request } = orca
  let slow = 0
  orca.request = async (name, ...rest) => {
    if (name === 'present') await wait(slow)
    return request(name, ...rest)
  }
  const far = await another(t)
  const { ssh, remove, runs } = standIn({})
  const { page, open } = await setup(t, { orca, ssh, timings: { ...LATE, hereMs: 5000 }, presentLimit: 60_000 })
  t.after(remove)
  await page.server(({ state }) => state === 'running', 'local')
  await wait(100)
  slow = 300 // so long the first window needs to say that it is there
  const { id: serverId } = await add(page, { kind: 'ssh', host: 'gpu-box', port: String(far.port) })
  slow = 0
  open(undefined, undefined, 60_000)
  assert.equal(runs().length, 0)
  await reached(page, { serverId }, 'running')
  assert.equal(runs().length, 1)
})

test('an SSH server that goes silent after a deletion is not connected again for a refresh that waited', async t => {
  const { page, far, here, ask, runs } = await behind(t, { timings: LATE, limits: { ...LIMITS, sshMs: short(1500) }, presentLimit: 60_000, far: { models: [model('one'), model('two')] } })
  const { digest } = (await page.list('models')).find(({ name }) => name === 'one')
  const held = Promise.withResolvers()
  far.behavior['/api/tags'] = { until: held.promise }
  const count = paths(far, '/api/tags')
  const deleted = ask('model.delete', { server: 'gpu-box', model: 'one', digest })
  await soon(() => paths(far, '/api/tags') > count)
  for (const path of ['/api/ps', '/api/version', '/api/tags']) far.behavior[path] = SILENT
  page.ask('refresh', here)
  await wait(50) // it waits for its turn
  held.resolve()
  await deleted
  await reached(page, here, 'not-answering')
  await wait(LOOKS)
  assert.equal(runs().length, 1)
})

test('the reading after an unload that times out beside a pull leaves the SSH server running, also when a window opens', async t => {
  const { page, worker, far, here, ask, open, runs } = await behind(t, { timings: LATE, limits: { ...LIMITS, sshMs: short(1500) }, presentLimit: 60_000, far: { models: [model('other')], behavior: { pull: RUNS } } })
  await ask('model.pull', { model: 'new' })
  await soon(() => paths(far, '/api/pull'))
  far.behavior['/api/ps'] = SILENT
  const count = paths(far, '/api/ps')
  await ask('model.unload', { model: 'other' })
  await soon(() => paths(far, '/api/ps') > count)
  await page.ask('select', { serverId: 'local', dest: worker.servers.list()[0].dest })
  await wait(short(1500) + 500) // it has timed out
  assert.equal((await reached(page, here, 'running')).state, 'running')
  open(undefined, undefined, 60_000)
  await wait(300)
  assert.deepEqual([(await reached(page, here, 'running')).state, runs().length], ['running', 2])
})

test('a second window that opens while an SSH server is asked uses its connection, and one that times out is not asked again', async t => {
  const { page, worker, far, here, open, starts, ask } = await behind(t, { timings: LATE, limits: { ...LIMITS, sshMs: short(800) }, presentLimit: 60_000 })
  const held = Promise.withResolvers()
  const asked = () => far.requests.filter(({ path }) => path === '/api/version').length
  const refresh = async rule => {
    const before = asked()
    far.behavior['/api/version'] = rule
    const done = ask('refresh')
    await soon(() => asked() > before)
    const pages = worker.state.pages()
    open(undefined, undefined, 60_000)
    await soon(() => worker.state.pages() > pages) // the worker knows the window while the question has no answer
    return { done }
  }
  const { done } = await refresh({ until: held.promise, once: true })
  held.resolve()
  await done
  await soon(async () => !(await reached(page, here, 'running')).stale)
  await (await refresh({ silent: true })).done
  assert.equal((await reached(page, here, 'not-answering')).stale, false)
  const count = far.requests.length
  await wait(300)
  assert.deepEqual([(await reached(page, here, 'not-answering')).state, far.requests.length, starts(), worker.state.rests(here.serverId, here.dest)], ['not-answering', count, ['-G', '-G', '-W'], true])
})

for (const path of ['/api/tags', '/api/ps']) for (const late of [false, true]) {
  test(`over SSH ${path} times out ${late ? 'before' : 'after'} a pull that ended has read its list, and the server runs with both models`, async t => {
    const { page, far, here, ask, runs } = await behind(t, { timings: { ...LATE, memoryMs: 300 }, limits: { ...LIMITS, sshMs: short(1500) }, presentLimit: 60_000, far: { models: [model('one')] } })
    await pullBeside({ far, path, late, refresh: () => page.ask('refresh', here), pull: () => ask('model.pull', { model: 'two' }) })
    await soon(async () => (await page.server(() => true, here.serverId)).state === 'running' && (await page.list('models')).length === 2)
  })
}

test('an SSH server whose regular reading times out while a second window opens is not asked again, and that is no old news', async t => {
  const { page, worker, far, here, open, starts } = await behind(t, { timings: { ...LATE, memoryMs: 100 }, limits: { ...LIMITS, sshMs: short(800) }, presentLimit: 60_000 })
  far.behavior['/api/ps'] = SILENT
  const count = paths(far, '/api/ps')
  await soon(() => paths(far, '/api/ps') > count)
  open(undefined, undefined, 60_000)
  assert.equal((await reached(page, here, 'not-answering')).stale, false)
  await wait(300)
  assert.deepEqual([(await page.server(() => true, here.serverId)).state, starts(), worker.state.rests(here.serverId, here.dest)], ['not-answering', ['-G', '-G', '-W'], true])
})

test('a connection that was being prepared when the panel closed carries no request', async t => {
  const { page, far, all, alive } = await behind(t, {
    hosts: { 'gpu-box': { slow: 300 } }, idleMs: 100, presentLimit: 60_000,
    timings: { ...FAST, presentMs: 60_000, sureMs: 60_000, hereMs: 200, memoryMs: 1000, checkMs: 60_000 }
  })
  await soon(() => !alive().length)
  const { length } = all()
  await soon(() => all().length > length) // the client is asked, for a new connection
  page.close()
  const before = far.requests.length
  await wait(1500)
  assert.equal(far.requests.length, before)
})

test('no process starts for a panel that was just closed', async t => {
  const idleMs = 100
  assert.ok(FAST.checkMs > 2 * idleMs)
  const { page, far, all, alive } = await behind(t, { far: { models: [model('one')] }, idleMs, timings: { ...FAST, hereMs: 60_000, memoryMs: 60_000 } })
  // A round of reading that took longer than a pause is followed by a whole pause. In it the connection idles out, and then
  // the panel closes, at a set time before the next round is due. It must not close while a round prepares a connection,
  // because that one may still start its process, and nothing outside the worker tells when one does.
  const held = Promise.withResolvers()
  const asked = paths(far, '/api/tags')
  far.behavior['/api/tags'] = { until: held.promise, once: true } // the last request of a round
  await soon(() => paths(far, '/api/tags') > asked)
  await wait(FAST.checkMs + 100)
  held.resolve()
  await wait(2 * idleMs)
  page.close()
  const now = all().length
  await wait(1000)
  assert.equal(all().length, now) // not even a question for the configuration, with which a connection begins
  await soon(() => !alive().length)
})

test('a lost connection for reading leaves the operations alone, and only a person brings it back', async t => {
  const { page: first, open, worker, here, runs, endOf } = await busy(t)
  let page = first
  const acts = {
    refresh: () => page.ask('refresh', here),
    connect: () => page.ask('connect', here),
    'the selection again': () => page.ask('select', here),
    'an action': () => page.ask('model.show', { ...here, model: 'one' }),
    async 'an opened panel'() {
      page.close()
      await soon(() => !worker.state.pages())
      page = open()
      return { ok: true }
    }
  }
  for (const [name, act] of Object.entries(acts)) {
    const { length } = runs()
    endOf('/api/ps')
    const { models } = await soon(async () => { const now = await heads(page); return now.models.stale && now.memory.stale && now }, name)
    const { revision } = await page.state()
    await wait(LOOKS)
    assert.equal(runs().length, length, `${name}: nothing starts by itself`)
    assert.equal((await page.state()).revision, revision, `${name}: nothing is new`)
    const server = await page.server(() => true, here.serverId)
    assert.deepEqual([server.state, server.stale, server.checkedAt <= models.readAt], ['running', true, true])
    assert.equal((await heads(page)).models.readAt, models.readAt)
    assert.deepEqual((await operations(page)).map(({ state }) => state), ['running', 'running'])
    assert.ok((await act()).ok, name)
    await soon(async () => { const now = await heads(page); return !now.models.stale && !now.memory.stale }, name)
    assert.equal(runs().length, length + 1, name)
  }
})

test('a pull that waits for a deletion does not begin when the connection of the deletion was lost', async t => {
  const { ask, far, page, here, server, endOf } = await behind(t, { far: { models: [model('one')], behavior: { '/api/delete': { until: new Promise(() => {}) } } } })
  const deleted = page.ask('model.delete', { ...here, server: server.name, model: 'one', digest: far.models[0].digest })
  await soon(() => paths(far, '/api/delete'))
  await ask('model.pull', { model: 'one' })
  endOf('/api/delete')
  assert.equal((await deleted).ok, false)
  const pull = await ended(page, 'one')
  assert.equal(pull.state, 'interrupted')
  assert.match(pull.reason, /did not say whether the deletion of this model has ended/)
  assert.equal(paths(far, '/api/pull'), 0)
})

test('an operation that loses its connection ends alone', async t => {
  const { page, far, here, runs, endOf } = await busy(t)
  endOf('/api/pull')
  const pull = await ended(page, 'one')
  assert.deepEqual([pull.state, pull.reason, pull.resumable], ['interrupted', 'The SSH connection to gpu-box was lost.', true])
  assert.equal((await operations(page)).find(({ kind }) => kind === 'load').state, 'running')
  endOf('/api/generate')
  const load = await ended(page, 'two')
  assert.deepEqual([load.state, load.reason], ['failed', 'The SSH connection to gpu-box was lost.'])
  await wait(LOOKS)
  assert.equal((await page.server(() => true, here.serverId)).state, 'running')
  assert.equal((await heads(page)).models.stale, false)
  assert.equal(runs().length, 3)
  for (const socket of far.sockets) socket.end() // the connection for reading was not lost, so another one follows it
  await soon(() => runs().length === 4)
  await reached(page, here, 'running')
})

for (const [name, { reading = 'lost', rules = {}, refuses, result, stale }] of Object.entries({
  'reads the list over its own connection when the other one was lost': { result: 'current', stale: false },
  'is done without a list when its own connection has closed, too': { rules: { '/api/pull': { close: true } }, result: 'unknown', stale: true },
  'is done without a list when its own connection closes at the question': { rules: { '/api/tags': { drop: true } }, result: 'unknown', stale: true },
  'reads the list over the other connection when only its own has closed': { reading: 'open', rules: { '/api/pull': { close: true } }, result: 'current', stale: false },
  'does not ask the other connection when the server refused its own question': { reading: 'open', refuses: true, result: 'unknown', stale: false }
})) {
  test(`an update ${name}`, async t => {
    const pull = Promise.withResolvers()
    const { page, far, here, ask, runs, endOf } = await behind(t, { far: { models: [model('one'), model('two')], behavior: { pull: [{ status: 'pulling' }, pull.promise, { status: 'success' }], '/api/generate': SILENT } } })
    if (rules['/api/pull']) far.behavior['/api/pull'] = rules['/api/pull']
    await ask('model.update', { model: 'one' })
    await soon(() => paths(far, '/api/pull'))
    await ask('model.load', { model: 'two', keepAlive: null }) // keeps the server running
    await soon(() => paths(far, '/api/generate'))
    if (reading === 'lost') {
      endOf('/api/ps')
      await soon(async () => (await heads(page)).memory.stale)
    }
    if (rules['/api/tags']) far.behavior['/api/tags'] = rules['/api/tags']
    const { port } = far.requests.findLast(({ path }) => path === '/api/pull')
    if (refuses) far.behavior['/api/tags'] = { get status() { return far.requests.at(-1).port === port ? 500 : 0 } }
    far.models.push(model('three'))
    pull.resolve()
    const { state, result: got } = await ended(page, 'one')
    assert.deepEqual([state, got], ['done', result])
    await wait(LOOKS)
    const { models, memory } = await heads(page)
    assert.deepEqual([models.stale, memory.stale, models.count], [stale, reading === 'lost', stale ? 2 : 3])
    assert.equal((await page.server(() => true, here.serverId)).state, 'running')
    assert.equal(runs().length, 3)
  })
}

for (const [name, { act, op }] of Object.entries({
  cancelled: { act: ({ page, pullId }) => page.ask('operation.cancel', { id: pullId }), op: { state: 'cancelled', reason: null } },
  done: { act: ({ pull }) => pull.resolve(), op: { state: 'done', reason: null } },
  failed: { act: ({ pull, far }) => { far.behavior.pull.splice(2, 1, { error: 'no space left' }); pull.resolve() }, op: { state: 'failed', reason: 'no space left' } },
  loaded: { act: ({ load }) => load.resolve(), op: { state: 'done', reason: null } }
})) {
  test(`when the last connection ends with an operation that is ${name}, the server is not connected, and the operation keeps its result`, async t => {
    const made = await busy(t)
    const { page, here, runs, loseReading, loadId, pullId } = made
    await loseReading()
    // The other one is cancelled first, so the one that this is about is the last.
    const last = name === 'loaded' ? 'two' : 'one'
    await page.ask('operation.cancel', { id: name === 'loaded' ? pullId : loadId })
    await ended(page, name === 'loaded' ? 'one' : 'two')
    assert.equal((await page.server(() => true, here.serverId)).state, 'running')
    await act(made)
    const { state, reason } = await ended(page, last)
    assert.deepEqual({ state, reason }, op)
    const server = await reached(page, here, 'not-connected')
    assert.equal(server.reason, 'The SSH connection to gpu-box was lost.')
    await wait(LOOKS)
    assert.equal(runs().length, 3)
  })
}

test('what a new connection has found stays when the last operation ends', async t => {
  const { page, far, here, ask, loseReading, pullId, loadId } = await busy(t)
  await loseReading()
  far.behavior['/api/version'] = { status: 401 }
  await ask('refresh')
  await reached(page, here, 'sign-in')
  for (const id of [pullId, loadId]) await page.ask('operation.cancel', { id })
  await soon(() => !far.sockets.size)
  await wait(LOOKS)
  assert.equal((await page.server(() => true, here.serverId)).state, 'sign-in')
})

test('a pull whose connection has closed starts none for a list that nobody sees', async t => {
  const pull = Promise.withResolvers()
  const { page, worker, far, ask, runs } = await behind(t, { idleMs: 300, far: { behavior: { pull: [{ status: 'pulling' }, pull.promise, { status: 'success' }], '/api/pull': { close: true } } } })
  await ask('model.pull', { model: 'new' })
  await soon(() => paths(far, '/api/pull'))
  page.close()
  await soon(() => far.sockets.size === 1 && !worker.state.pages())
  const { length } = runs()
  pull.resolve()
  await soon(() => !worker.operations.running())
  await wait(LOOKS)
  assert.equal(runs().length, length)
})

test('an operation that is answered after the reading was lost makes the server Running, and nothing else starts', async t => {
  const pull = Promise.withResolvers()
  const { page, worker, far, here, ask, runs, endOf } = await behind(t)
  endOf('/api/ps')
  await reached(page, here, 'not-connected')
  far.behavior['/api/version'] = SILENT
  const before = paths(far, '/api/version')
  far.behavior['/api/pull'] = { until: pull.promise }
  far.behavior.pull = RUNS
  await ask('model.pull', { model: 'new' })
  await soon(() => paths(far, '/api/pull') && paths(far, '/api/version') > before && far.stats.connections === 3)
  assert.equal((await page.server(() => true, here.serverId)).state, 'not-checked')
  endOf('/api/version')
  await soon(() => far.sockets.size === 1)
  await soon(() => worker.state.rests(here.serverId, here.dest)) // the loss is noticed
  pull.resolve()
  await reached(page, here, 'running')
  await wait(LOOKS)
  assert.equal(runs().length, 3)
  assert.equal((await heads(page)).models.stale, true)
})

test('a question that a person gave up is no loss', async t => {
  const { orca, page, far, here, runs } = await behind(t, { far: { models: [model('one')], behavior: { '/api/show': SILENT } } })
  const stop = new AbortController()
  orca.request('model.show', { ...here, model: 'one' }, { signal: stop.signal, timeoutMs: 60_000 }).catch(() => {})
  await soon(() => paths(far, '/api/show'))
  stop.abort()
  await soon(() => runs().length === 2)
  await wait(LOOKS)
  assert.equal((await page.server(() => true, here.serverId)).state, 'running')
  assert.equal(runs().length, 2)
})

test('a cancelled operation is no loss', async t => {
  const { page, here, pullId, loadId, runs, alive } = await busy(t)
  for (const id of [pullId, loadId]) assert.ok((await page.ask('operation.cancel', { id })).ok)
  for (const name of ['one', 'two']) assert.deepEqual(Object.values(await ended(page, name)).slice(2, 4), ['cancelled', null])
  await soon(() => alive().length === 2) // the connection for reading and what it started
  await wait(LOOKS)
  const { state, stale } = await page.server(() => true, here.serverId)
  assert.deepEqual([state, stale, runs().length], ['running', false, 3])
})

// Ends that are no loss

each('a port on which nothing listens is no failure of SSH, and is not tried again by itself', async (t, client) => {
  const far = await another(t)
  await far.close()
  const { page, here, server, runs, alive } = await behind(t, { client, port: far.port, state: 'not-answering' })
  assert.equal(server.reason, `SSH works, but nothing listens on port ${far.port} of gpu-box. Start Ollama there.`)
  await wait(LOOKS)
  assert.deepEqual(alive(), [])
  if (runs) assert.equal(runs().length, 1)
  assert.equal((await page.server(() => true, here.serverId)).state, 'not-answering')
})

test('an Ollama that something a person does finds stopped is not asked again by itself', async t => {
  const { page, far, here, runs, alive } = await behind(t, { far: { models: [model('one')] }, timings: { ...FAST, memoryMs: 60_000, checkMs: 60_000 } })
  for (const socket of far.sockets) socket.end()
  await soon(() => !far.sockets.size && !alive().length)
  await wait(LOOKS) // on Windows the stand-in ends in two steps
  await far.close()
  const { error } = await page.ask('model.show', { ...here, model: 'one' })
  assert.match(error.message, /^SSH works, but nothing listens/)
  const { reason, next } = await reached(page, here, 'not-answering')
  assert.deepEqual([reason, next, runs().length], [error.message, 'retry', 2])
})

test('no other refusal is taken for a missing Ollama, and none is tried again by itself', async t => {
  for (const [hosts, reason, command] of [
    [{ refuse: 'forbidden' }, /^gpu-box does not pass connections on/, 'ssh gpu-box'],
    [{ refuse: 'refused', there: '10.0.0.5', config: { proxyjump: 'hop' } }, /^hop could not reach gpu-box: Connection refused\.$/, 'ssh hop'],
    [{ refuse: 'denied' }, /^gpu-box accepted no SSH key/, WINDOWS ? 'ssh gpu-box' : 'ssh-copy-id gpu-box']
  ]) {
    const { page, here, server, runs } = await behind(t, { hosts: { 'gpu-box': hosts }, state: 'not-connected' })
    assert.match(server.reason, reason)
    assert.deepEqual([server.command, server.next], [command, 'connect'])
    await wait(LOOKS)
    assert.equal(runs().length, 1)
    assert.deepEqual((await page.server(() => true, here.serverId)).reason, server.reason)
    const { error } = await page.ask('server.test', { id: null, dest: null, input: { kind: 'ssh', name: '', host: 'gpu-box', port: '1' } })
    assert.match(error.message, reason)
    assert.equal(error.command, command)
  }
})

test('where the other side closes after each answer, the server keeps running over one connection at a time', async t => {
  const { page, far, here, ask, runs } = await behind(t, { far: { models: [model('one')], behavior: { '*': { close: true } } } })
  const { length } = runs()
  await soon(() => runs().length > length + 5)
  assert.equal(far.stats.open, 1)
  assert.equal((await page.server(() => true, here.serverId)).state, 'running')
  await ask('model.update', { model: 'one' })
  const { state, result } = await ended(page, 'one')
  assert.deepEqual([state, result], ['done', 'current'])
})

test('Connect works where the other side closes after each answer, for a server that is not selected', async t => {
  const far = await another(t, { models: [model('one')], behavior: { '*': { close: true } } })
  const { ssh, runs, remove } = standIn({})
  const { worker, open } = await setup(t, { ssh, page: false })
  t.after(remove)
  const { id: serverId, dest } = await worker.servers.save({ id: null, dest: null, input: { kind: 'ssh', name: '', host: 'gpu-box', port: String(far.port) } })
  const page = open()
  assert.ok((await page.ask('connect', { serverId, dest })).ok)
  const { state, installed } = await page.server(() => true, serverId)
  assert.deepEqual([state, installed, runs().length], ['running', 1, 3])
  await wait(LOOKS)
  assert.deepEqual([(await page.server(() => true, serverId)).state, runs().length], ['running', 3])
})

test('what was found out about a server that is not selected stays while the panel is open', async t => {
  const { page, worker, open, far, here } = await behind(t, { idleMs: 300, far: { behavior: { '*': { text: '<html>' } } }, state: 'not-ollama' })
  await page.ask('select', { serverId: 'local', dest: worker.servers.list()[0].dest })
  await soon(() => !far.sockets.size)
  await wait(LOOKS)
  assert.equal((await page.server(() => true, here.serverId)).state, 'not-ollama')
  page.close()
  await soon(() => !worker.state.pages())
  assert.equal((await open().server(() => true, here.serverId)).state, 'not-connected')
})

test('where the other side closes an unused connection, the server keeps its state, and only the selected one is read again', async t => {
  const { page, worker, far, here, runs } = await behind(t)
  for (const socket of far.sockets) socket.end()
  await soon(() => runs().length === 2)
  await reached(page, here, 'running')
  await soon(() => far.sockets.size === 1)
  await page.ask('select', { serverId: 'local', dest: worker.servers.list()[0].dest })
  await page.ask('connect', here)
  const { length } = runs()
  await soon(() => far.sockets.size === 1)
  for (const socket of far.sockets) socket.end()
  await soon(() => !far.sockets.size)
  await wait(LOOKS)
  assert.deepEqual([(await page.server(() => true, here.serverId)).state, runs().length], ['running', length])
})

test('where the other side closes, a server that does not run is left alone', async t => {
  for (const [rule, state] of [[{ status: 401 }, 'sign-in'], [{ text: '<html>' }, 'not-ollama'], [{ drop: true }, 'not-answering']]) {
    const { page, here, runs } = await behind(t, { far: { behavior: { '*': { close: true, ...rule } } }, state })
    const { length } = runs()
    await wait(LOOKS)
    assert.equal(runs().length, length, state)
    assert.equal((await page.server(() => true, here.serverId)).state, state)
  }
})

test('a question that met the closing connection is asked again, and an answer that broke off is a loss', async t => {
  const { page, far, here, runs } = await behind(t)
  far.behavior['/api/ps'] = { drop: true, once: true }
  await soon(() => !far.behavior['/api/ps'] && far.stats.connections === 2)
  await wait(LOOKS)
  assert.equal((await page.server(() => true, here.serverId)).state, 'running')
  far.behavior['/api/ps'] = { half: true }
  const { reason } = await reached(page, here, 'not-connected')
  assert.equal(reason, 'Ollama on gpu-box closed the connection before its answer was complete.')
  await wait(LOOKS)
  assert.equal(runs().length, 2)

  const early = await behind(t, { far: { behavior: { '/api/ps': { half: true } } }, state: 'not-connected' }) // its version is known by then
  await wait(LOOKS)
  assert.equal((await early.page.server(() => true, early.here.serverId)).state, 'not-connected')
})

for (const how of ['reset', 'drop']) each(`a question that met a connection which Ollama ${how === 'reset' ? 'reset' : 'closed'} is asked again`, async (t, client) => {
  const { page, far, here, ask } = await behind(t, { client, timings: LATE, presentLimit: 60_000 })
  far.behavior['/api/ps'] = { [how]: true, once: true }
  far.loaded.push({ ...model('one'), size_vram: 5, context_length: 4096 }) // so that the second answer shows
  const { requests: { length }, stats: { connections } } = far
  await ask('refresh')
  const since = far.requests.slice(length).map(({ method, path }) => `${method} ${path}`)
  // Nothing but the refresh asks here, so the second question for the memory is the first one again, and there is no third.
  assert.deepEqual([since.slice(0, 2), since.filter(asked => asked.endsWith('/api/ps')).length, far.stats.connections - connections], [['GET /api/ps', 'GET /api/ps'], 2, 1])
  assert.deepEqual([(await page.server(() => true, here.serverId)).state, (await heads(page)).memory.stale, (await page.list('memory')).map(({ name }) => name)], ['running', false, ['one']])
})

// When it connects

test('the panel in another window brings a lost connection back', async t => {
  const { page, open, here, runs, endOf } = await behind(t)
  endOf('/api/ps')
  await reached(page, here, 'not-connected')
  open()
  await reached(page, here, 'running')
  assert.equal(runs().length, 2)
})

test('a server that was still being connected when the panel closed is not connected', async t => {
  const { page, worker, far, alive } = await behind(t, { far: { behavior: { '/api/version': SILENT } }, state: 'not-checked' })
  await soon(() => paths(far, '/api/version'))
  page.close()
  await soon(() => !worker.state.pages() && !alive().length)
  assert.equal(worker.state.selected().state, 'not-connected')
})

test('nor is one whose configuration was still being read', async t => {
  const { page, worker, all, runs } = await behind(t, { hosts: { 'gpu-box': { slow: 2000 } }, state: 'not-checked' })
  await soon(() => all().length)
  page.close()
  await soon(() => !worker.state.pages())
  await wait(50)
  assert.deepEqual([worker.state.selected().state, runs().length], ['not-connected', 0])
})

test('a load without an answer goes on when the panel closes while the server is still being connected', async t => {
  const answer = Promise.withResolvers()
  const { page, worker, open, far, ask } = await behind(t, { far: { models: [model('one')], behavior: { '/api/version': SILENT, '/api/generate': { until: answer.promise } } }, state: 'not-checked' })
  await ask('model.load', { model: 'one', keepAlive: null })
  await soon(() => paths(far, '/api/generate') && paths(far, '/api/version'))
  page.close()
  await soon(() => !worker.state.pages() && far.sockets.size === 1)
  answer.resolve()
  await soon(() => !worker.operations.running())
  assert.equal((await ended(open(), 'one')).state, 'done')
})

test('a server is not said to be without a connection when the panel is opened while a load there has no answer', async t => {
  const answer = Promise.withResolvers()
  const { page, worker, open, far, here, ask } = await behind(t, { far: { models: [model('one')], behavior: { '/api/version': SILENT, '/api/generate': { until: answer.promise } } }, state: 'not-checked' })
  await ask('model.load', { model: 'one', keepAlive: null })
  await soon(() => paths(far, '/api/generate') && paths(far, '/api/version'))
  await page.ask('select', { serverId: 'local', dest: 'local' })
  page.close()
  await soon(() => !worker.state.pages() && far.sockets.size === 1)
  const later = open()
  assert.equal((await later.server(() => true, here.serverId)).state, 'not-checked')
  answer.resolve()
  assert.equal((await ended(later, 'one')).state, 'done')
})

test('an operation on a server that was not connected goes on when the panel is opened again before it connects', async t => {
  const far = await another(t)
  const { ssh, all, remove } = standIn({ hosts: { 'gpu-box': { slow: 700 } } })
  const { page, worker, open } = await setup(t, { ssh })
  t.after(remove)
  const { id: serverId, dest } = await add(page, { kind: 'ssh', host: 'gpu-box', port: String(far.port) })
  assert.ok((await page.ask('model.pull', { serverId, dest, model: 'new' })).ok)
  await soon(() => all().length)
  page.close()
  await soon(() => !worker.state.pages())
  assert.equal((await ended(open(), 'new')).state, 'done')
})

test('a missing Ollama that an operation finds after the reading was lost is not taken for a lost connection', async t => {
  const { page, worker, open, here, ask, endOf, set, runs } = await behind(t, { far: { models: [model('one')] } })
  set({ hosts: { 'gpu-box': { refuse: 'refused', after: 1000 } } })
  const { length } = runs()
  await ask('model.load', { model: 'one', keepAlive: null })
  await soon(() => runs().length > length)
  endOf('/api/ps')
  await reached(page, here, 'not-answering')
  await page.ask('select', { serverId: 'local', dest: 'local' })
  page.close()
  await soon(() => !worker.state.pages())
  assert.equal((await open().server(() => true, here.serverId)).state, 'not-connected')
})

test('an operation that is about to connect goes on when the panel is closed and opened again', async t => {
  const { page, worker, open, far, here, ask, set, all } = await behind(t, { far: { models: [model('one')] }, timings: { ...FAST, memoryMs: 60_000, checkMs: 60_000 } })
  await page.ask('select', { serverId: 'local', dest: 'local' })
  for (const socket of far.sockets) socket.end()
  await soon(() => !far.sockets.size)
  await wait(LOOKS)
  set({ hosts: { 'gpu-box': { slow: 700 } } })
  const { length } = all()
  await ask('model.load', { model: 'one', keepAlive: null })
  await soon(() => all().length > length)
  page.close()
  await soon(() => !worker.state.pages())
  const later = open()
  await wait(50)
  assert.equal((await later.server(() => true, here.serverId)).state, 'running')
  assert.equal((await ended(later, 'one')).state, 'done')
})

test('no process starts before a person needs the server', async t => {
  const far = await another(t)
  const { ssh, all, runs, remove } = standIn({})
  mkdirSync(join(ssh.home, '.ssh'))
  writeFileSync(join(ssh.home, '.ssh', 'config'), 'Host first second\n')
  const { worker, open } = await setup(t, { ssh, page: false })
  t.after(remove)
  const saved = []
  for (const host of ['first', 'second']) {
    const { id: serverId, dest } = await worker.servers.save({ id: null, dest: null, input: { kind: 'ssh', name: '', host, port: String(far.port) } })
    saved.push({ serverId, dest })
  }
  const page = open()
  assert.deepEqual((await page.ask('ssh.hosts', {})).hosts, ['first', 'second'])
  await wait(LOOKS)
  for (const here of saved) {
    const { state, reason, next, checkedAt } = await page.server(() => true, here.serverId)
    assert.deepEqual([state, reason, next, checkedAt], ['not-connected', 'There is no SSH connection to it at the moment.', 'connect', null])
  }
  assert.equal(all().length, 0)
  assert.ok((await page.ask('connect', saved[0])).ok)
  await reached(page, saved[0], 'running')
  assert.equal(runs().length, 1)
  assert.ok((await page.ask('select', saved[1])).ok)
  await reached(page, saved[1], 'running')
  assert.equal(runs().length, 2)
})

test('Test connection and Save start one connection each, and the test ends its own', async t => {
  const far = await another(t, { version: '1.2.3' })
  const { ssh, runs, alive, remove } = standIn({})
  const { page } = await setup(t, { ssh })
  t.after(remove)
  const input = { kind: 'ssh', name: '', host: 'gpu-box', port: String(far.port) }
  assert.equal((await page.ask('server.test', { id: null, dest: null, input })).version, '1.2.3')
  assert.equal(runs().length, 1)
  await soon(() => !alive().length)
  const { id: serverId, dest } = await add(page, input)
  await reached(page, { serverId }, 'running')
  assert.equal(runs().length, 2)
  assert.equal((await page.ask('server.test', { id: serverId, dest, input })).version, '1.2.3')
  assert.equal(runs().length, 2)
})

test('whatever a person does with a server that refuses the login shows why, and the command', async t => {
  const { page, here, server, ask, far } = await behind(t, { hosts: { 'gpu-box': { refuse: 'denied' } }, state: 'not-connected' })
  assert.match(server.reason, /^gpu-box accepted no SSH key/)
  for (const [name, more] of [['server.test', { id: here.serverId, input: { kind: 'ssh', name: '', host: 'gpu-box', port: String(far.port) } }], ['model.show', { model: 'one' }]]) {
    const { error } = await page.ask(name, { ...here, ...more })
    assert.deepEqual([error.message, error.command], [server.reason, server.command], name)
  }
  await ask('model.pull', { model: 'one' })
  assert.equal((await ended(page, 'one')).reason, `${server.reason} ${server.command}`)
})

test('Test connection asks a saved server once, and leaves it as it was', async t => {
  const far = await another(t, { version: '1.2.3' })
  const { ssh, alive, remove } = standIn({})
  const { worker, open } = await setup(t, { ssh, page: false })
  t.after(remove)
  const input = { kind: 'ssh', name: '', host: 'gpu-box', port: String(far.port) }
  const { id, dest } = await worker.servers.save({ id: null, dest: null, input })
  const page = open()
  assert.equal((await page.ask('server.test', { id, dest, input })).version, '1.2.3')
  await soon(() => !alive().length)
  await wait(LOOKS)
  assert.equal(far.requests.length, 1)
  assert.equal((await page.server(() => true, id)).state, 'not-connected')
})

test('a server that is not selected keeps running when the panel opens while a load there says nothing yet', async t => {
  const { page, worker, open, far, here, ask, runs } = await behind(t, { idleMs: 300, far: { models: [model('one')], behavior: { '/api/generate': SILENT } } })
  await ask('model.load', { model: 'one', keepAlive: null })
  await soon(() => paths(far, '/api/generate'))
  await page.ask('select', { serverId: 'local', dest: worker.servers.list()[0].dest })
  page.close()
  await soon(() => far.sockets.size === 1 && !worker.state.pages())
  const { length } = runs()
  const later = open()
  await wait(LOOKS)
  assert.deepEqual([(await later.server(() => true, here.serverId)).state, runs().length], ['running', length])
})

test('a server that is not selected shows Running when the panel opens while an operation is connected to it', async t => {
  const { page, worker, open, far, here, ask, runs } = await behind(t, { idleMs: 300, hosts: { mute: { mute: true } }, far: { behavior: { pull: RUNS } } })
  const { id: serverId, dest } = await add(page, { kind: 'ssh', host: 'mute', port: String(far.port) })
  const { id } = await page.ask('model.pull', { serverId, dest, model: 'new' }) // not connected yet
  await ask('model.pull', { model: 'new' })
  await soon(() => paths(far, '/api/pull'))
  await page.ask('select', { serverId: 'local', dest: worker.servers.list()[0].dest })
  page.close()
  await soon(() => far.sockets.size === 1 && !worker.state.pages())
  const { length } = runs()
  const later = open()
  await reached(later, here, 'running')
  assert.equal((await later.server(() => true, serverId)).state, 'not-checked') // its pull still connects
  await wait(LOOKS)
  assert.equal(runs().length, length)
  assert.ok((await later.ask('operation.cancel', { id })).ok)
  await reached(later, { serverId, dest }, 'not-connected')
})

test('a window that opens keeps why a server cannot be used, while its connection waits to be used again', async t => {
  const { page, worker, here, server, open } = await behind(t, { far: { version: '0.4.7' }, state: 'too-old' })
  await page.ask('select', { serverId: 'local', dest: worker.servers.list()[0].dest })
  open()
  const { state, reason } = await page.server(() => true, here.serverId)
  assert.deepEqual([state, reason], ['too-old', server.reason])
})

test('a server is not Running before its lists have answered', async t => {
  const { page, worker, far, here, open } = await behind(t, { far: { behavior: { '/api/ps': SILENT } }, state: 'not-checked' })
  await soon(() => paths(far, '/api/ps'))
  await wait(50)
  assert.equal((await page.server(() => true, here.serverId)).state, 'not-checked')
  await page.ask('select', { serverId: 'local', dest: worker.servers.list()[0].dest })
  open() // nor when a window opens meanwhile
  await wait(50)
  assert.equal((await page.server(() => true, here.serverId)).state, 'not-checked')
})

test('a slow connection has more time than an address, and a silent Ollama behind it is not answering', async t => {
  const limits = { ...LIMITS, checkMs: 100 }
  const { far, here, page, alive } = await behind(t, { hosts: { 'gpu-box': { slow: 200 } }, limits: { ...limits, sshMs: 15_000 } })
  assert.equal(far.stats.connections, 1)
  page.close()
  const mute = await behind(t, { far: { behavior: { '*': SILENT } }, limits: { ...limits, sshMs: short(2000) }, state: 'not-answering' })
  assert.equal(mute.server.reason, 'The server did not answer in time.')
  await soon(() => !mute.alive().length)
  await wait(LOOKS)
  assert.equal(mute.runs().length, 1)
})

// Chats

// A conversation over SSH, asked for as a page does.
async function chatBehind(t, { hosts, timings, ...far } = {}) {
  const made = await behind(t, { hosts, ...timings && { timings }, far: { models: [model('gemma3')], ...far } })
  const { page, here } = made
  const read = () => page.ask('chat.read', { ...here, version: null })
  const wish = async (name, more) => {
    const { to, chat, turns } = await read()
    return page.ask(name, { ...here, to, chat, mark: turns.at(-1)?.answer.id ?? null, id: `${Math.random()}`, model: 'gemma3', remote: false, ...more })
  }
  await wish('chat.model')
  return { ...made, read, wish, done: () => soon(async () => { const { turns, waiting } = await read(); return !waiting && turns.at(-1)?.answer.state !== 'writing' && turns }) }
}

test('a message is one connection, which carries the list and the answer', async t => {
  const { far, runs, wish, done } = await chatBehind(t, { timings: { ...FAST, checkMs: 60_000 } }) // no other list comes in between
  const { length } = runs()
  assert.ok((await wish('chat.send', { text: 'One' })).ok)
  assert.equal((await done())[0].answer.state, 'complete')
  assert.equal(runs().length, length + 1)
  const { port } = far.requests.find(({ path }) => path === '/api/chat')
  assert.deepEqual(far.requests.filter(request => request.port === port).map(({ path }) => path), ['/api/tags', '/api/chat'])
})

for (const close of [false, true]) test(`a list that is out of date by the time it arrives is read again over the connection that then takes the message${close ? ', which is another one when the server closed the first' : ''}`, async t => {
  const { far, runs, here, page, wish, done } = await chatBehind(t, { timings: { ...FAST, checkMs: 60_000 } })
  const { length } = runs()
  const held = Promise.withResolvers()
  const lists = paths(far, '/api/tags')
  far.behavior['/api/tags'] = { until: held.promise, close }
  const sent = wish('chat.send', { text: 'One' })
  await soon(() => paths(far, '/api/tags') > lists)
  delete far.behavior['/api/tags']
  await page.ask('refresh', here)
  await soon(() => paths(far, '/api/tags') > lists + 1)
  await wait(100)
  held.resolve()
  assert.ok((await sent).ok)
  assert.equal((await done())[0].answer.state, 'complete')
  const { port } = far.requests.find(({ path }) => path === '/api/chat')
  assert.deepEqual(far.requests.filter(request => request.port === port).map(({ path }) => path), [...close ? [] : ['/api/tags'], '/api/tags', '/api/chat'])
  assert.deepEqual([paths(far, '/api/chat'), runs().length], [1, length + (close ? 2 : 1)])
})

test('no other connection gets a message when the first one closes after the list', async t => {
  const { far, runs, wish, done } = await chatBehind(t, { timings: { ...FAST, checkMs: 60_000 } }) // a check would make a connection of its own
  const { length } = runs()
  far.behavior['/api/tags'] = { close: true }
  await wish('chat.send', { text: 'One' })
  assert.equal((await done())[0].answer.state, 'failed')
  assert.equal(paths(far, '/api/chat'), 0)
  assert.equal(runs().length, length + 1)
})

const LEADS = { hostname: '10.0.0.9', user: 'other', port: '2222', proxycommand: 'nc other 22' }
for (const at of ['gpu-box', 'hop']) for (const [key, value] of Object.entries(LEADS)) {
  if (at === 'gpu-box' && key === 'proxycommand') continue // it has a jump host, which goes first
  test(`a conversation is held back when the settings give ${at} another ${key}`, async t => {
    const hosts = { 'gpu-box': { config: { hostname: '10.0.0.5', proxyjump: 'hop' } }, hop: { config: { hostname: '10.0.0.1' } } }
    const { far, set, wish, done } = await chatBehind(t, { hosts })
    await wish('chat.send', { text: 'One' })
    await done()
    const next = structuredClone(hosts)
    next[at].config[key] = value
    set({ hosts: next })
    for (const [name, more] of [['chat.send', { text: 'Two' }], ['chat.regenerate', {}]]) assert.equal((await wish(name, more)).error?.kind, 'elsewhere', name)
    assert.equal(paths(far, '/api/chat'), 1)
    assert.equal((await done()).length, 1)
    assert.deepEqual(await wish('chat.new'), { ok: true })
    await wish('chat.model')
    assert.ok((await wish('chat.send', { text: 'Three' })).ok)
    assert.equal((await done()).length, 1)
  })
}
