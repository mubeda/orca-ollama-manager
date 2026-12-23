import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { LOCAL_ID } from '../worker/servers.mjs'
import { orcaProgram, orcaRunner } from '../worker/status.mjs'
import { model, startOllama } from './fake-ollama.mjs'
import { fakeOrca } from './fake-orca.mjs'
import { FAST, LATE, setup, until } from './plugin.mjs'

const HERE = { serverId: LOCAL_ID, dest: LOCAL_ID }
const DONE = [{ status: 'success' }]
const RUNS = [{ status: 'pulling' }, 60_000]
const PLUGIN = 'ollama-manager'

const record = (number, state = 'running') => ({
  id: randomUUID(), kind: 'pull', serverId: LOCAL_ID, serverName: 'This computer', dest: LOCAL_ID, model: `model-${number}`,
  state, reason: null, startedAt: number, endedAt: null
})
const kept = (...operations) => {
  const orca = fakeOrca()
  orca.data.storage.set('operations', { v: 1, operations })
  return orca
}
const pull = (worker, name = 'gemma3') => worker.operations.pull({ ...HERE, model: name })
const bar = orca => orca.statusBar.at(-1)

// Notifications

test('a pull that ends without a panel gives one notification, which names model, server and result', async t => {
  const { orca, worker, ollama } = await setup(t, { page: false, local: { behavior: { pull: DONE } } })
  await pull(worker)
  await until(() => orca.notifications.length)
  ollama.behavior.pull = [{ error: 'no space left on device' }]
  await pull(worker)
  await until(() => orca.notifications.length === 2)
  ollama.behavior.pull = [{ status: 'pulling' }, 'close']
  await pull(worker)
  await until(() => orca.notifications.length === 3)
  ollama.behavior.pull = DONE
  ollama.models.push(model('gemma3'))
  await worker.operations.update({ ...HERE, model: 'gemma3' })
  await until(() => orca.notifications.length === 4)
  await wait(50)
  assert.deepEqual(orca.notifications.map(({ title }) => title), ['gemma3: Downloaded', 'gemma3: Failed', 'gemma3: Interrupted', 'gemma3: Already up to date'])
  assert.equal(orca.notifications[1].body, 'On This computer. no space left on device')
  assert.ok(orca.notifications.every(({ body }) => body.startsWith('On This computer.')))
})

test('no notification comes while the panel is open, after Cancel, for a load, or when they are off', async t => {
  const { orca, worker, open, ollama } = await setup(t, { page: false, local: { models: [model('gemma3')], behavior: { pull: DONE } } })
  const page = open()
  const ended = async () => {
    await until(() => worker.operations.running() === 0)
    await wait(30)
  }
  await until(() => worker.state.pages())
  await pull(worker)
  await ended()
  page.close()
  await until(() => !worker.state.pages())
  await worker.operations.load({ ...HERE, model: 'gemma3', keepAlive: null })
  await ended()
  ollama.behavior.pull = RUNS
  worker.operations.cancel((await pull(worker)).id)
  await ended()
  orca.data.settings.set('notifyWhenPullEnds', false)
  ollama.behavior.pull = DONE
  await pull(worker)
  await ended()
  assert.deepEqual(orca.notifications, [])
  orca.data.settings.set('notifyWhenPullEnds', true)
  await pull(worker)
  await until(() => orca.notifications.length === 1)
})

test('a panel that was closed a moment ago counts as closed', async t => {
  const { orca, worker, page } = await setup(t, { local: { behavior: { pull: [{ status: 'pulling' }, 60, ...DONE] } }, timings: { ...FAST, sureMs: 60_000 } })
  await pull(worker)
  page.close()
  await until(() => orca.notifications.length === 1)
})

test('a pull that ended while one of two windows was open is not told, also when that one closes right after it', async t => {
  const { orca, worker, open } = await setup(t, { page: false, local: { behavior: { pull: DONE } }, timings: { ...LATE, hereMs: 200 } })
  const [hidden, shown] = [open(), open()]
  await until(() => bar(orca)?.tooltip.includes('Running'))
  hidden.close()
  await pull(worker)
  await until(() => !worker.operations.running())
  await wait(30)
  shown.closeWindow()
  await wait(300)
  assert.deepEqual(orca.notifications, [])
})

test('a pull that waits to be told when the worker ends asks Orca for nothing more', async t => {
  const { orca, worker, page } = await setup(t, { local: { behavior: { pull: DONE } }, timings: { ...LATE, hereMs: 60_000 } })
  await until(() => bar(orca)?.tooltip.includes('Running'))
  page.close()
  await pull(worker)
  await until(() => !worker.operations.running())
  await wait(30)
  const asked = []
  const { get } = orca.settings
  orca.settings.get = name => { asked.push(name); return get(name) }
  await worker.close()
  await wait(30)
  assert.deepEqual([asked, orca.notifications], [[], []])
})

test('the memory is not read again after a load that ends when the panel was just closed', async t => {
  const { worker, page, ollama } = await setup(t, { local: { models: [model('gemma3')], behavior: { '/api/generate': { delay: 60 } } }, timings: LATE })
  const reads = () => ollama.requests.filter(({ path }) => path === '/api/ps').length
  await until(() => reads() === 1)
  await worker.operations.load({ ...HERE, model: 'gemma3', keepAlive: null })
  await until(() => reads() === 2)
  await worker.operations.load({ ...HERE, model: 'gemma3', keepAlive: null })
  page.close()
  await until(() => !worker.operations.running())
  await wait(100)
  assert.equal(reads(), 2)
})

test('a notification has the result also of a model with a long name', async t => {
  const { orca, worker } = await setup(t, { page: false, local: { behavior: { pull: DONE } } })
  await pull(worker, 'm'.repeat(300))
  await until(() => orca.notifications.length)
  assert.match(orca.notifications[0].title, /^m{150}: Downloaded$/)
})

test('a panel that opens while Orca is asked for the setting shows the end itself', async t => {
  const { orca, worker, open } = await setup(t, { page: false, local: { behavior: { pull: DONE } } })
  const { get } = orca.settings
  let go
  orca.settings.get = key => new Promise(resolve => { go = () => resolve(get(key)) })
  await pull(worker)
  await until(() => go)
  open()
  await until(() => worker.state.pages())
  go()
  await wait(50)
  assert.deepEqual(orca.notifications, [])
})

test('an end that the panel showed is not told, also when the panel closes right after it', async t => {
  const { orca, worker, page } = await setup(t, { local: { behavior: { pull: DONE } } })
  await until(() => worker.state.pages())
  const { get } = orca.settings
  orca.settings.get = async key => {
    page.close()
    await until(() => !worker.state.pages())
    return get(key)
  }
  await pull(worker)
  await until(() => worker.operations.running() === 0)
  await wait(30)
  page.close()
  await wait(50)
  assert.deepEqual(orca.notifications, [])
})

test('nothing is sent to Orca once the worker is being closed', async t => {
  const { orca, worker, ollama } = await setup(t, { local: { behavior: { pull: DONE } } })
  await until(() => worker.state.pages())
  await until(() => bar(orca)?.tooltip.includes('Running'))
  ollama.behavior['/api/tags'] = { silent: true }
  const { length } = ollama.requests
  await pull(worker)
  await until(() => ollama.requests.slice(length).some(({ path }) => path === '/api/pull') && ollama.requests.at(-1).path === '/api/tags')
  await until(() => bar(orca).text === '1')
  const sent = orca.statusBar.length
  await worker.close()
  await wait(50)
  assert.deepEqual([orca.notifications, orca.statusBar.length], [[], sent])
})

test('downloads that ran when Orca ended are told once after the start', async t => {
  const orca = kept(record(1), record(2), record(3, 'done'))
  const first = await setup(t, { orca, page: false })
  assert.deepEqual(orca.notifications, [])
  await until(() => orca.notifications.length)
  assert.deepEqual(orca.notifications, [{ title: 'Ollama Manager', body: '2 downloads were interrupted. Open the panel to resume them.' }])
  await first.worker.close()
  const again = fakeOrca({ data: orca.data })
  await setup(t, { orca: again, page: false })
  await wait(2 * FAST.startMs)
  assert.deepEqual(again.notifications, [])

  const one = kept(record(1))
  await setup(t, { orca: one, page: false })
  await until(() => one.notifications.length)
  assert.equal(one.notifications[0].body, 'model-1 on This computer was interrupted. Open the panel to resume it.')
})

test('a panel that is drawn again after the start shows them itself, and so does an end within that time', async t => {
  const orca = kept(record(1), record(2))
  const { open, worker: seen } = await setup(t, { orca, page: false })
  await wait(FAST.startMs / 2)
  open().close()
  await wait(FAST.startMs)
  assert.deepEqual(orca.notifications, [])
  await seen.close()
  const later = fakeOrca({ data: orca.data })
  await setup(t, { orca: later, page: false })
  await wait(2 * FAST.startMs)
  assert.deepEqual(later.notifications, [])

  const short = kept(record(1))
  const { worker } = await setup(t, { orca: short, page: false })
  await worker.close()
  await wait(2 * FAST.startMs)
  assert.deepEqual(short.notifications, [])
  const next = fakeOrca({ data: short.data })
  await setup(t, { orca: next, page: false })
  await until(() => next.notifications.length)
  assert.match(next.notifications[0].body, /^model-1 on This computer was interrupted/)
})

test('what Orca did not take is told after the next start', async t => {
  const orca = kept(record(1))
  let asked
  orca.settings.get = () => new Promise(() => { asked = true })
  const { worker } = await setup(t, { orca, page: false })
  await until(() => asked)
  await worker.close()

  const failing = fakeOrca({ data: orca.data })
  const { call } = failing.host
  failing.host.call = async (method, params) => {
    if (method === 'notifications.show') throw new Error('no notifications')
    return call(method, params)
  }
  const second = await setup(t, { orca: failing, page: false })
  await until(() => failing.log.lines.some(line => /no notifications/.test(line)))
  await second.worker.close()

  const last = fakeOrca({ data: orca.data })
  await setup(t, { orca: last, page: false })
  await until(() => last.notifications.length === 1)
})

test('a download that ended while the setting was read is not told as interrupted', async t => {
  const orca = kept(record(1))
  const setting = Promise.withResolvers()
  const { get } = orca.settings
  let asked
  orca.settings.get = async key => {
    asked = true
    await setting.promise
    return get(key)
  }
  const { worker, open } = await setup(t, { orca, page: false, local: { behavior: { pull: DONE } } })
  await until(() => asked)
  const page = open()
  await until(() => worker.state.pages())
  assert.ok((await page.ask('operation.resume', { id: orca.data.storage.get('operations').operations[0].id })).ok)
  await until(() => !worker.operations.running())
  page.close()
  await until(() => !worker.state.pages())
  setting.resolve()
  await wait(50)
  assert.ok(!orca.notifications.some(({ body }) => /interrupted/.test(body)))
})

test('with notifications off, what was interrupted counts as told', async t => {
  const orca = kept(record(1))
  orca.data.settings.set('notifyWhenPullEnds', false)
  const { worker } = await setup(t, { orca, page: false })
  await until(() => !worker.operations.untold().length)
  assert.deepEqual(orca.notifications, [])
})

test('a download that was resumed is not told as interrupted', async t => {
  const orca = kept(record(1))
  const { worker } = await setup(t, { orca, page: false, local: { behavior: { pull: RUNS } } })
  await worker.operations.resume(orca.data.storage.get('operations').operations[0].id)
  await wait(2 * FAST.startMs)
  assert.deepEqual(orca.notifications, [])
})

test('what was interrupted is told with the name that its server has now', async t => {
  const orca = kept({ ...record(1), serverId: 'box', dest: 'd', serverName: 'Old' }, { ...record(2), serverId: 'gone', dest: 'd' })
  orca.data.storage.set('servers', { v: 1, selected: LOCAL_ID, loose: [], servers: [{ id: 'box', kind: 'address', name: 'New', url: 'http://127.0.0.1:1', dest: 'd' }] })
  await setup(t, { orca, page: false })
  await until(() => orca.notifications.length)
  assert.deepEqual(orca.notifications.map(({ body }) => body), ['model-1 on New was interrupted. Open the panel to resume it.'])
})

// Status bar

test('the status bar has the number of what runs, on all servers', async t => {
  const { orca, worker, ollama } = await setup(t, { page: false, local: { models: [model('three')], behavior: { pull: RUNS, '/api/generate': { silent: true } } } })
  await until(() => bar(orca))
  assert.deepEqual([bar(orca).text, bar(orca).tone], ['', 'neutral'])
  const ids = [(await pull(worker, 'one')).id, (await pull(worker, 'two')).id]
  await until(() => bar(orca).text === '2')
  assert.equal(bar(orca).tone, 'accent')
  await worker.operations.load({ ...HERE, model: 'three', keepAlive: null })
  await until(() => bar(orca).text === '3')
  const other = await startOllama({ behavior: { pull: RUNS } })
  t.after(() => other.close())
  const { id, dest } = await worker.servers.save({ id: null, dest: null, input: { kind: 'address', name: '', address: other.url } })
  ids.push((await worker.operations.pull({ serverId: id, dest, model: 'four' })).id)
  await until(() => bar(orca).text === '4')
  const before = orca.statusBar.length
  await wait(100)
  assert.ok(orca.statusBar.length <= before + 1, 'nothing is sent when nothing changed')
  for (const id of ids) worker.operations.cancel(id)
  await until(() => bar(orca).text === '1')
  assert.ok(ollama.requests.length)
})

test('its tooltip has the last known state of the selected server and when that was', async t => {
  let now = Date.UTC(2026, 11, 22, 10, 0)
  const { orca, worker, open } = await setup(t, { page: false, now: () => now })
  await until(() => bar(orca))
  assert.equal(bar(orca).tooltip, 'This computer: Not checked.')
  const page = open()
  await until(() => / Running, as of /.test(bar(orca).tooltip))
  page.close()
  await until(() => !worker.state.pages())
  const seen = bar(orca).tooltip
  now += 3_600_000
  await until(() => orca.statusBar.length > 3 && bar(orca).tooltip === seen)
  assert.ok(seen.includes(new Date(Date.UTC(2026, 11, 22, 10, 0)).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })), seen)

  const other = await startOllama()
  t.after(() => other.close())
  await worker.servers.save({ id: null, dest: null, input: { kind: 'address', name: 'x'.repeat(60), address: other.url } })
  const added = worker.servers.list()[1]
  await worker.servers.select(added.id, added.dest)
  await until(() => bar(orca).tooltip.startsWith('xxxx'))
  assert.match(bar(orca).tooltip, /^x{60}: Not checked\.$/)
})

test('the item is sent again from time to time, and not after the worker ended', async t => {
  const { orca, worker } = await setup(t, { page: false, timings: { ...FAST, barMs: 40 } })
  await until(() => orca.statusBar.length > 4)
  assert.equal(new Set(orca.statusBar.map(item => JSON.stringify(item))).size, 1)
  await worker.close()
  const { length } = orca.statusBar
  await wait(150)
  assert.equal(orca.statusBar.length, length)
})

test('updates of the item follow one another, so an older one never comes last', async t => {
  const orca = fakeOrca()
  const { call } = orca.host
  let under = 0, most = 0
  orca.host.call = async (method, params) => {
    if (method !== 'statusBar.update') return call(method, params)
    most = Math.max(most, ++under)
    await wait(params.text ? 250 : 5) // the number takes longer than its end
    under--
    return call(method, params)
  }
  const { worker } = await setup(t, { orca, page: false, local: { behavior: { pull: [{ status: 'pulling' }, 200, ...DONE] } } })
  await pull(worker)
  await until(() => orca.statusBar.some(({ text }) => text === '1') && bar(orca).text === '')
  await wait(100)
  assert.deepEqual([most, bar(orca).text], [1, ''])
})

test('an update that Orca takes too late does not stay over a newer one', async t => {
  const orca = fakeOrca()
  const { call } = orca.host
  const held = Promise.withResolvers()
  let first = true
  orca.host.call = async (method, params) => {
    if (params?.text === '1' && first) {
      first = false
      await held.promise
    }
    return call(method, params)
  }
  const { worker } = await setup(t, { orca, page: false, timings: { ...FAST, barMs: 300 }, local: { behavior: { pull: RUNS } } })
  const { id } = await pull(worker)
  await until(() => !first)
  worker.operations.cancel(id)
  const { length } = orca.statusBar
  await until(() => orca.statusBar.length > length)
  held.resolve()
  await until(() => orca.statusBar.some(({ text }) => text === '1'))
  await wait(50) // sooner than it is sent again anyway
  assert.equal(bar(orca).text, '')
})

test('an update that Orca takes late, while a newer one is on its way, does not stay either', async t => {
  const orca = fakeOrca()
  const { call } = orca.host
  const held = [Promise.withResolvers(), Promise.withResolvers()]
  let calls = 0
  orca.host.call = async (method, params) => {
    if (method !== 'statusBar.update') return call(method, params)
    calls++
    if (params.text === '1' && calls === 2) await held[0].promise
    const taken = await call(method, params)
    if (calls === 3) await held[1].promise // it is shown, and Orca has not said so yet
    return taken
  }
  const { worker } = await setup(t, { orca, page: false, timings: { ...FAST, barMs: 400 }, local: { behavior: { pull: RUNS } } })
  await until(() => orca.statusBar.length === 1)
  const { id } = await pull(worker)
  await until(() => calls === 2)
  worker.operations.cancel(id)
  await until(() => calls === 3)
  held[0].resolve()
  await until(() => bar(orca).text === '1')
  held[1].resolve()
  await wait(50)
  assert.equal(bar(orca).text, '')
})

test('an Orca that does not answer logs nothing once the worker ended', async t => {
  const orca = fakeOrca()
  orca.host.call = () => new Promise(() => {})
  const { worker } = await setup(t, { orca, page: false, timings: { ...FAST, barMs: 100 } })
  await worker.close()
  await wait(200)
  assert.ok(!orca.log.lines.some(line => /status bar/.test(line)))
})

test('an Orca without a window has no status bar, and one that does not answer stops nothing', async t => {
  const none = fakeOrca()
  none.host.has = method => method !== 'statusBar.update'
  await setup(t, { orca: none, page: false })
  await wait(50)
  assert.deepEqual(none.statusBar, [])

  const failing = fakeOrca()
  failing.host.call = async () => { throw Object.assign(new Error('unavailable'), { code: 'unavailable' }) }
  const { worker } = await setup(t, { orca: failing, page: false, local: { behavior: { pull: DONE } } })
  await pull(worker)
  await until(() => worker.operations.running() === 0)
  await wait(50)

  const throwing = fakeOrca()
  const { call } = throwing.host
  throwing.host.call = (method, params) => {
    if (params?.text === '1') throw new Error('no status bar')
    return call(method, params)
  }
  const second = await setup(t, { orca: throwing, page: false, local: { behavior: { pull: DONE } } })
  await pull(second.worker)
  await until(() => second.worker.operations.running() === 0)
  assert.ok(throwing.log.lines.some(line => /no status bar/.test(line)))
})

test('an update that failed does not hold back what happened meanwhile', async t => {
  const orca = fakeOrca()
  const { call } = orca.host
  let failed = 0
  orca.host.call = async (method, params) => {
    if (params?.text !== '1' || failed++) return call(method, params)
    await wait(100)
    throw new Error('no status bar')
  }
  const { worker } = await setup(t, { orca, page: false, timings: { ...FAST, barMs: 60_000 }, local: { behavior: { pull: RUNS } } })
  await until(() => bar(orca))
  worker.operations.cancel((await pull(worker)).id)
  await until(() => orca.statusBar.length === 2)
  assert.deepEqual([failed, bar(orca).text], [1, ''])
  await pull(worker)
  await until(() => bar(orca).text === '1')
})

test('an update that gets no answer is given up after a while', async t => {
  const orca = fakeOrca()
  const { call } = orca.host
  let held = 0
  orca.host.call = (method, params) => params?.text === '1' && !held++ ? new Promise(() => {}) : call(method, params)
  const { worker } = await setup(t, { orca, page: false, timings: { ...FAST, barMs: 150 }, local: { behavior: { pull: RUNS } } })
  await pull(worker)
  await until(() => orca.statusBar.some(({ text }) => text === '1'))
  assert.ok(orca.log.lines.some(line => /did not take the status bar item in time/.test(line)))
})

test('a start that fails leaves no timer behind', async t => {
  const orca = kept(record(1))
  orca.commands.register = () => { throw new Error('no commands') }
  await assert.rejects(setup(t, { orca, page: false }), /no commands/)
  await wait(2 * FAST.startMs)
  assert.deepEqual([orca.notifications, orca.statusBar], [[], []])
})

// The command that opens the panel

// Orca's command line with some installations. `logs` gives what each has written.
function commandLine(orca, installed, { open = () => ({}) } = {}) {
  const calls = []
  const runOrca = async args => {
    if (args[0] === 'host') throw new Error('no hosts here') // what a panel that opens asks
    calls.push(args)
    const [, action, key] = args
    assert.equal(args.at(-1), '--json')
    if (action === 'list') return { plugins: Object.keys(installed).map(pluginKey => ({ pluginKey })) }
    if (action === 'logs') return { pluginKey: key, lines: (installed[key] === 'own' ? orca.log.lines : installed[key]).map(line => ({ ts: 1, level: 'info', line })) }
    assert.deepEqual(args.slice(3, 5), ['--panel', 'ollama'])
    return open(key)
  }
  const opened = () => calls.filter(([, action]) => action === 'open').map(([, , key]) => key)
  return { runOrca, calls, opened }
}

test('the command opens the panel of this installation, whatever else is installed', async t => {
  for (const own of [`mubeda.${PLUGIN}`, `local.${PLUGIN}`]) {
    const orca = fakeOrca()
    const installed = { [`mubeda.${PLUGIN}`]: ['another line'], [`local.${PLUGIN}`]: [], [`other.not-${PLUGIN}`]: [], 'some.plugin': [] }
    installed[own] = 'own'
    const { runOrca, calls, opened } = commandLine(orca, installed)
    await setup(t, { orca, page: false, runOrca })
    await Promise.all([orca.command('openPanel'), orca.command('openPanel')])
    await orca.command('openPanel')
    assert.deepEqual(opened(), [own, own, own])
    assert.equal(calls.filter(([, action]) => action === 'list').length, 1, 'the key stays the same')
    assert.ok(calls.every(([, action, key]) => action !== 'logs' || key.endsWith(`.${PLUGIN}`)))
  }
})

test('nothing is opened when it is not certain which installation this is', async t => {
  for (const installed of [{ [`local.${PLUGIN}`]: ['of another copy'] }, { [`local.${PLUGIN}`]: 'own', [`mubeda.${PLUGIN}`]: 'own' }, { 'some.plugin': 'own' }]) {
    const orca = fakeOrca()
    const { runOrca, opened } = commandLine(orca, installed)
    await setup(t, { orca, page: false, runOrca })
    await assert.rejects(orca.command('openPanel'), /could not tell which of its installations/)
    assert.match(bar(orca).tooltip, /could not tell which of its installations this is\. Open Ollama from the sidebar\.$/)
    assert.deepEqual(opened(), [])
  }
})

test('without a project the command fails, and the tooltip says what to do until the panel was opened', async t => {
  const orca = fakeOrca()
  let failure = Object.assign(new Error('No workspace is showing.'), { code: 'no_workspace' })
  const { runOrca } = commandLine(orca, { [`local.${PLUGIN}`]: 'own' }, { open() { if (failure) throw failure } })
  const { open, worker } = await setup(t, { orca, page: false, runOrca })
  const HINT = /Open a project first/
  await assert.rejects(orca.command('openPanel'), /No workspace is showing/)
  await until(() => HINT.test(bar(orca).tooltip))
  assert.equal(orca.log.lines.some(line => /No workspace/.test(line)), false, 'it is no fault of the plugin')
  failure = new Error('x'.repeat(1000))
  await assert.rejects(orca.command('openPanel'))
  assert.match(bar(orca).tooltip, /x$/)
  failure = undefined
  await orca.command('openPanel')
  await until(() => !/x/.test(bar(orca).tooltip))
  failure = Object.assign(new Error('No workspace is showing.'), { code: 'no_workspace' })
  await assert.rejects(orca.command('openPanel'))
  await until(() => HINT.test(bar(orca).tooltip))
  open() // from the sidebar
  await until(() => worker.state.pages() && !HINT.test(bar(orca).tooltip))
})

test('the program of the Orca that runs is used first', () => {
  const find = (platform, app, files, env = {}) => orcaProgram({ platform, env, app, exists: file => files.includes(file.replaceAll('\\', '/')) }).replaceAll('\\', '/')
  const mac = '/Applications/Orca.app/Contents'
  assert.equal(find('darwin', `${mac}/Frameworks/Orca Helper.app/Contents/MacOS/Orca Helper`, [`${mac}/Resources/bin/orca`], { ORCA_CLI_COMMAND: '/other/orca' }), `${mac}/Resources/bin/orca`)
  assert.equal(find('linux', '/opt/Orca/orca', ['/opt/Orca/resources/bin/orca-ide']), '/opt/Orca/resources/bin/orca-ide')
  assert.equal(find('linux', '/opt/Orca/orca', ['/opt/resources/bin/orca-ide', '/named/orca-ide'], { ORCA_CLI_COMMAND: '/named/orca-ide' }), '/named/orca-ide')
  assert.equal(find('win32', '/x/Orca/Orca.exe', ['/x/Orca/resources/bin/orca.exe']), '/x/Orca/resources/bin/orca.exe')
  assert.equal(find('linux', '/usr/bin/node', ['/named/orca-ide'], { ORCA_CLI_COMMAND: '/named/orca-ide' }), '/named/orca-ide')
  assert.equal(find('linux', '/usr/bin/node', []), 'orca-ide')
  assert.equal(find('darwin', '/usr/bin/node', [], { ORCA_CLI_COMMAND: '/gone/orca' }), 'orca')
  assert.equal(find('win32', '/x/node.exe', ['/x/orca.cmd'], { ORCA_CLI_COMMAND: '/x/orca.cmd' }), 'orca')
})

test('an answer of the command line is its result, or an error with its code', async () => {
  const run = orcaRunner(process.execPath)
  const say = (answer, code = 0) => run(['-e', `console.log(${JSON.stringify(typeof answer === 'string' ? answer : JSON.stringify(answer))}); process.exitCode = ${code}`])
  assert.deepEqual(await say({ ok: true, result: { a: 1 } }), { a: 1 })
  await assert.rejects(say({ ok: false, error: { code: 'no_workspace', message: 'No workspace.' } }, 1), { code: 'no_workspace', message: 'No workspace.' })
  await assert.rejects(say('no JSON'), /did not answer/)
  await assert.rejects(orcaRunner('/no/such/program')(['x']), /did not answer/)
  // What a program printed before it failed is no answer, and neither is one that does not say `true`.
  await assert.rejects(say({ ok: true, result: { a: 1 } }, 1), /did not answer/)
  await assert.rejects(say({ ok: 'false', result: { a: 1 } }), /did not answer/)
  await assert.rejects(say({ ok: 1, result: { a: 1 } }), /did not answer/)
})

const alive = pid => { try { return process.kill(pid, 0) } catch { return false } }
// A program that says where it runs and then stays. It does not end when it is asked to, and what it printed
// would count as an answer if it were let to end by itself.
function staying(t) {
  const folder = mkdtempSync(join(tmpdir(), 'ollama-manager-runner-'))
  t.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 20 }))
  const file = join(folder, 'pid')
  return {
    args: ['-e', `process.on('SIGTERM', () => {}); console.log('{"ok":true,"result":{}}'); require('fs').writeFileSync(${JSON.stringify(file)}, String(process.pid)); setTimeout(() => {}, 5000)`],
    pid: () => until(() => existsSync(file) && Number(readFileSync(file, 'utf8')))
  }
}

test('a command line that does not end is ended at its limit, and at once when it is no longer wanted', async t => {
  const slow = staying(t)
  const start = Date.now()
  await assert.rejects(orcaRunner(process.execPath, 1500)(slow.args), /did not answer/)
  assert.ok(Date.now() - start >= 1400 && Date.now() - start < 10_000, `${Date.now() - start} ms`)
  const first = await slow.pid()
  await until(() => !alive(first))

  const unwanted = staying(t)
  const stop = new AbortController()
  const asked = orcaRunner(process.execPath)(unwanted.args, { signal: stop.signal })
  const second = await unwanted.pid()
  const at = Date.now()
  stop.abort()
  await assert.rejects(asked, /did not answer/)
  assert.ok(Date.now() - at < 1000, `${Date.now() - at} ms`)
  // The request fails at once whatever becomes of the program, which would end by itself after 5 seconds.
  await until(() => !alive(second))
  assert.ok(Date.now() - at < 2500, `the program went on for ${Date.now() - at} ms`)
})

// The program answers at once and ends well 0.3 seconds after the limit, while this process is too busy to see the limit pass.
test('an answer that ends after the limit is none, also when the limit passed unnoticed', async () => {
  const asked = orcaRunner(process.execPath, 1000)(['-e', `console.log('{"ok":true,"result":{}}'); setTimeout(() => {}, 1300)`])
  asked.catch(() => {})
  await wait(800)
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000)
  await assert.rejects(asked, /did not answer/)
})

test('a command line that is no longer wanted before it starts is refused and not started', async t => {
  const never = staying(t)
  const gone = new AbortController()
  gone.abort()
  await assert.rejects(orcaRunner(process.execPath)(never.args, { signal: gone.signal }), /did not answer/)
  await wait(500)
  assert.equal(await Promise.race([never.pid(), wait(100).then(() => 'not started')]), 'not started')
})

// The program has answered and ended, and a helper of it holds what it printed into for 4 more seconds. On Windows
// the request ends when the program does, with the helper still there (seen on Windows 11), so there is nothing to wait for.
test('a command line fails at its limit, and at once when it is no longer wanted, also while something keeps its output open', { skip: process.platform === 'win32' && 'the output closes with the program there' }, async t => {
  const folder = mkdtempSync(join(tmpdir(), 'ollama-manager-runner-'))
  t.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 20 }))
  const file = join(folder, 'answered')
  const helper = `require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 4000)'], { stdio: 'inherit' }).unref()`
  const args = ['-e', `console.log('{"ok":true,"result":{}}'); ${helper}; require('fs').writeFileSync(${JSON.stringify(file)}, '1')`]
  // At the limit, too, it is no answer: what else would be printed is not known.
  const start = Date.now()
  await assert.rejects(orcaRunner(process.execPath, 1500)(args), /did not answer/)
  assert.ok(Date.now() - start >= 1400 && Date.now() - start < 3500, `${Date.now() - start} ms`)
  rmSync(file)

  const stop = new AbortController()
  const asked = orcaRunner(process.execPath)(args, { signal: stop.signal })
  await until(() => existsSync(file) && readFileSync(file, 'utf8'))
  await wait(300)
  const at = Date.now()
  stop.abort()
  await assert.rejects(asked, /did not answer/)
  assert.ok(Date.now() - at < 1000, `${Date.now() - at} ms`)
})

test('the end of the worker ends what the command asked Orca, and nothing more is asked', async t => {
  const orca = fakeOrca()
  const held = Promise.withResolvers()
  const calls = []
  const runOrca = async (args, { signal } = {}) => {
    calls.push({ args, signal })
    if (args[1] === 'list') await held.promise
    return args[1] === 'list' ? { plugins: [{ pluginKey: `local.${PLUGIN}` }] } : { lines: orca.log.lines.map(line => ({ line })) }
  }
  const { worker } = await setup(t, { orca, page: false, runOrca })
  const opening = orca.command('openPanel')
  await until(() => calls.length === 1)
  assert.equal(calls[0].signal?.aborted, false)
  await worker.close()
  assert.equal(calls[0].signal.aborted, true)
  held.resolve()
  await assert.rejects(opening)
  await wait(20)
  assert.deepEqual(calls.map(({ args }) => args[1]), ['list'])
})

// Silence

test('without a panel and an operation no server hears anything for 10 minutes', async t => {
  const { ollama, worker } = await setup(t, { page: false })
  const other = await startOllama()
  t.after(() => other.close())
  await worker.servers.save({ id: null, dest: null, input: { kind: 'address', name: '', address: other.url } })
  await wait(6000) // a second takes 10 ms
  assert.deepEqual([ollama.requests.length, other.requests.length, ollama.sockets.size, other.sockets.size], [0, 0, 0, 0])
})
