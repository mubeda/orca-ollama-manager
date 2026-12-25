import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import activate, { deactivate, start } from '../worker/main.mjs'
import { LIMITS, OllamaError } from '../worker/ollama.mjs'
import { LOCAL_ID } from '../worker/servers.mjs'
import { TIMINGS } from '../worker/state.mjs'
import { createTlsAgent } from '../worker/trust.mjs'
import { model, startOllama } from './fake-ollama.mjs'
import { fakeOrca } from './fake-orca.mjs'
import { FAST, LATE, TOKEN, add, another, authority, paths, running, setup, tlsAgent, until } from './plugin.mjs'

// Presence

test('nobody is asked before a panel is open, and then each server once', async t => {
  const { orca, ollama, open, worker } = await setup(t, { page: false })
  const other = await another(t)
  await worker.servers.save({ id: null, dest: null, input: { kind: 'address', name: '', address: other.url } })
  await worker.servers.save({ id: null, dest: null, input: { kind: 'ssh', name: '', host: 'gpu-box', port: '' } })
  await orca.request('state', { worker: null, since: 0 })
  await wait(120)
  assert.equal(ollama.requests.length + other.requests.length, 0)
  const start = Date.now()
  const page = open()
  await until(() => paths(ollama, '/api/ps') >= 14)
  const seconds = (Date.now() - start) / 10 // of the times that the panel has
  assert.equal((await page.list('servers')).find(s => s.kind === 'ssh').state, 'not-connected')
  assert.deepEqual(other.requests.map(r => r.path).sort(), ['/api/ps', '/api/tags', '/api/version'])
  const [version, tags, ps] = ['/api/version', '/api/tags', '/api/ps'].map(path => paths(ollama, path))
  assert.ok(version >= 2 && version <= 1 + seconds / 30, `${version} checks in ${seconds} s`)
  assert.ok(version - tags <= 1)
  assert.ok(ps <= 1 + seconds / 5, `${ps} readings of the memory in ${seconds} s`)
})

test('a panel that closes ends the refresh that is due and the one that is running', async t => {
  const { ollama, page } = await setup(t)
  await until(() => paths(ollama, '/api/ps') >= 2)
  const before = ollama.requests.length
  page.close()
  await wait(200)
  assert.equal(ollama.requests.length, before)

  const slow = await setup(t, { local: { behavior: { '/api/ps': { silent: true } } } })
  await until(() => paths(slow.ollama, '/api/ps') === 1)
  slow.page.close()
  await until(() => slow.ollama.sockets.size === 0)
})

test('a page stays open for 10 minutes without a gap, a timeout or a second check', async t => {
  const { ollama, page, worker } = await setup(t, { page: false }).then(made => ({ ...made, page: made.open() }))
  const other = await another(t)
  await add(page, { address: other.url })
  await until(() => paths(other, '/api/version') === 1)
  const seen = []
  worker.state.onPages(() => seen.push(worker.state.pages()))
  const before = paths(ollama, '/api/ps')
  await wait(6000)
  assert.deepEqual(page.errors, [])
  assert.deepEqual(seen, [])
  assert.equal(paths(other, '/api/version'), 1)
  assert.ok(paths(ollama, '/api/ps') - before > 40)
})

test('a closed panel is noticed when its page is asked, a closed window at once', async t => {
  const { orca, worker, open } = await setup(t, { page: false, timings: { ...FAST, memoryMs: 60_000, checkMs: 60_000 } })
  const { request } = orca
  const said = []
  orca.request = (name, input, ...more) => {
    if (name === 'present') said.push(input.page)
    return request(name, input, ...more)
  }
  const [hidden, gone] = [open(), open('gone')]
  // A page is asked as soon as it counts, for the hosts of Orca. Its next word is the one that waits.
  await until(() => worker.state.pages() === 2 && said.filter(page => page === 'gone').length >= 2)
  gone.closeWindow()
  assert.equal(worker.state.pages(), 1)
  hidden.close()
  assert.equal(await worker.state.stillOpen(), false)
  assert.equal(worker.state.pages(), 0)

  // It is asked from time to time also when nobody needs to know it, long before its time limit.
  await wait(20)
  const start = Date.now()
  open().close()
  await until(() => worker.state.pages() === 0)
  assert.ok(Date.now() - start < 1000, `${Date.now() - start} ms`)
})

test('once the panel is closed, a check that runs asks nothing more', async t => {
  for (const some of [['/api/version'], ['/api/version', '/api/ps']]) {
    const held = Promise.withResolvers()
    const { page, ollama } = await setup(t, { local: { behavior: { [some.at(-1)]: { until: held.promise } } }, timings: LATE })
    await until(() => paths(ollama, some.at(-1)) === 1)
    page.close()
    held.resolve()
    await wait(100)
    assert.deepEqual(ollama.requests.map(({ path }) => path), some)
  }
})

test('Test connection and the details end when it is noticed that the panel closed', async t => {
  const { page, ollama, worker } = await setup(t, { local: { models: [model('one')] }, timings: LATE })
  await page.server(running, LOCAL_ID)
  await until(async () => (await page.list('models')).length === 1)
  const other = await another(t, { behavior: { '/api/version': { silent: true } } })
  ollama.behavior['/api/show'] = { silent: true }
  const asked = [page.ask('server.test', { id: null, dest: null, input: { kind: 'address', name: '', address: other.url } }), page.ask('model.show', { serverId: LOCAL_ID, dest: LOCAL_ID, model: 'one' })]
  await until(() => other.requests.length && paths(ollama, '/api/show'))
  page.close()
  const start = Date.now()
  assert.equal(await worker.state.stillOpen(), false)
  assert.deepEqual((await Promise.all(asked)).map(({ ok }) => ok), [false, false])
  assert.ok(Date.now() - start < 1000)
})

test('a clock that is set back does not keep a closed panel open', async t => {
  const { page, worker } = await setup(t, { timings: { ...LATE, sureMs: 200 } })
  await page.server(running, LOCAL_ID)
  page.close()
  await wait(250)
  const { now } = Date
  t.mock.method(Date, 'now', () => now() - 60_000)
  assert.equal(await worker.state.stillOpen(), false)
})

test('many questions in a short time cost few messages', async t => {
  const { orca, page, worker } = await setup(t, { timings: { ...LATE, sureMs: TIMINGS.sureMs } })
  await page.server(running, LOCAL_ID)
  let messages = 0
  const { request } = orca
  orca.request = (name, ...what) => { if (name === 'present') messages++; return request(name, ...what) }
  const start = Date.now()
  for (let i = 0; i < 120; i++) {
    assert.equal(await worker.state.stillOpen(), true)
    await wait(10)
  }
  assert.ok(messages <= (Date.now() - start) / 500 + 1, `${messages} messages`)
})

test('what waits for its turn when the panel closes is not sent', async t => {
  const { page, ollama } = await setup(t, { local: { models: [model('one')] }, timings: LATE })
  await until(async () => (await page.list('models')).length === 1)
  const held = Promise.withResolvers()
  ollama.behavior['/api/show'] = { until: held.promise }
  const here = { serverId: LOCAL_ID, dest: LOCAL_ID }
  const { length } = ollama.requests
  const asked = [page.ask('model.show', { ...here, model: 'one' })]
  await until(() => ollama.requests.length > length)
  asked.push(page.ask('refresh', here), page.ask('model.show', { ...here, model: 'one' }), page.ask('model.unload', { ...here, model: 'one' }))
  await wait(30)
  page.close()
  held.resolve()
  await Promise.all(asked)
  await wait(50)
  assert.deepEqual(ollama.requests.slice(length).map(({ path }) => path), ['/api/show'])
})

test('a window that opens while an older one is asked gets its lists', async t => {
  const held = Promise.withResolvers()
  const { page, ollama, open, worker } = await setup(t, { local: { models: [model('one')], behavior: { '/api/ps': { until: held.promise } } }, timings: { ...LATE, hereMs: 100 } })
  await until(() => paths(ollama, '/api/ps') === 1)
  page.close()
  held.resolve()
  await wait(30) // the older one is being asked
  const start = Date.now()
  const later = open()
  await until(async () => (await later.list('models')).length === 1)
  assert.ok(Date.now() - start < 600, 'before it would be opened again')
  await until(() => worker.state.pages() === 1)
})

test('a selection that is saved after the panel closed asks nothing, and neither does Test connection', async t => {
  const { page, worker, orca } = await setup(t, { timings: LATE })
  const [other, third] = [await another(t), await another(t)]
  const at = await add(page, { address: other.url })
  await page.server(running, at.id)
  const { length } = other.requests
  const held = Promise.withResolvers()
  const { set } = orca.storage
  const { trial } = worker.servers
  let waits = 0
  orca.storage.set = async (...what) => { waits++; await held.promise; return set(...what) }
  worker.servers.trial = async form => { waits++; await held.promise; return trial(form) }
  const asked = [page.ask('select', { serverId: at.id, dest: at.dest }), page.ask('server.test', { id: null, dest: null, input: { kind: 'address', name: '', address: third.url } })]
  await until(() => waits === 2)
  page.close()
  held.resolve()
  await Promise.all(asked)
  await wait(100)
  assert.deepEqual([other.requests.length, third.requests.length], [length, 0])
})

test('a panel that is opened again at once in its window reads everything anew', async t => {
  const { page, ollama, open, worker } = await setup(t, { local: { models: [model('one')] }, timings: { ...LATE, hereMs: 5000, sureMs: 60_000 } })
  await until(async () => (await page.list('models')).length === 1)
  const held = Promise.withResolvers()
  ollama.behavior['/api/tags'] = { until: held.promise }
  const earlier = worker.state.present()
  page.ask('refresh', { serverId: LOCAL_ID, dest: LOCAL_ID }).catch(() => {})
  await until(() => paths(ollama, '/api/tags') === 2)
  page.close()
  const start = Date.now()
  const later = open(undefined, page.panel)
  await until(() => paths(ollama, '/api/tags') === 3)
  assert.equal(await earlier(), false)
  assert.ok(Date.now() - start < 600, 'before the time limit of the older page')
  assert.equal(worker.state.pages(), 1)
  assert.equal((await later.state()).lists.models.stale, true)
  ollama.models.push(model('two'))
  held.resolve()
  await until(async () => (await later.list('models')).length === 2)
  assert.equal((await later.state()).lists.models.stale, false)
})

test('two pages in one window do not take turns in closing each other', async t => {
  const { ollama, open, worker } = await setup(t, { page: false, timings: LATE })
  open('one', 'window')
  open('two', 'window')
  await until(() => worker.state.pages() === 2)
  await wait(100)
  const { length } = ollama.requests
  await wait(100)
  assert.deepEqual([worker.state.pages(), ollama.requests.length], [2, length])
})

test('a window that was closed does not hold up the refresh of the other one', async t => {
  const { ollama, open, page } = await setup(t, { timings: { ...FAST, presentMs: 60_000, hereMs: 60_000 } })
  open().close()
  const before = paths(ollama, '/api/ps')
  await until(() => paths(ollama, '/api/ps') > before + 3)
  assert.deepEqual(page.errors, [])
})

test('a page that answers late is still there', async t => {
  const { orca, worker } = await setup(t, { page: false, timings: { ...FAST, presentMs: 60_000, hereMs: 60_000, memoryMs: 60_000, checkMs: 60_000 } })
  const present = () => orca.request('present', { page: 'one' }, { timeoutMs: 120_000 })
  const seen = []
  worker.state.onPages(() => seen.push(worker.state.pages()))
  const first = present()
  const asked = [worker.state.stillOpen()]
  assert.deepEqual(await first, { ok: true, again: true })
  await wait(50)
  asked.push(worker.state.stillOpen(), worker.state.stillOpen())
  assert.deepEqual(await present(), { ok: true, again: true }) // it answers the first, and the others are one question
  const next = present()
  assert.deepEqual(await Promise.all(asked), [true, true, true])
  assert.deepEqual(seen, [1])

  await worker.close()
  assert.deepEqual(await next, { ok: true, again: false })
})

test('a page that was paused for long is opened again with its next request', async t => {
  const { orca, ollama, worker, open } = await setup(t, { page: false })
  const other = await another(t)
  await worker.servers.save({ id: null, dest: null, input: { kind: 'address', name: '', address: other.url } })
  const page = open('one', 'window')
  await until(() => paths(ollama, '/api/tags') && paths(other, '/api/tags'))
  page.close()
  await until(() => worker.state.pages() === 0)
  await wait(50) // one that was sent just before still arrives
  const before = ollama.requests.length
  assert.equal(paths(other, '/api/version'), 1)
  await wait(150)
  assert.equal(ollama.requests.length, before)
  for (const each of [ollama, other]) each.behavior['*'] = { delay: 40 }
  open('one', 'window')
  await until(worker.state.pages)
  const { lists } = await orca.request('state', { worker: null, since: 0 })
  assert.equal(lists.models.stale, true)
  assert.ok(lists.models.readAt > 0)
  const { items } = await orca.request('list', { kind: 'servers', serverId: null, dest: null, version: lists.servers.version, from: 0 })
  assert.deepEqual(items.map(s => [s.state, s.stale]), [['running', true], ['running', true]])
  await until(() => paths(other, '/api/version') === 2 && ollama.requests.length > before)
})

test('a page that was paused for long gets what is known marked with its time, also when another window stayed open', async t => {
  const { ollama, worker, open } = await setup(t, { page: false, timings: LATE, local: { models: [model('one')] } })
  const page = open(undefined, undefined, 60_000)
  const last = open('one', 'window')
  await until(async () => { const { models } = (await page.state()).lists; return models.count === 1 && !models.stale })
  await wait(50)
  last.close()
  await until(() => worker.state.pages() === 1) // its last request ran out
  ollama.behavior['*'] = { delay: 100 }
  ollama.models.push(model('two'))
  open('one', 'window')
  await until(() => worker.state.pages() === 2)
  const { models } = (await page.state()).lists
  assert.deepEqual([models.stale, models.count], [true, 1])
  assert.ok(models.readAt > 0)
  await until(async () => { const { models } = (await page.state()).lists; return models.count === 2 && !models.stale })
})

test('a page that comes back while a check goes on gets everything read again', async t => {
  const { ollama, worker, open } = await setup(t, { page: false, timings: LATE, local: { models: [model('one')] } })
  const other = await another(t)
  await worker.servers.save({ id: null, dest: null, input: { kind: 'address', name: '', address: other.url } })
  const page = open(undefined, undefined, 60_000)
  const last = open('one', 'window')
  const settled = async () => { const { models, memory } = (await page.state()).lists; return !models.stale && !memory.stale && models.readAt && (await page.list('servers')).every(({ state, stale }) => state === 'running' && !stale) }
  await until(settled)
  last.close()
  await until(() => worker.state.pages() === 1)
  const held = Promise.withResolvers()
  const before = [ollama, other].map(each => paths(each, '/api/tags'))
  for (const each of [ollama, other]) each.behavior['/api/tags'] = { until: held.promise }
  const refreshed = page.ask('refresh', { serverId: LOCAL_ID, dest: LOCAL_ID }) // answers when it is through
  await until(() => [ollama, other].every((each, i) => paths(each, '/api/tags') > before[i]))
  ollama.loaded.push({ ...model('one'), size_vram: 5, context_length: 4096 })
  open('one', 'window', 60_000)
  await until(() => worker.state.pages() === 2)
  assert.ok(!await settled())
  const next = Promise.withResolvers()
  for (const each of [ollama, other]) each.behavior['/api/tags'] = { until: next.promise }
  held.resolve()
  await wait(50) // the answer from before
  assert.equal((await page.state()).lists.models.stale, true)
  next.resolve()
  await refreshed
  await until(settled)
  assert.equal((await page.state()).lists.memory.count, 1)
})

test('a panel that opens in another window right after the last one closed does not show the old lists as current', async t => {
  const { ollama, open, page } = await setup(t, { timings: LATE, local: { models: [model('one')] } })
  await until(async () => { const { models } = (await page.state()).lists; return models.count === 1 && !models.stale })
  page.close()
  ollama.models.push(model('two'))
  ollama.behavior['*'] = { delay: 100 }
  const next = open()
  const { models } = (await next.state()).lists
  assert.deepEqual([models.stale, models.count], [true, 1])
  await until(async () => { const { models } = (await next.state()).lists; return models.count === 2 && !models.stale })
})

test('opening the panel in another window checks every server, too', async t => {
  const { ollama, open, page } = await setup(t, { timings: { ...FAST, checkMs: 60_000 } })
  const other = await another(t)
  const { id } = await add(page, { address: other.url })
  for (const each of [id, LOCAL_ID]) await page.server(running, each) // a check that still runs is not begun again
  open()
  await until(() => paths(other, '/api/version') > 1 && paths(ollama, '/api/version') > 1)
  await wait(50)
  assert.deepEqual([paths(other, '/api/version'), paths(ollama, '/api/version')], [2, 2])
})

test('a reload and a second window do not stop the refresh, the last one closing does', async t => {
  const { ollama, open, page, worker } = await setup(t)
  const other = await another(t)
  const { id } = await add(page, { address: other.url })
  await page.server(running, id)
  const second = open()
  await wait(20)
  page.close()
  const before = paths(ollama, '/api/ps')
  await until(() => paths(ollama, '/api/ps') > before + 2 && paths(other, '/api/version') > 1)
  assert.equal(paths(other, '/api/version'), 2)
  assert.equal(worker.state.pages(), 1)
  second.close()
  await wait(20)
  const last = ollama.requests.length
  await wait(200)
  assert.equal(ollama.requests.length, last)
})

test('a refresh that is due during another request comes right after it', async t => {
  const { ollama, page } = await setup(t, { timings: { ...FAST, checkMs: 60_000, memoryMs: 1000 }, local: { models: [model('gemma3')], behavior: { '/api/show': { delay: 1500 } } } })
  await page.server(running, LOCAL_ID)
  await until(() => paths(ollama, '/api/ps') >= 2)
  const before = paths(ollama, '/api/ps')
  const shown = await page.ask('model.show', { serverId: LOCAL_ID, dest: LOCAL_ID, model: 'gemma3' })
  assert.equal(shown.details.format, 'gguf')
  await wait(250) // the next one is due 500 ms after the answer
  assert.equal(paths(ollama, '/api/ps'), before + 1)
})

test('the end of the worker leaves no timer, no request and no connection', async () => {
  const program = `
    import { start } from './worker/main.mjs'
    import { model, says, startOllama } from './tests/fake-ollama.mjs'
    import { fakeOrca } from './tests/fake-orca.mjs'
    import { NO_SSH } from './tests/fake-ssh.mjs'
    const chatty = await startOllama({ models: [model('one')], behavior: { chat: [says('Some'), 60_000] } })
    const ollama = await startOllama({ behavior: { '/api/tags': { silent: true }, pull: [{ status: 'pulling' }, 60_000] } })
    const orca = fakeOrca()
    const worker = await start(orca, { localUrl: ollama.url, ssh: { home: NO_SSH.home }, runOrca: async () => { throw new Error('no Orca here') } })
    const { worker: name } = await orca.request('state', { worker: null, since: 0 })
    const present = async () => { while ((await orca.request('present', { page: 'one' })).again); }
    const here = present()
    const pause = () => new Promise(resolve => setTimeout(resolve, 5))
    while (!ollama.requests.some(({ path }) => path === '/api/tags')) await pause()
    const { id: serverId, dest } = await orca.request('server.save', { id: null, dest: null, input: { kind: 'address', name: 'Chatty', address: chatty.url } })
    await orca.request('select', { serverId, dest })
    while (worker.state.about(serverId).state !== 'running') await pause()
    const { to, chat } = await orca.request('chat.read', { serverId, dest, version: null })
    await orca.request('chat.model', { serverId, dest, to, model: 'one' })
    await orca.request('chat.send', { serverId, dest, to, chat, mark: null, id: '1', model: 'one', remote: false, text: 'Hi' })
    let talk
    do {
      await pause()
      talk = await orca.request('chat.read', { serverId, dest, version: null })
    } while (talk.turns[0].answer.text !== 'Some')
    const asked = [here, orca.request('state', { worker: name, since: 1e9 }), orca.request('chat.read', { ...talk, serverId, dest, turns: 1, answer: '1', length: 4 })]
    await orca.request('model.pull', { serverId: 'local', dest: 'local', model: 'one' })
    while (!ollama.requests.some(({ path }) => path === '/api/pull')) await pause()
    const start_ = Date.now()
    await worker.close()
    await Promise.all(asked)
    while (ollama.sockets.size + chatty.sockets.size) await new Promise(resolve => setTimeout(resolve, 5))
    await new Promise(resolve => setTimeout(resolve, 20))
    await ollama.close()
    await chatty.close()
    console.log('closed in', Date.now() - start_, process.getActiveResourcesInfo().filter(name => name === 'Timeout' || name === 'TCPSocketWrap').join())
  `
  const child = spawn(process.execPath, ['--input-type=module', '-e', program], { cwd: new URL('..', import.meta.url), stdio: ['ignore', 'pipe', 'inherit'] })
  let output = ''
  child.stdout.on('data', data => { output += data })
  const late = setTimeout(() => child.kill('SIGKILL'), 5000)
  const code = await new Promise(resolve => child.on('exit', resolve))
  clearTimeout(late)
  assert.equal(code, 0)
  assert.match(output, /^closed in \d{1,3} \n$/)
})

test('the end of the worker also ends Test connection and a connection that is just opening', async t => {
  const silent = await another(t, { behavior: { '*': { silent: true } } })
  const asked = await setup(t)
  const tested = asked.page.ask('server.test', { id: null, dest: null, input: { kind: 'address', name: '', address: silent.url } })
  await until(() => silent.requests.length === 1)
  await asked.worker.close()
  assert.equal((await tested).error.kind, 'cancelled')
  await until(() => silent.sockets.size === 0)

  for (const late of [true, false]) {
    let go
    let opened = 0
    const { page, worker } = await setup(t, {
      connect: () => { opened++; return new Promise(resolve => { go = () => resolve({ client: { show: () => assert.fail('asked') }, close() { opened-- } }) }) }
    })
    const shown = page.ask('model.show', { serverId: LOCAL_ID, dest: LOCAL_ID, model: 'gemma3' })
    await until(() => opened === 1)
    const start = Date.now()
    const closed = worker.close()
    if (late) go()
    assert.equal((await shown).error.kind, 'cancelled')
    await closed
    assert.ok(Date.now() - start < 1500)
    if (!late) go()
    await wait(5)
    assert.equal(opened, 0)
    await worker.state.enter('late', new AbortController().signal)
    assert.equal(worker.state.pages(), 0)
  }
})

test('deactivate follows activate, also one that failed', async () => {
  const orca = fakeOrca()
  await activate(orca)
  assert.ok((await orca.request('state', { worker: null, since: 0 })).ok)
  await deactivate()
  await assert.rejects(activate({ ...fakeOrca(), panels: { handle() { throw new Error('unavailable') } } }), /unavailable/)
  await deactivate()
})

test('a request that is already over opens no page', async t => {
  const { worker, ollama } = await setup(t, { page: false })
  worker.state.onPages(() => assert.fail('a page'))
  await worker.state.enter('one', AbortSignal.abort())
  await wait(20)
  assert.equal(ollama.requests.length, 0)
})

// State

test('state is answered at once to a stranger, else when something changed', async t => {
  const { orca, page, worker } = await setup(t, { timings: { ...FAST, gapMs: 60, memoryMs: 5000, checkMs: 5000 } })
  await page.server(running, LOCAL_ID)
  await wait(50)
  const { worker: id, revision } = await page.state()
  let start = Date.now()
  assert.equal((await page.ask('state', { worker: 'another', since: 1e9 })).worker, id)
  assert.ok(Date.now() - start < 50)

  start = Date.now()
  assert.equal((await page.ask('state', { worker: id, since: revision })).revision, revision)
  assert.ok(Date.now() - start >= 240, 'answered before 25 s without a change')

  start = Date.now() // right after the last answer
  worker.state.changed()
  await wait(10) // the way of the request, which does not come on top
  const pending = page.ask('state', { worker: id, since: revision })
  worker.state.changed()
  assert.equal((await pending).revision, revision + 2)
  assert.ok(Date.now() - start >= 55 && Date.now() - start < 200)
  assert.ok(orca.sizes.filter(({ name }) => name === 'state').every(({ size }) => size < 8000))
})

test('the way of a request does not come on top of the pause between two states', async t => {
  const { page, worker } = await setup(t, { timings: { ...LATE, gapMs: 300 } })
  await page.server(running, LOCAL_ID)
  await wait(50)
  const { worker: id, revision } = await page.state()
  const start = performance.now()
  worker.state.changed()
  await wait(150)
  await page.ask('state', { worker: id, since: revision })
  const took = performance.now() - start
  assert.ok(took > 290 && took < 420, `${took} ms`)
})

test('a server that goes away is noticed with the next reading of its memory', async t => {
  const { page, ollama } = await setup(t, { timings: { ...FAST, checkMs: 60_000 } })
  await page.server(running, LOCAL_ID)
  await ollama.close()
  await page.server(s => s.state === 'not-running', LOCAL_ID)
})

test('a server that never answers does not hold up another one', async t => {
  assert.ok(LIMITS.checkMs < 10_000)
  const { page } = await setup(t, { limits: { ...LIMITS, checkMs: 100 } })
  const silent = await another(t, { behavior: { '*': { silent: true } } })
  const { id } = await add(page, { address: silent.url })
  await page.server(running, LOCAL_ID)
  const server = await page.server(s => s.state === 'not-answering', id)
  assert.match(server.reason, /in time/)
  assert.equal(server.next, 'retry')
})

test('a server at which nothing answers is saved and listed', async t => {
  const { page, ollama } = await setup(t)
  await add(page, { address: '127.0.0.1:1' })
  assert.equal((await page.server(s => s.state === 'not-answering')).name, '127.0.0.1')
  await ollama.close()
  assert.equal((await page.server(s => s.state === 'not-running', LOCAL_ID)).next, 'start')
})

test('every reason leads to its state and its next step', async t => {
  const { page } = await setup(t, { local: { version: '0.4.7' } })
  const local = await page.server(s => s.state === 'too-old', LOCAL_ID)
  assert.deepEqual([local.next, /0\.5\.0/.test(local.reason)], ['update', true])
  for (const [rule, state, next, reason] of [
    [{ text: '<h1>' }, 'not-ollama', 'address', /./], [{ redirect: 'http://other.test/' }, 'not-answering', 'address', /other\.test/],
    [{ status: 401 }, 'sign-in', 'address', /https/], [{ status: 502 }, 'not-answering', 'retry', /502/]
  ]) {
    const other = await another(t, { behavior: { '*': rule } })
    const { id } = await add(page, { name: other.url, address: other.url })
    const server = await page.server(s => s.state !== 'not-checked', id)
    assert.deepEqual([server.state, server.next], [state, next])
    assert.match(server.reason, reason)
  }
})

test('a token: missing, wrong and right', async t => {
  const { page, orca } = await setup(t)
  const other = await another(t, { tls: authority.issue({ ip: ['127.0.0.1'] }), token: TOKEN })
  const at = await add(page, { address: other.url })
  assert.equal((await page.server(s => s.state === 'sign-in', at.id)).next, 'token')
  const input = { kind: 'address', name: 'Proxy', address: other.url }
  await page.ask('server.save', { ...at, input, token: 'wrong' })
  await page.server(s => s.state === 'sign-in' && s.hasToken, at.id)
  await page.ask('server.save', { ...at, input, token: TOKEN })
  await page.server(running, at.id)
  orca.data.secrets.clear()
  await page.ask('select', { serverId: at.id, dest: at.dest })
  await page.ask('server.save', { ...at, input: { ...input, name: 'Again' } })
  await page.server(s => running(s) && s.name === 'Again', at.id)
})

test('an answer of an earlier destination is dropped, also after a change back', async t => {
  const { page, worker } = await setup(t, { local: { models: [model('mine')] } })
  const first = await another(t, { version: '1.1.1', models: [model('first')] })
  const second = await another(t, { version: '2.2.2', models: [model('second')] })
  const at = await add(page, { address: first.url })
  await page.server(running, at.id)
  await page.ask('select', { serverId: at.id, dest: at.dest })
  await until(async () => (await page.list('models'))[0]?.name === 'first')
  first.behavior['*'] = { delay: 200 }
  first.models.push(model('late'))
  const count = first.requests.length
  await until(() => first.requests.length > count)
  const early = worker.state.beginRead(at.id)

  const change = async (from, address) => {
    const answer = await page.ask('server.save', { ...from, input: { kind: 'address', name: 'Box', address } })
    assert.ok(answer.ok)
    return { id: answer.id, dest: answer.dest }
  }
  const away = await change(at, second.url)
  assert.equal((await page.state()).lists.models.count, 0)
  const back = await change(away, first.url)
  assert.notEqual(back.dest, at.dest)
  assert.equal(worker.state.publish(early, 'models', [model('late')]), false)
  first.behavior['*'] = { silent: true }
  await wait(300)
  const { lists } = await page.state()
  assert.deepEqual([lists.models.count, lists.models.readAt, lists.models.dest], [0, null, back.dest])
  assert.equal((await page.server(() => true, at.id)).state, 'not-checked')
})

test('a destination that changes while its connection opens is asked nothing', async t => {
  const asked = []
  let go
  const opened = new Promise(resolve => { go = resolve })
  const { page } = await setup(t, {
    async connect({ url, kind }) {
      if (kind === 'address') await opened
      const note = async () => { asked.push(url); return [] }
      return { client: { version: note, tags: note, ps: note, show: note }, close() {} }
    }
  })
  const at = await add(page, { address: 'http://first.test' })
  const pending = page.ask('model.show', { serverId: at.id, dest: at.dest, model: 'gemma3' })
  await page.ask('server.save', { ...at, input: { kind: 'address', name: '', address: 'http://second.test' } })
  go()
  assert.equal((await pending).error.field, 'dest')
  await until(() => asked.includes('http://second.test'))
  assert.ok(!asked.includes('http://first.test'))
})

test('a request for an earlier destination is refused and sends nothing', async t => {
  const { page } = await setup(t)
  const first = await another(t, { models: [model('gemma3')] })
  const second = await another(t, { models: [model('gemma3')] })
  const at = await add(page, { address: first.url })
  await page.server(running, at.id)
  first.behavior['/api/show'] = { silent: true }
  const early = [1, 2].map(() => page.ask('model.show', { serverId: at.id, dest: at.dest, model: 'gemma3' }))
  await until(() => paths(first, '/api/show') === 1)
  const input = { kind: 'address', name: '', address: second.url }
  const { dest } = await page.ask('server.save', { ...at, input })
  for (const answer of await Promise.all(early)) assert.equal(answer.error.field, 'dest')
  assert.equal(paths(first, '/api/show'), 1)

  await page.server(running, at.id)
  const count = first.requests.length + second.requests.length
  const named = { serverId: at.id, dest: at.dest }
  for (const [name, more] of Object.entries({
    list: { ...named, kind: 'models', version: 'x', from: 0 }, select: named, refresh: named, 'server.remove': named,
    'server.test': { ...at, input }, 'server.save': { ...at, input }, 'model.show': { ...named, model: 'gemma3' }
  })) {
    const answer = await page.ask(name, more)
    assert.equal(answer.error?.field, 'dest', name)
  }
  assert.equal(first.requests.length + second.requests.length, count)
  assert.equal((await page.server(() => true, at.id)).dest, dest)
})

test('a request that waits is not sent once its server is removed', async t => {
  const { page, orca } = await setup(t)
  const other = await another(t, { tls: authority.issue({ ip: ['127.0.0.1'] }), models: [model('gemma3')] })
  const at = await add(page, { address: other.url }, { token: TOKEN })
  await page.server(running, at.id)
  other.behavior['/api/show'] = { delay: 100 }
  const named = { serverId: at.id, dest: at.dest }
  const shown = [1, 2].map(() => page.ask('model.show', { ...named, model: 'gemma3' }))
  await until(() => paths(other, '/api/show') === 1)
  const { delete: forget } = orca.secrets
  orca.secrets.delete = async key => { await wait(300); return forget(key) }
  const removed = page.ask('server.remove', named)
  for (const answer of await Promise.all(shown)) assert.equal(answer.error.field, 'dest')
  await removed
  assert.equal(paths(other, '/api/show'), 1)
})

test('Test connection and Refresh give no answer of an earlier destination', async t => {
  const { page } = await setup(t, { timings: { ...FAST, checkMs: 60_000 } })
  const other = await another(t)
  let at = await add(page, { address: other.url })
  await page.server(running, at.id)
  const input = { kind: 'address', name: '', address: other.url }
  for (const ask of [
    () => page.ask('server.test', { ...at, input }), () => page.ask('server.test', { ...at, input: { ...input, address: `${other.url}/` }, token: null }),
    () => page.ask('refresh', { serverId: at.id, dest: at.dest })
  ]) {
    other.behavior['/api/version'] = { delay: 100 }
    const count = paths(other, '/api/version')
    const pending = ask()
    await until(() => paths(other, '/api/version') > count)
    const away = await page.ask('server.save', { ...at, input: { ...input, address: 'http://away.test' } })
    at = await page.ask('server.save', { id: away.id, dest: away.dest, input }).then(({ id, dest }) => ({ id, dest }))
    assert.equal((await pending).error?.field, 'dest', String(ask))
    delete other.behavior['/api/version']
    await page.server(running, at.id)
  }
})

test('Test connection sends nothing when its server changed while the key store was asked', async t => {
  const { page, orca } = await setup(t)
  const target = await another(t, { tls: authority.issue({ ip: ['127.0.0.1'] }), token: TOKEN })
  const at = await add(page, { address: '127.0.0.1:1' })
  const { call } = orca.host
  let go
  orca.host.call = (method, params) => method === 'secrets.protection' ? new Promise(resolve => { go = () => resolve(call(method)) }) : call(method, params)
  const tested = page.ask('server.test', { ...at, input: { kind: 'address', name: '', address: target.url }, token: TOKEN })
  await until(() => go)
  assert.ok((await page.ask('server.remove', { serverId: at.id, dest: at.dest })).ok)
  go()
  assert.equal((await tested).error.field, 'dest')
  assert.equal(target.requests.length, 0)
})

test('removing a token that is not there changes nothing', async t => {
  const { page } = await setup(t, { timings: { ...FAST, checkMs: 60_000 } })
  const other = await another(t)
  const at = await add(page, { address: other.url })
  await until(() => paths(other, '/api/tags') === 1)
  const form = { ...at, input: { kind: 'address', name: 'Other', address: other.url }, token: null }
  assert.ok((await page.ask('server.test', form)).ok)
  assert.ok((await page.ask('server.save', form)).ok)
  await wait(50)
  assert.deepEqual([other.stats.connections, paths(other, '/api/version')], [1, 2])
})

test('a server that falls silent is Not answering after one time limit', async t => {
  const { page, ollama, open, worker } = await setup(t, { limits: { ...LIMITS, checkMs: 300 }, timings: { ...FAST, checkMs: 60_000 } })
  await page.server(s => running(s) && s.loaded !== null, LOCAL_ID)
  const versions = paths(ollama, '/api/version')
  ollama.behavior['*'] = { silent: true }
  const start = Date.now()
  await page.server(({ state }) => state === 'not-answering', LOCAL_ID)
  assert.ok(Date.now() - start < 500, `${Date.now() - start} ms`)
  assert.equal(paths(ollama, '/api/version'), versions)
  delete ollama.behavior['*']
  await page.server(running, LOCAL_ID)

  page.close()
  await until(() => worker.state.pages() === 0)
  ollama.behavior['*'] = { silent: true }
  const again = Date.now()
  await open().server(({ state }) => state === 'not-answering', LOCAL_ID)
  assert.ok(Date.now() - again < 500, `${Date.now() - again} ms`)
})

test('while the models in memory cannot be read, only they are asked for again', async t => {
  const { page, ollama } = await setup(t, { timings: { ...FAST, checkMs: 60_000 } })
  await until(() => paths(ollama, '/api/tags') === 1)
  ollama.behavior['/api/ps'] = { status: 500, body: { error: 'no memory' } }
  const before = paths(ollama, '/api/ps')
  await until(() => paths(ollama, '/api/ps') === before + 3)
  assert.deepEqual([paths(ollama, '/api/version'), paths(ollama, '/api/tags')], [1, 1])
  assert.ok(running(await page.server(() => true, LOCAL_ID)))
})

test('a server is visited once, also when it is selected or left meanwhile', async t => {
  const { ollama, worker, open } = await setup(t, { page: false, timings: { ...FAST, memoryMs: 60_000, checkMs: 60_000 } })
  const other = await another(t)
  const at = await worker.servers.save({ id: null, dest: null, input: { kind: 'address', name: '', address: other.url } })
  for (const count of [1, 2]) {
    for (const each of [ollama, other]) each.behavior['/api/version'] = { delay: 60 }
    const page = open()
    await until(() => paths(other, '/api/version') === count && paths(ollama, '/api/version') === count)
    assert.ok((await page.ask('select', { serverId: at.id, dest: at.dest })).ok)
    await until(() => paths(other, '/api/tags') === count && paths(ollama, '/api/tags') === count)
    await wait(80)
    for (const each of [ollama, other]) assert.deepEqual(['version', 'ps', 'tags'].map(name => paths(each, `/api/${name}`)), [count, count, count])
    assert.ok((await page.list('servers')).every(server => running(server) && !server.stale))
    await page.ask('select', { serverId: LOCAL_ID, dest: LOCAL_ID })
    page.close()
    await until(() => worker.state.pages() === 0)
    // Nothing of the short visit after the way back may count for the next round.
    for (const each of [ollama, other]) each.requests.splice(0, Infinity, ...Array.from({ length: count }, () => ['version', 'ps', 'tags'].map(name => ({ path: `/api/${name}` }))).flat())
  }
})

test('a token that is replaced, or a server that is removed, during a read leaves nothing behind', async t => {
  const { page, orca, worker } = await setup(t, { timings: { ...FAST, checkMs: 60_000 } })
  const other = await another(t, { tls: authority.issue({ ip: ['127.0.0.1'] }) })
  const at = await add(page, { address: other.url }, { token: TOKEN })
  await page.ask('select', { serverId: at.id, dest: at.dest })
  await page.server(s => running(s) && s.loaded !== null, at.id)
  const { delete: forget } = orca.secrets
  orca.secrets.delete = async key => { await wait(40); return forget(key) }
  const reading = async () => {
    other.behavior['/api/ps'] = { delay: 100 }
    const count = paths(other, '/api/ps')
    await until(() => paths(other, '/api/ps') > count)
    delete other.behavior['/api/ps']
  }
  await reading()
  const before = paths(other, '/api/version')
  assert.ok((await page.ask('server.save', { ...at, input: { kind: 'address', name: '', address: other.url }, token: 'Another-Token-456' })).ok)
  await page.server(s => running(s) && s.loaded !== null, at.id)
  assert.equal(paths(other, '/api/version'), before + 1)
  await reading()
  assert.ok((await page.ask('server.remove', { serverId: at.id, dest: at.dest })).ok)
  await wait(50)
  assert.equal(worker.state.beginRead(at.id).entry, undefined)
  assert.equal((await page.list('servers')).length, 1)
})

test('of a selection and a removal at the same time, only a server that is newly selected is visited', async t => {
  const { page, orca, ollama } = await setup(t, { timings: { ...FAST, memoryMs: 60_000, checkMs: 60_000 } })
  const others = [await another(t), await another(t)]
  const [b, c] = [await add(page, { name: 'B', address: others[0].url }), await add(page, { name: 'C', address: others[1].url })]
  for (const each of [ollama, ...others]) await until(() => paths(each, '/api/tags') === 1)
  const { set } = orca.storage
  orca.storage.set = async (...args) => { await wait(20); return set(...args) }
  const named = ({ id, dest }) => ({ serverId: id, dest })
  await Promise.all([page.ask('select', named(b)), page.ask('server.remove', named(c))])
  await wait(50)
  assert.deepEqual([paths(others[0], '/api/version'), paths(ollama, '/api/version')], [2, 1])
  await page.ask('select', { serverId: LOCAL_ID, dest: LOCAL_ID })
  await until(() => paths(ollama, '/api/version') === 2)
  await Promise.all([page.ask('select', named(b)), page.ask('server.remove', named(b))])
  await until(() => paths(ollama, '/api/version') === 3)
})

test('Test connection of a saved server that was not changed uses its connection', async t => {
  const { page } = await setup(t)
  const other = await another(t)
  const at = await add(page, { address: other.url })
  await page.server(running, at.id)
  const { connections } = other.stats
  assert.ok((await page.ask('server.test', { ...at, input: { kind: 'address', name: 'New name', address: other.url } })).ok)
  assert.equal(other.stats.connections, connections)
})

test('a new name checks nothing', async t => {
  const { page } = await setup(t, { timings: { ...FAST, checkMs: 60_000 } })
  const other = await another(t)
  const at = await add(page, { address: other.url })
  await until(() => paths(other, '/api/ps') === 1)
  await page.ask('server.save', { ...at, input: { kind: 'address', name: 'Other', address: other.url } })
  await wait(50)
  assert.equal(paths(other, '/api/version'), 1)
})

test('a long address and name come back as they were saved', async t => {
  const { page } = await setup(t)
  const address = `http://127.0.0.1:1/${'a'.repeat(2100)}`
  const { id } = await add(page, { name: 'n'.repeat(2100), address })
  const server = await page.server(() => true, id)
  assert.deepEqual([server.address, server.name.length], [address, 2100])
})

test('a server that was left before its first check ended is still checked', async t => {
  const { ollama, worker, open } = await setup(t, { page: false })
  const other = await another(t)
  const at = await worker.servers.save({ id: null, dest: null, input: { kind: 'address', name: '', address: other.url } })
  ollama.behavior['/api/version'] = { delay: 50 }
  const opened = open()
  await until(() => paths(ollama, '/api/version') === 1)
  assert.ok((await opened.ask('select', { serverId: at.id, dest: at.dest })).ok)
  assert.equal((await opened.server(({ installed }) => installed !== null, LOCAL_ID)).installed, 0)
  assert.equal(paths(ollama, '/api/version'), 1)
})

test('Test connection gives the version or the reason and saves nothing', async t => {
  const { page, orca } = await setup(t)
  const other = await another(t, { version: '1.2.3', tls: authority.issue({ ip: ['127.0.0.1'] }), token: TOKEN })
  const third = await another(t, { tls: authority.issue({ ip: ['127.0.0.1'] }) })
  const input = { kind: 'address', name: '', address: other.url }
  const tested = more => page.ask('server.test', { id: null, dest: null, input, ...more })
  assert.equal((await tested({ token: TOKEN })).version, '1.2.3')
  assert.equal((await tested()).error.kind, 'signin')
  assert.equal((await tested({ input: { ...input, address: '127.0.0.1:1' } })).error.kind, 'unreachable')
  assert.equal((await tested({ input: { ...input, address: 'x y' } })).error.field, 'address')
  assert.equal(orca.data.storage.size, 0)
  await until(() => other.sockets.size === 0)

  const at = await add(page, input, { token: TOKEN })
  await page.server(running, at.id)
  assert.equal((await tested(at)).version, '1.2.3')
  assert.equal((await tested({ ...at, token: null })).error.kind, 'signin')
  const elsewhere = { ...at, input: { ...input, address: third.url } }
  for (const name of ['server.test', 'server.save']) {
    const answer = await page.ask(name, elsewhere)
    assert.equal(answer.error.field, 'token', name)
    assert.match(answer.error.message, /again/)
  }
  assert.equal(third.requests.length, 0)
})

test('without a key store no token is sent', async t => {
  const { page } = await setup(t, { orca: fakeOrca({ protection: 'unavailable' }) })
  const other = await another(t, { tls: authority.issue({ ip: ['127.0.0.1'] }) })
  const input = { kind: 'address', name: '', address: other.url }
  for (const name of ['server.test', 'server.save']) {
    const answer = await page.ask(name, { id: null, dest: null, input, token: TOKEN })
    assert.equal(answer.error.field, 'token', name)
    assert.match(answer.error.message, /safely/)
  }
  assert.equal(other.requests.length, 0)
  assert.equal(other.stats.connections, 0)
  await add(page, input)
  await page.server(running)
})

test('the selection is there after a restart, and removing it selects This computer', async t => {
  const first = await setup(t)
  const other = await another(t)
  const at = await add(first.page, { address: other.url })
  assert.ok((await first.page.ask('select', { serverId: at.id, dest: at.dest })).ok)
  assert.equal((await first.page.state()).selected, at.id)
  first.page.close()
  await first.worker.close()
  const second = await setup(t, { orca: fakeOrca({ data: first.orca.data }) })
  assert.equal((await second.page.state()).selected, at.id)
  assert.equal((await second.page.state()).lists.models.serverId, at.id)
  assert.ok((await second.page.ask('server.remove', { serverId: at.id, dest: at.dest })).ok)
  assert.equal((await second.page.state()).selected, LOCAL_ID)
  await wait(20)
  assert.equal(other.sockets.size, 0)
  await until(() => paths(second.ollama, '/api/ps') > 2)
})

test('removing a server that is not selected leaves the selected one alone', async t => {
  const { page, ollama } = await setup(t, { timings: { ...FAST, memoryMs: 60_000, checkMs: 60_000 } })
  const at = await add(page, { address: '127.0.0.1:1' })
  await page.server(running, LOCAL_ID)
  await until(() => paths(ollama, '/api/tags') === 1)
  const before = ollama.requests.length
  await page.ask('server.remove', { serverId: at.id, dest: at.dest })
  await wait(50)
  assert.equal(ollama.requests.length, before)
})

test('an unreadable list of servers is reported', async t => {
  const orca = fakeOrca()
  orca.data.storage.set('servers', 'text')
  const { page } = await setup(t, { orca })
  assert.match((await page.state()).problem, /could not be read/)
})

test('the manifest asks for nothing of a project', () => {
  const manifest = JSON.parse(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8'))
  assert.deepEqual(manifest.capabilities.map(({ kind }) => kind), ['notifications:show', 'storage:own', 'secrets:own', 'settings:own'])
  assert.equal(manifest.contributes.events, undefined)
})

// Lists

test('Refresh reads everything again and checks the other servers', async t => {
  const { page, ollama } = await setup(t, { timings: { ...FAST, memoryMs: 60_000, checkMs: 60_000 } })
  const other = await another(t)
  const { id } = await add(page, { address: other.url })
  for (const each of [id, LOCAL_ID]) await page.server(({ installed }) => installed !== null, each) // the first checks are over
  await wait(20)
  ollama.models.push(model('new'))
  assert.ok((await page.ask('refresh', { serverId: LOCAL_ID, dest: LOCAL_ID })).ok)
  assert.deepEqual((await page.list('models')).map(m => m.name), ['new'])
  assert.deepEqual(['/api/version', '/api/tags', '/api/ps'].map(path => paths(ollama, path)), [2, 2, 2])
  await until(() => paths(other, '/api/version') === 2)
  const { version } = (await page.state()).lists.models
  await page.ask('refresh', { serverId: LOCAL_ID, dest: LOCAL_ID })
  assert.equal((await page.state()).lists.models.version, version, 'the same models are the same version')
})

test('Test connection ends when its server is removed, and with the worker', async t => {
  let checked
  const held = () => createTlsAgent({ platform: 'darwin', verify: () => new Promise(resolve => { checked = () => resolve(null) }) })
  const { page, orca, worker } = await setup(t, { tlsAgent: held })
  const target = await another(t, { tls: authority.issue({ ip: ['127.0.0.1'] }), token: TOKEN })
  const at = await add(page, { address: '127.0.0.1:1' })
  const form = { input: { kind: 'address', name: '', address: target.url }, token: TOKEN }
  const tested = page.ask('server.test', { ...at, ...form })
  await until(() => checked)
  assert.ok((await page.ask('server.remove', { serverId: at.id, dest: at.dest })).ok)
  assert.equal((await tested).error.field, 'dest')
  checked()
  await wait(50)
  assert.equal(target.requests.length, 0)

  let asked = 0
  orca.host.call = method => { if (method === 'secrets.protection') asked++; return new Promise(() => {}) }
  const waiting = page.ask('server.test', { id: null, dest: null, ...form })
  await until(() => asked)
  await worker.close()
  assert.equal((await waiting).error.kind, 'cancelled')
})

test('a server whose lists ask for a sign-in never turns Running in between', async t => {
  const { page, worker } = await setup(t, { timings: { ...FAST, checkMs: 60 } })
  const other = await another(t, { behavior: { '/api/ps': { status: 401 }, '/api/tags': { status: 401 } } })
  const states = new Set()
  worker.state.onChange(() => states.add(worker.state.list('servers', null, null, '', 0).items[1]?.state))
  const at = await add(page, { address: other.url })
  await page.ask('select', { serverId: at.id, dest: at.dest })
  await until(() => paths(other, '/api/version') >= 4)
  assert.deepEqual([...states].filter(Boolean), ['not-checked', 'sign-in'])
  assert.equal(paths(other, '/api/tags'), 0)
  delete other.behavior['/api/ps']
  delete other.behavior['/api/tags']
  await page.server(s => running(s) && s.installed === 0 && !s.stale, at.id)
})

test('when a token is replaced during a connection, the old visit ends and what a person asked for goes on', async t => {
  const sent = []
  const waiting = []
  const client = name => Object.fromEntries(['version', 'ps', 'tags', 'show'].map(call => [call, async () => { sent.push(`${name} ${call}`); return call === 'version' ? '0.40.25' : [] }]))
  const { page } = await setup(t, {
    timings: { ...FAST, memoryMs: 60_000, checkMs: 60_000 },
    connect: async ({ id }) => {
      if (id === LOCAL_ID) return { client: client('local'), close() {} }
      const made = { client: client(waiting.length ? 'new' : 'old'), close() {} }
      return waiting.length ? made : new Promise(resolve => waiting.push(() => resolve(made)))
    }
  })
  const at = await add(page, { address: 'https://a.example' }, { token: TOKEN })
  await until(() => waiting.length)
  const shown = page.ask('model.show', { serverId: at.id, dest: at.dest, model: 'one' })
  assert.ok((await page.ask('server.save', { ...at, input: { kind: 'address', name: '', address: 'https://a.example' }, token: 'Another-Token-456' })).ok)
  assert.ok((await shown).ok)
  await until(() => sent.includes('new tags'))
  waiting[0]()
  await wait(20)
  assert.deepEqual(sent.filter(call => !call.startsWith('local')).sort(), ['new ps', 'new show', 'new tags', 'new version'])
})

test('memory that became due during a check is read once, and right after it', async t => {
  const { page, ollama } = await setup(t, { timings: { ...FAST, memoryMs: 100, checkMs: 60_000 }, local: { behavior: { '/api/tags': { delay: 180 } } } })
  await until(async () => (await page.state()).lists.models.readAt)
  await wait(40)
  assert.deepEqual(ollama.requests.map(({ path }) => path), ['/api/version', '/api/ps', '/api/tags', '/api/ps'])

  delete ollama.behavior['/api/tags']
  ollama.behavior['/api/version'] = { delay: 150 }
  const from = ollama.requests.length
  await page.ask('refresh', { serverId: LOCAL_ID, dest: LOCAL_ID })
  await wait(40)
  assert.deepEqual(ollama.requests.slice(from).map(({ path }) => path).filter((path, i, all) => i > all.indexOf('/api/version')), ['/api/tags', '/api/ps'])
})

test('Test connection sends nothing once the worker has ended, also when the key store does not answer', async t => {
  const { orca, page, worker } = await setup(t)
  const other = await another(t, { tls: authority.issue({ ip: ['127.0.0.1'] }) })
  const at = await add(page, { address: '127.0.0.1:1' })
  await worker.close()
  const input = { kind: 'address', name: '', address: other.url }
  for (const form of [{ id: null, dest: null, input, token: TOKEN }, { ...at, input, token: TOKEN }]) {
    assert.equal((await page.ask('server.test', form)).error.kind, 'cancelled')
  }
  orca.host.call = () => new Promise(() => {})
  assert.equal((await page.ask('server.test', { id: null, dest: null, input, token: TOKEN })).error.kind, 'cancelled')
  assert.equal(other.requests.length, 0)
})

test('a change that is still running when the worker ends does not write over the next one\'s list', async t => {
  const { orca, page, worker } = await setup(t)
  const { call } = orca.host
  let answer
  orca.host.call = (method, params) => method === 'secrets.protection' ? new Promise(resolve => { answer = () => resolve(call(method)) }) : call(method, params)
  const late = page.ask('server.save', { id: null, dest: null, input: { kind: 'address', name: 'Late', address: 'https://a.example' }, token: TOKEN }).catch(error => error)
  await until(() => answer)
  await worker.close()
  orca.host.call = call

  const next = await setup(t, { orca: fakeOrca({ data: orca.data }) })
  await add(next.page, { name: 'Next', address: '127.0.0.1:1' })
  answer()
  assert.equal((await late).error.kind, 'cancelled')
  assert.deepEqual(orca.data.storage.get('servers').servers.map(({ name }) => name), ['Next'])
  assert.equal(orca.data.secrets.size, 0)
})

test('nor when it was just keeping a list that could not be read', async t => {
  const orca = fakeOrca()
  orca.data.storage.set('servers', 'no list')
  const { page, worker } = await setup(t, { orca })
  const { set } = orca.storage
  let go
  orca.storage.set = (key, value) => key.startsWith('servers.kept.') ? new Promise(resolve => { go = () => resolve(set(key, value)) }) : set(key, value)
  const late = page.ask('server.save', { id: null, dest: null, input: { kind: 'address', name: 'Late', address: '127.0.0.1:1' } })
  await until(() => go)
  await worker.close()
  const next = await setup(t, { orca: fakeOrca({ data: orca.data }) })
  await add(next.page, { name: 'Next', address: '127.0.0.1:1' })
  go()
  assert.equal((await late).error.kind, 'cancelled')
  assert.deepEqual(orca.data.storage.get('servers').servers.map(({ name }) => name), ['Next'])
})

test('a key store that does not say whether it is there refuses the token and holds up nothing else', async t => {
  const { orca, page } = await setup(t, { limits: { ...LIMITS, checkMs: 200 } })
  orca.host.call = () => new Promise(() => {})
  const form = { id: null, dest: null, input: { kind: 'address', name: '', address: 'https://a.example' }, token: TOKEN }
  const saved = page.ask('server.save', form)
  const next = add(page, { address: '127.0.0.1:1' })
  for (const { error } of [await saved, await page.ask('server.test', form)]) {
    assert.equal(error.field, 'token')
    assert.match(error.message, /key store is not available/)
  }
  await next
})

test('a check by hand puts the next regular one off', async t => {
  const { page, ollama, worker } = await setup(t, { timings: { ...FAST, memoryMs: 60_000, checkMs: 500 } })
  await until(() => paths(ollama, '/api/tags') === 1)
  await wait(400)
  await worker.state.refresh(LOCAL_ID)
  const at = Date.now()
  assert.equal(paths(ollama, '/api/version'), 2)
  await until(() => paths(ollama, '/api/version') === 3)
  assert.ok(Date.now() - at > 400, `${Date.now() - at} ms`)
  assert.ok(page)
})

test('a check by hand during a refresh that fails counts, too', async t => {
  const { ollama, worker } = await setup(t, { timings: { ...FAST, memoryMs: 100, checkMs: 700 } })
  await until(() => paths(ollama, '/api/ps') === 1)
  const held = Promise.withResolvers()
  ollama.behavior['/api/ps'] = { until: held.promise, status: 401 }
  await until(() => paths(ollama, '/api/ps') === 2)
  const refreshed = worker.state.refresh(LOCAL_ID)
  delete ollama.behavior['/api/ps']
  held.resolve()
  await refreshed
  const visits = paths(ollama, '/api/version')
  const at = Date.now()
  await until(() => paths(ollama, '/api/version') > visits)
  assert.ok(Date.now() - at > 400, `${Date.now() - at} ms`)
})

test('a check that took longer than the time between two is followed by a pause', async t => {
  const { ollama } = await setup(t, { timings: { ...FAST, memoryMs: 60_000, checkMs: 200 }, local: { behavior: { '/api/ps': { delay: 300 } } } })
  await until(() => paths(ollama, '/api/tags') === 1)
  const at = Date.now()
  await until(() => paths(ollama, '/api/version') === 2)
  assert.ok(Date.now() - at > 150, `${Date.now() - at} ms`)
})

test('the memory is read 5 s after it was read last, whoever read it', async t => {
  const times = []
  const { page, ollama, worker } = await setup(t, { timings: { ...FAST, memoryMs: 200, checkMs: 60_000 } })
  const { push } = ollama.requests
  ollama.requests.push = function (request) { if (request.path === '/api/ps') times.push(Date.now()); return push.call(this, request) }
  await until(() => paths(ollama, '/api/tags') === 1)
  await wait(150)
  await worker.state.refresh(LOCAL_ID)
  const [read] = times.slice(-1)
  await wait(100)
  assert.equal(times.at(-1), read, 'not again when the earlier rhythm says so')
  await until(() => times.at(-1) > read)
  assert.ok(times.at(-1) - read >= 120, `${times.at(-1) - read} ms`) // the earlier rhythm would give 50, and a busy computer is not exact

  // Counted from the request, however long the answer takes.
  ollama.behavior['/api/ps'] = { delay: 150 }
  const slow = times.length
  await until(() => times.length === slow + 2)
  assert.ok(times.at(-1) - times.at(-2) < 300, `${times.at(-1) - times.at(-2)} ms`)
  delete ollama.behavior['/api/ps']

  ollama.behavior['/api/tags'] = { delay: 260 }
  const refreshed = page.ask('refresh', { serverId: LOCAL_ID, dest: LOCAL_ID })
  await refreshed
  const count = times.length
  await wait(50)
  assert.equal(times.length, count + 1, 'at once when it is overdue')
})

test('a key store that never answers ends a check, and the next one asks it again', async t => {
  const { page, orca } = await setup(t, { limits: { ...LIMITS, checkMs: 100 }, timings: { ...FAST, checkMs: 150 } })
  const other = await another(t, { tls: authority.issue({ ip: ['127.0.0.1'] }), token: TOKEN })
  const { get } = orca.secrets
  let asked = 0
  orca.secrets.get = () => { asked++; return new Promise(() => {}) }
  const at = await add(page, { address: other.url }, { token: TOKEN })
  await page.ask('select', { serverId: at.id, dest: at.dest })
  const away = await page.server(({ state }) => state === 'not-answering', at.id)
  assert.match(away.reason, /key store did not answer/)
  await until(() => asked >= 2)
  orca.secrets.get = get
  await page.server(running, at.id)
})

test('Test connection with the saved token ends when that token is replaced', async t => {
  const waiting = []
  const { page } = await setup(t, {
    connect: async ({ id }) => id === LOCAL_ID || waiting.length ? { client: { version: async () => '0.40.25', ps: async () => [], tags: async () => [] }, close() {} } : new Promise(resolve => waiting.push(resolve))
  })
  const input = { kind: 'address', name: '', address: 'https://a.example' }
  const at = await add(page, input, { token: TOKEN })
  await until(() => waiting.length)
  const tested = page.ask('server.test', { ...at, input })
  assert.ok((await page.ask('server.save', { ...at, input, token: 'Another-Token-456' })).ok)
  assert.equal((await tested).error.kind, 'cancelled')
})

test('Refresh does not go on with a server that got another address while it waited', async t => {
  const { page } = await setup(t, { timings: { ...FAST, memoryMs: 60_000, checkMs: 60_000 } })
  const other = await another(t, { behavior: { '*': { delay: 100 } } })
  const at = await add(page, { address: other.url })
  await until(() => paths(other, '/api/version') === 1)
  const refreshed = page.ask('refresh', { serverId: at.id, dest: at.dest })
  await wait(10)
  assert.ok((await page.ask('server.save', { ...at, input: { kind: 'ssh', name: 'Box', host: 'gpu-box', port: '' } })).ok)
  assert.equal((await refreshed).error.field, 'dest')
  const box = (await page.list('servers'))[1]
  assert.deepEqual([box.state, box.reason], ['not-checked', null])
})

test('numbers of models that are older than the state of their server say so', async t => {
  const { page, ollama } = await setup(t, { local: { models: [model('one')] }, timings: { ...FAST, memoryMs: 60_000, checkMs: 60_000 } })
  await page.server(s => s.installed === 1 && s.loaded === 0 && !s.stale, LOCAL_ID)
  const asked = Date.now()
  ollama.behavior['/api/tags'] = { status: 500, body: { error: 'disk broken' } }
  await wait(5)
  await page.ask('refresh', { serverId: LOCAL_ID, dest: LOCAL_ID })
  const failed = await page.server(s => s.stale, LOCAL_ID)
  assert.deepEqual([failed.state, failed.installed], ['running', 1])
  assert.ok(failed.checkedAt <= asked, 'the time of the numbers, not of the check')
  ollama.behavior['*'] = { status: 500 }
  delete ollama.behavior['/api/tags']
  await page.ask('refresh', { serverId: LOCAL_ID, dest: LOCAL_ID })
  assert.equal((await page.server(s => s.state === 'not-answering', LOCAL_ID)).stale, false)
})

test('Refresh during a check that has read the models already reads them again', async t => {
  const first = Promise.withResolvers()
  const { page, ollama } = await setup(t, { local: { models: [model('new')], behavior: { '/api/tags': { until: first.promise, body: { models: [] } } } }, timings: { ...FAST, memoryMs: 60_000, checkMs: 60_000 } })
  await until(() => paths(ollama, '/api/tags'))
  delete ollama.behavior['/api/tags'] // the running check still gets the earlier answer
  const refreshed = page.ask('refresh', { serverId: LOCAL_ID, dest: LOCAL_ID })
  await wait(50)
  assert.equal(paths(ollama, '/api/version'), 1)
  first.resolve()
  assert.ok((await refreshed).ok)
  assert.equal(paths(ollama, '/api/tags'), 2)
  assert.deepEqual((await page.list('models')).map(m => m.name), ['new'])
})

const many = (count, more = {}) => Array.from({ length: count }, (_, i) => model(`${i}-${'€'.repeat(200 - String(i).length - 1)}`, more))

test('2,000 models with long names arrive in parts, also while the list changes', async t => {
  const { page, orca, ollama, worker } = await setup(t, { local: { models: many(2000) }, timings: { ...FAST, memoryMs: 60_000, checkMs: 60_000 } })
  await until(async () => (await page.state()).lists.models.count === 2000)
  const parts = []
  const models = await page.list('models', part => { parts.push(part) })
  assert.ok(parts.length > 1)
  assert.deepEqual(models.map(m => m.name), ollama.models.map(m => m.name))

  let changes = 0
  const change = async () => {
    changes++
    ollama.models.reverse()
    await worker.state.refresh(LOCAL_ID)
    await page.state()
  }
  const during = await page.list('models', () => changes < 3 && change())
  assert.equal(changes, 3)
  assert.deepEqual(during.map(m => m.name), models.map(m => m.name))
  changes = 0
  const later = await page.list('models', async () => { if (changes < 9) for (let i = 0; i < 9; i++) await change() })
  assert.deepEqual(later.map(m => m.name), ollama.models.map(m => m.name))
  const lists = orca.sizes.filter(({ name }) => name === 'list')
  assert.ok(lists.every(({ size, objects }) => size < 512 * 1024 && objects <= 2000), JSON.stringify(lists))
})

test('2,000 models with short names arrive in parts that Orca takes', async t => {
  const { page, orca } = await setup(t, { local: { models: Array.from({ length: 2000 }, (_, i) => model(`m${i}`)) } })
  await until(async () => (await page.state()).lists.models.count === 2000)
  assert.equal((await page.list('models')).length, 2000)
  assert.ok(orca.sizes.every(({ objects }) => objects <= 2000))
})

test('300 servers and 300 running operations with long texts arrive complete', async t => {
  const orca = fakeOrca()
  const servers = Array.from({ length: 300 }, (_, i) => ({ id: `s${i}`, kind: 'address', name: `S${i}`, url: `http://s${i}`, dest: `d${i}` }))
  orca.data.storage.set('servers', { v: 1, selected: 'local', servers, loose: [] })
  const { page, worker } = await setup(t, { orca, connect: async () => { throw new OllamaError('server', '€'.repeat(5000)) } })
  await until(async () => (await page.list('servers')).every(s => s.state !== 'not-checked'))
  const items = await page.list('servers')
  assert.equal(items.length, 301)
  assert.ok(items.every(s => s.reason.length === 2000))
  const operations = Array.from({ length: 300 }, (_, i) => ({ id: `o${i}`, status: '€'.repeat(2000) }))
  worker.state.show('running', operations)
  assert.deepEqual([...await page.list('running')], operations)
})

test('a part is of the list that was asked for, and always goes on', async t => {
  const { page, worker } = await setup(t, { local: { models: [model('mine')] } })
  const other = await another(t, { models: [model('theirs')] })
  const at = await add(page, { address: other.url })
  const mine = await page.list('models')
  await page.ask('select', { serverId: at.id, dest: at.dest })
  await until(async () => (await page.list('models'))[0]?.name === 'theirs')
  for (const named of [{ serverId: at.id, dest: at.dest, version: mine.version }, { serverId: LOCAL_ID, dest: LOCAL_ID, version: 'gone' }]) {
    const part = await page.ask('list', { kind: 'models', from: 0, ...named })
    if (part.ok) assert.deepEqual([part.serverId, part.items[0].name], [at.id, 'theirs'])
    else assert.equal(part.error.field, 'dest')
  }
  assert.equal((await page.ask('list', { kind: 'models', serverId: LOCAL_ID, dest: LOCAL_ID, version: 'gone', from: 0 })).error.field, 'dest')
  worker.state.show('running', [{ id: 'one', status: 'x'.repeat(530_000) }, { id: 'two' }])
  assert.deepEqual((await page.list('running')).map(({ id, status }) => [id, status?.length]), [['one', 2000], ['two', undefined]])
})

test('models that are left out count as installed', async t => {
  const { page } = await setup(t, { local: { models: [model('one'), model('n'.repeat(2001))] } })
  assert.equal((await page.server(s => s.installed !== null, LOCAL_ID)).installed, 2)
  const other = await another(t, { tls: authority.issue({ ip: ['127.0.0.1'] }), models: [model('one'), model(`x${TOKEN}`)] })
  const at = await add(page, { address: other.url }, { token: TOKEN })
  assert.equal((await page.server(s => s.installed !== null, at.id)).installed, 2)
  await page.ask('select', { serverId: at.id, dest: at.dest })
  await until(async () => /1 model is left out/.test((await page.state()).lists.models.note))
})

test('of 2,001 models the first 2,000 arrive with a note', async t => {
  const { page } = await setup(t, { local: { models: many(2001) } })
  await until(async () => (await page.state()).lists.models.readAt)
  const { models } = (await page.state()).lists
  assert.equal(models.count, 2000)
  assert.match(models.note, /2,000 of 2,001/)
})

test('a read that began before a change ended does not count', async t => {
  const { page, ollama, worker } = await setup(t, { local: { models: [model('one'), model('two')] }, timings: { ...FAST, memoryMs: 60_000, checkMs: 60_000 } })
  await until(async () => (await page.state()).lists.models.count === 2)
  ollama.behavior['/api/tags'] = { body: { models: [model('one'), model('two')] } }
  const read = worker.state.beginRead(LOCAL_ID)
  worker.state.changedModels(LOCAL_ID)
  assert.equal((await page.state()).lists.models.stale, true)
  assert.equal(worker.state.publish(read, 'models', [model('one'), model('two')]), false)
  const older = worker.state.beginRead(LOCAL_ID)
  assert.equal(worker.state.publish(worker.state.beginRead(LOCAL_ID), 'models', [model('one')]), true)
  assert.equal(worker.state.publish(older, 'models', [model('two')]), false)
  assert.deepEqual((await page.list('models')).map(m => m.name), ['one'])

  // The change ends while the plugin's own read is on its way: it reads again.
  ollama.behavior['/api/tags'] = { delay: 100 }
  const before = paths(ollama, '/api/tags')
  const refreshed = worker.state.refresh(LOCAL_ID)
  await until(() => paths(ollama, '/api/tags') === before + 1)
  ollama.models.pop()
  worker.state.changedModels(LOCAL_ID)
  await refreshed
  assert.equal(paths(ollama, '/api/tags'), before + 2)
  assert.deepEqual((await page.list('models')).map(m => m.name), ['one'])
})

test('a failure from before a change is read again, too', async t => {
  const { page, ollama, worker } = await setup(t, { local: { models: [model('one')] }, timings: { ...FAST, memoryMs: 60_000, checkMs: 60_000 } })
  await until(async () => (await page.state()).lists.models.count === 1)
  ollama.behavior['/api/tags'] = { delay: 60, status: 500, body: { error: 'old' } }
  const before = paths(ollama, '/api/tags')
  const refreshed = worker.state.refresh(LOCAL_ID)
  await until(() => paths(ollama, '/api/tags') === before + 1)
  await wait(10)
  delete ollama.behavior['/api/tags']
  worker.state.changedModels(LOCAL_ID)
  await refreshed
  const { models } = (await page.state()).lists
  assert.deepEqual([models.note, models.stale], [null, false])
})

test('a list that cannot be read keeps what it had, with the reason', async t => {
  const { page, ollama } = await setup(t, { local: { models: [model('one')], behavior: { '/api/tags': { status: 500, body: { error: 'disk broken' } } } } })
  await page.server(running, LOCAL_ID)
  const failed = (await until(async () => (await page.state()).lists.models.note && page.state())).lists.models
  assert.deepEqual([failed.count, failed.readAt, failed.stale, failed.note], [0, null, true, 'disk broken'])
  delete ollama.behavior['/api/tags']
  ollama.loaded.push({ ...model('one'), size_vram: 5, context_length: 4096 })
  await until(async () => { const { models, memory } = (await page.state()).lists; return models.count === 1 && memory.count === 1 })
  ollama.behavior['/api/ps'] = { status: 500, body: { error: 'no memory' } }
  const { memory } = (await until(async () => (await page.state()).lists.memory.stale && page.state())).lists
  assert.deepEqual([memory.count, memory.note], [1, 'no memory'])
  assert.ok(memory.readAt > 0)
})

test('a model that another program loads is shown within 7 seconds', async t => {
  // A second of the panel takes 200 ms here.
  const { page, ollama } = await setup(t, { timings: { ...FAST, memoryMs: TIMINGS.memoryMs / 5, checkMs: TIMINGS.checkMs / 5 }, local: { models: [model('one')] } })
  await page.server(running, LOCAL_ID)
  await until(() => paths(ollama, '/api/ps') >= 2)
  ollama.loaded.push({ ...model('one'), size_vram: 5, context_length: 4096 })
  const start = Date.now()
  await until(async () => (await page.state()).lists.memory.count === 1)
  assert.ok(Date.now() - start < 1400, `${Date.now() - start} ms`)
  assert.equal((await page.server(s => s.loaded === 1, LOCAL_ID)).installed, 1)
})

test('the models in memory are read in time also when everything is due', async t => {
  const { page, ollama } = await setup(t, { timings: { ...FAST, memoryMs: 500, checkMs: 500 } })
  await page.server(running, LOCAL_ID)
  ollama.behavior['*'] = { delay: 90 }
  const before = paths(ollama, '/api/ps')
  await until(() => paths(ollama, '/api/ps') > before)
  await wait(100)
  ollama.loaded.push({ ...model('one'), size_vram: 5, context_length: 4096 })
  const start = Date.now()
  await until(async () => (await page.state()).lists.memory.count === 1)
  assert.ok(Date.now() - start < 650, `${Date.now() - start} ms`)
})

test('an answer that Orca would drop becomes an error', async t => {
  const client = { version: async () => '0.40.25', tags: async () => [], ps: async () => [], show: async () => ({ parts: Array.from({ length: 10_001 }, () => ({})) }) }
  const { page } = await setup(t, { connect: async () => ({ client, close() {} }) })
  await page.server(running, LOCAL_ID)
  const answer = await page.ask('model.show', { serverId: LOCAL_ID, dest: LOCAL_ID, model: 'one' })
  assert.equal(answer.error.kind, 'too-large')
})

test('a version without an end is cut before it is shown', async t => {
  const other = await another(t, { version: `0.40.25-${'x'.repeat(2_000_000)}` })
  const { page } = await setup(t)
  const { ok, version } = await page.ask('server.test', { id: null, dest: null, input: { kind: 'address', name: '', address: other.url } })
  assert.deepEqual([ok, version], [true, `0.40.25-${'x'.repeat(92)}`])
})

test('details are cut by characters, and capabilities by what they take together', async t => {
  const show = { capabilities: [...Array.from({ length: 60 }, (_, i) => `able-${i}`), '€'.repeat(3000)] }
  const { page } = await setup(t, { local: { models: [model('one', { show, details: { family: '€'.repeat(2000), format: '\u0001'.repeat(2001) } })] } })
  await page.server(running, LOCAL_ID)
  const { details, cut } = await page.ask('model.show', { serverId: LOCAL_ID, dest: LOCAL_ID, model: 'one' })
  assert.deepEqual([details.family.length, details.format.length, details.capabilities.length, details.capabilities[60].length], [2000, 2000, 61, 2000])
  assert.deepEqual(cut.sort(), ['capabilities', 'format'])
})

test('the size counts all models on the disk, and is left out when one is not known', async t => {
  const { page, ollama } = await setup(t, { local: { models: [...many(2100, { size: 1000 }), model('cloud', { size: 7, remote_host: 'https://ollama.example.com' })] } })
  await until(async () => (await page.state()).lists.models.count === 2000)
  const { total, size } = (await page.state()).lists.models
  assert.deepEqual([total, size], [2101, 2_100_000])
  ollama.models.push(model('new', { size: undefined }))
  await page.ask('refresh', { serverId: LOCAL_ID, dest: LOCAL_ID })
  assert.deepEqual([(await page.state()).lists.models.total, (await page.state()).lists.models.size], [2102, null])
})

test('a text of the details is not cut in the middle of a character', async t => {
  const long = `${'x'.repeat(1999)}😀`
  const { page } = await setup(t, { local: { models: [model('one', { details: { family: long }, show: { capabilities: [long] } })] } })
  const { details, cut } = await page.ask('model.show', { serverId: LOCAL_ID, dest: LOCAL_ID, model: 'one' })
  assert.deepEqual([details.family, details.capabilities], ['x'.repeat(1999), ['x'.repeat(1999)]])
  assert.deepEqual(cut.sort(), ['capabilities', 'family'])
})

test('an older version of a list keeps what was known about it', async t => {
  let clock = 1000
  const { page, ollama } = await setup(t, { now: () => clock, local: { models: [model('one', { size: 5 })] }, timings: { ...FAST, memoryMs: 60_000, checkMs: 60_000 } })
  await until(async () => (await page.state()).lists.models.count === 1)
  const { version } = (await page.state()).lists.models
  ollama.models.push(model('two', { size: 6 }))
  clock = 2000
  await page.ask('refresh', { serverId: LOCAL_ID, dest: LOCAL_ID })
  const part = async wanted => {
    const { total, size, readAt, items } = await page.ask('list', { kind: 'models', serverId: LOCAL_ID, dest: LOCAL_ID, version: wanted, from: 0 })
    return [total, size, readAt, items.length]
  }
  assert.deepEqual(await part(version), [1, 5, 1000, 1])
  assert.deepEqual(await part((await page.state()).lists.models.version), [2, 11, 2000, 2])
})

test('a part of a list stays below its limit also with a long reason beside it', async t => {
  const { page, ollama, orca, worker } = await setup(t, { local: { models: Array.from({ length: 2000 }, (_, i) => model(`${i}-`.padEnd(254, 'x'))) }, timings: { ...FAST, memoryMs: 60_000, checkMs: 60_000 } })
  await until(async () => (await page.state()).lists.models.count === 2000)
  ollama.behavior['/api/tags'] = { status: 500, body: { error: '\u0001'.repeat(3000) } }
  await worker.state.refresh(LOCAL_ID)
  assert.equal((await page.state()).lists.models.note.length, 2000)
  assert.equal((await page.list('models')).length, 2000)
  const largest = Math.max(...orca.sizes.filter(({ name }) => name === 'list').map(({ size }) => size))
  assert.ok(largest > 490 * 1024 && largest <= 512 * 1024, `${largest}`)
})

// Token

test('the token is in no answer, log line or stored value, and goes to no other address', async t => {
  const orca = fakeOrca()
  const seen = []
  const { request } = orca
  orca.request = async (...args) => { const answer = await request(...args); seen.push(answer); return answer }
  const { page } = await setup(t, { orca })
  const identity = authority.issue({ ip: ['127.0.0.1'] })
  const other = await another(t, { tls: identity, token: TOKEN, models: [model('gemma3', { details: { family: TOKEN } })] })
  const third = await another(t, { tls: identity })
  const input = { kind: 'address', name: 'Proxy', address: other.url }
  const at = await add(page, input, { token: TOKEN })
  await page.server(running, at.id)
  await page.ask('select', { serverId: at.id, dest: at.dest })
  await until(async () => (await page.list('models')).length === 1)
  for (const rule of [{ status: 500, body: { error: `no ${TOKEN}` } }, { status: 401 }, { redirect: `https://${TOKEN}.test/` }, { text: TOKEN }]) {
    other.behavior['*'] = rule
    await page.ask('refresh', { serverId: at.id, dest: at.dest })
    await page.server(s => !running(s), at.id)
    await page.ask('model.show', { serverId: at.id, dest: at.dest, model: 'gemma3' })
    await page.ask('server.test', { ...at, input })
  }
  await page.ask('server.test', { ...at, input: { ...input, address: third.url } })
  await page.ask('server.save', { ...at, input: { ...input, address: 'http://other.test' } })
  const everything = JSON.stringify([seen, orca.log.lines, [...orca.data.storage]]).toLowerCase()
  assert.ok(seen.length > 20)
  assert.ok(!everything.includes('secret-token'), everything.slice(everything.indexOf('secret-token') - 200, everything.indexOf('secret-token') + 40))
  assert.equal(third.requests.length, 0)
  assert.equal(orca.data.secrets.size, 1)
})

test('a check of a server that runs asks for the models in memory first', async t => {
  const { page, ollama } = await setup(t, { timings: { ...LATE, checkMs: 300 } })
  await page.server(running, LOCAL_ID)
  const { length } = ollama.requests
  await until(() => ollama.requests.length >= length + 3)
  assert.deepEqual(ollama.requests.slice(length, length + 3).map(({ path }) => path), ['/api/ps', '/api/version', '/api/tags'])
})

test('the regular reading does not wait for the answer of the page', async t => {
  const { orca, ollama } = await setup(t, { page: false, timings: { ...LATE, sureMs: 500, hereMs: 2000, memoryMs: 1000 } })
  let over = false
  t.after(() => { over = true })
  const slow = async () => {
    while (!over && (await orca.request('present', { page: 'one' }, { timeoutMs: 60_000 })).again) await wait(300)
  }
  slow().catch(() => {})
  const times = []
  for (let count = 0; count < 5; count++) {
    await until(() => paths(ollama, '/api/ps') > count)
    times.push(performance.now())
  }
  const gaps = times.slice(1).map((time, i) => time - times[i])
  assert.ok(Math.min(...gaps) < 1200, `${gaps} ms between two of them`)
})

test('what a panel sent before it was closed counts from when it was asked, and only for what was asked before', async t => {
  const { orca, ollama, worker } = await setup(t, { page: false, timings: { ...LATE, sureMs: 300, hereMs: 2000 } })
  const present = () => orca.request('present', { page: 'one' }, { timeoutMs: 60_000 })
  assert.deepEqual(await present(), { ok: true, again: true }) // asked for the first request
  await wait(200)
  const anew = worker.state.stillOpen(0)
  await wait(150)
  present().catch(() => {}) // the last word, which was under way for 350 ms
  assert.deepEqual([await worker.state.stillOpen(), await anew], [false, false])
  assert.equal(ollama.requests.length, 0) // once more, right before it would have been sent
})

test('the last word of a closed panel that comes after it counted as closed does nothing', async t => {
  const { orca, ollama, worker, open } = await setup(t, { page: false, timings: { ...LATE, sureMs: 300 } })
  const late = async pages => {
    const { length } = ollama.requests
    assert.deepEqual(await orca.request('present', { page: 'one' }, { timeoutMs: 60_000 }), { ok: true, again: true })
    await wait(50)
    assert.deepEqual([worker.state.pages(), ollama.requests.length], [pages, length])
  }
  const page = open('one', 'window', 60_000)
  await until(() => paths(ollama, '/api/tags'))
  page.close()
  assert.equal(await worker.state.stillOpen(0), false)
  await late(0)

  const other = open(undefined, undefined, 60_000)
  const fresh = async () => { const { models, memory } = (await other.state()).lists; return !models.stale && !memory.stale }
  await until(fresh)
  await late(1)
  assert.ok(await fresh())

  // A new page that opens has to answer, too, before it counts for those who ask.
  other.close()
  const told = worker.state.stillOpen(0)
  orca.request('present', { page: 'two' }, { timeoutMs: 60_000 }).catch(() => {})
  assert.equal(await told, false)
})

test('what is asked anew does not take the last word of a panel that was just closed', async t => {
  const { page, worker } = await setup(t, { timings: { ...LATE, sureMs: 60_000 } })
  await page.server(running, LOCAL_ID)
  const present = worker.state.present()
  assert.equal(await present(0), true)
  page.close()
  assert.deepEqual([await present(), await present(0), await worker.state.stillOpen()], [true, false, false])
})
