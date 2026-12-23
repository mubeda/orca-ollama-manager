import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { LIMITS } from '../worker/ollama.mjs'
import { InputError, LOCAL_ID } from '../worker/servers.mjs'
import { model } from './fake-ollama.mjs'
import { fakeOrca } from './fake-orca.mjs'
import { FAST, LATE, TOKEN, add, another, authority, paths, pullBeside, running as answers, setup, until } from './plugin.mjs'

const HERE = { serverId: LOCAL_ID, dest: LOCAL_ID }
const LONG = 60_000 // a pull waits this long, longer than any test
const part = (digest, total, completed) => ({ status: `pulling ${digest}`, digest: `sha256:${digest}`, total, completed })
const HALF = [part('aa', 100, 60), LONG]

const pulls = ollama => ollama.requests.filter(({ path }) => path === '/api/pull').map(({ body }) => body.model)
const at = ({ id, dest }) => ({ serverId: id, dest })
const start = async (page, name, where = HERE) => {
  const answer = await page.ask('model.pull', { ...where, model: name })
  assert.ok(answer.ok, JSON.stringify(answer.error))
  return answer.id
}
const find = async (page, id) => (await page.list('operations')).find(operation => operation.id === id)
const progress = async (page, id) => (await page.list('running')).find(operation => operation.id === id)
const becomes = (page, id, state) => until(async () => {
  const operation = await find(page, id)
  return operation?.state === state && operation
}, `the operation never became ${state}`)
const stored = orca => orca.data.storage.get('operations')?.operations ?? []
const record = (number, more) => ({
  id: `id-${number}`, kind: 'pull', ...HERE, serverName: 'This computer', model: `model-${number}`, state: 'interrupted', reason: null,
  startedAt: number, endedAt: number, ...more
})
const kept = operations => fakeOrca({ data: { storage: new Map([['operations', { v: 1, operations }]]), secrets: new Map(), settings: new Map() } })
// Holds what Orca answers to a write until it is let go.
function hold(orca, key = 'operations') {
  const { set } = orca.storage
  const waiting = []
  orca.storage.set = (name, value) => name === key ? new Promise((resolve, reject) => {
    waiting.push({ value, go: () => set(name, value).then(resolve, reject), fail: () => reject(new Error('The disk is full.')) })
  }) : set(name, value)
  return Object.assign(waiting, { free: () => { orca.storage.set = set; for (const each of waiting.splice(0)) each.go() } })
}

// Pulls

test('pulls on two servers run together and show their own progress', async t => {
  const { page, ollama } = await setup(t, { local: { behavior: { pull: [part('aa', 100, 20), LONG] } } })
  const other = await another(t, { behavior: { pull: [part('bb', 200, 100), LONG] } })
  const server = await add(page, { name: 'Other', address: other.url })
  const [one, two] = [await start(page, 'one'), await start(page, 'two', at(server))]
  await until(async () => (await progress(page, one))?.percent && (await progress(page, two))?.percent)
  assert.deepEqual(await progress(page, one), { id: one, status: 'pulling aa', completed: 20, total: 100, percent: 20 })
  assert.deepEqual(await progress(page, two), { id: two, status: 'pulling bb', completed: 100, total: 200, percent: 50 })
  const { startedAt, ...first } = await find(page, one)
  assert.deepEqual(first, { id: one, kind: 'pull', ...HERE, serverName: 'This computer', model: 'one', is: 'registry.ollama.ai/library/one:latest', state: 'running', reason: null, endedAt: null, resumable: false })
  assert.ok(Date.now() - startedAt < 5000)
  assert.equal((await find(page, two)).serverName, 'Other')
  assert.deepEqual([pulls(ollama), pulls(other)], [['one'], ['two']])
})

test('a model that is being pulled is not pulled a second time, whatever it is called', async t => {
  const { page, ollama } = await setup(t, { local: { behavior: { pull: HALF } } })
  const names = ['gemma3', 'gemma3:latest', 'Gemma3', 'library/gemma3:latest', 'registry.ollama.ai/library/gemma3:latest']
  const ids = await Promise.all(names.map(name => start(page, name)))
  await until(() => pulls(ollama).length)
  ids.push(await start(page, ' gemma3 '))
  assert.equal(new Set(ids).size, 1)
  assert.equal((await page.list('operations')).length, 1)
  await start(page, 'gemma3:4b')
  await until(() => pulls(ollama).length === 2)
  assert.deepEqual(pulls(ollama), ['gemma3', 'gemma3:4b'])
})

test('a name is needed', async t => {
  const { page, ollama } = await setup(t)
  for (const name of ['   ', '', null, 5]) {
    const { ok, error } = await page.ask('model.pull', { ...HERE, model: name })
    assert.deepEqual([ok, error.field], [false, 'model'])
  }
  assert.deepEqual(pulls(ollama), [])
  assert.equal((await page.list('operations')).length, 0)
})

test('a status without a total has no percentage, and every part counts once', async t => {
  const script = [{ status: 'pulling manifest' }, 150]
  for (const completed of [10, 50, 100, 100]) script.push(part('aa', 100, completed), 30)
  script.push({ status: 'pulling bb', digest: 'sha256:bb', total: 100 }, 30, part('cc', 100, 100), 30, part('aa', 100, 100), 150)
  script.push(part('bb', 100, 100), 150, { status: 'verifying sha256 digest' }, 150, { status: 'success' })
  const { page } = await setup(t, { local: { behavior: { pull: script } } })
  const id = await start(page, 'one')
  const seen = []
  await until(async () => {
    const now = await progress(page, id)
    if (now && JSON.stringify(now) !== JSON.stringify(seen.at(-1))) seen.push(now)
    return !now && seen.length
  })
  const shown = seen.filter(({ status }) => status)
  assert.deepEqual(shown[0], { id, status: 'pulling manifest', completed: 0, total: null, percent: null })
  assert.ok(seen.some(({ completed, total, percent }) => completed === 200 && total === 300 && percent === 66), JSON.stringify(seen))
  assert.ok(seen.some(({ status, percent }) => status === 'verifying sha256 digest' && percent === 99))
  assert.ok(seen.every(({ percent, total }) => percent < 100 && total <= 300))
  assert.equal((await find(page, id)).state, 'done')
})

test('while the server reports, a page that waits hears of new numbers', async t => {
  const steps = Array.from({ length: 30 }, (_, i) => [part('aa', 100, i + 1), 100]).flat()
  const { page } = await setup(t, { local: { behavior: { pull: [...steps, LONG] } }, timings: { ...FAST, gapMs: 250 } })
  const id = await start(page, 'one')
  await until(async () => (await progress(page, id))?.completed)
  let state = await page.state()
  for (let i = 0, seen = 0; i < 4; i++) {
    const { worker, lists: { running: { version } } } = state
    const asked = Date.now()
    while (state.lists.running.version === version) state = await page.ask('state', { worker, since: state.revision })
    const now = state.lists.running.version
    const part = await page.ask('list', { kind: 'running', serverId: null, dest: null, version: now, from: 0 })
    assert.equal(part.version, now)
    const { completed } = part.items.find(operation => operation.id === id)
    assert.ok(Date.now() - asked < 2000, `${Date.now() - asked} ms without news`)
    assert.ok(completed > seen, `${completed} after ${seen}`)
    seen = completed
  }
  assert.equal((await page.list('operations')).length, 1)
})

test('a pull with more parts than can be counted, or with odd names for them, tells no percentage', async t => {
  const long = 'x'.repeat(200)
  const many = Array.from({ length: 1000 }, (_, i) => part(`${i}`.padStart(5, '0'), 1, 1))
  const said = { status: 'all said' }
  const { page, ollama } = await setup(t)
  for (const [script, numbers] of [
    [many, [1000, 1000, 99]],
    [[...many, part('one more', 9000, 0)], [0, null, null]],
    [[part('aa', 10, 5), part(`${long}1`, 30, 1), part(`${long}2`, 30, 1)], [0, null, null]]
  ]) {
    ollama.behavior.pull = [...script, said, LONG]
    const id = await start(page, 'one')
    await until(async () => (await progress(page, id))?.status === said.status)
    const { completed, total, percent } = await progress(page, id)
    assert.deepEqual([completed, total, percent], numbers)
    await page.ask('operation.cancel', { id })
    await becomes(page, id, 'cancelled')
  }
})

// How a pull ends

test('a pull that the server refuses has failed, with its words', async t => {
  const { page, ollama } = await setup(t, { local: { behavior: { '/api/pull': { status: 404, body: { error: 'pull model manifest: file does not exist' } } } } })
  const one = await becomes(page, await start(page, 'one'), 'failed')
  assert.equal(one.reason, 'pull model manifest: file does not exist')
  assert.equal(one.resumable, false)
  delete ollama.behavior['/api/pull']
  ollama.behavior.pull = [part('aa', 100, 60), { error: 'no space left on device' }]
  assert.equal((await becomes(page, await start(page, 'two'), 'failed')).reason, 'no space left on device')
})

test('a pull whose connection closes is interrupted, never done', async t => {
  for (const pull of [[part('aa', 100, 60)], [part('aa', 100, 60), 'close'], [part('aa', 100, 100), '{"status":"succ']]) {
    const { page } = await setup(t, { local: { behavior: { pull } } })
    const { reason, resumable } = await becomes(page, await start(page, 'one'), 'interrupted')
    assert.match(reason, /closed/)
    assert.equal(resumable, true)
  }
})

test('Cancel ends the request at once', async t => {
  const { page, ollama } = await setup(t, { local: { behavior: { pull: HALF } } })
  const id = await start(page, 'one')
  await until(() => pulls(ollama).length)
  const before = ollama.sockets.size
  const asked = Date.now()
  assert.ok((await page.ask('operation.cancel', { id })).ok)
  await until(() => ollama.sockets.size === before - 1)
  const { reason, resumable, endedAt } = await becomes(page, id, 'cancelled')
  assert.ok(Date.now() - asked < 2000)
  assert.deepEqual([reason, resumable], [null, true])
  assert.ok(endedAt >= asked)
  assert.equal(await progress(page, id), undefined)
})

test('a server that says nothing any more interrupts the pull', async t => {
  const { page } = await setup(t, { local: { behavior: { pull: HALF } }, limits: { ...LIMITS, longMs: 150 } })
  const { reason } = await becomes(page, await start(page, 'one'), 'interrupted')
  assert.equal(reason, 'The server sent nothing for 10 minutes.')
})

test('the first end counts', async t => {
  const { page, ollama } = await setup(t, { local: { behavior: { pull: [{ status: 'success' }, LONG], '/api/tags': { delay: 300 } } } })
  const done = await start(page, 'one')
  await until(async () => (await progress(page, done))?.status === 'success')
  await page.ask('operation.cancel', { id: done })
  await becomes(page, done, 'done')
  await page.ask('operation.cancel', { id: done })
  ollama.behavior.pull = [part('aa', 100, 60), 150, { status: 'success' }, LONG]
  const cancelled = await start(page, 'two')
  await until(async () => (await progress(page, cancelled))?.percent)
  await page.ask('operation.cancel', { id: cancelled })
  await wait(300)
  assert.equal((await find(page, cancelled)).state, 'cancelled')
  assert.equal((await find(page, done)).state, 'done')
})

test('a pull on a server that cannot be reached is interrupted with the reason', async t => {
  const { page } = await setup(t)
  const server = await add(page, { address: '127.0.0.1:1' })
  const { reason, resumable } = await becomes(page, await start(page, 'one', at(server)), 'interrupted')
  assert.equal(reason, 'Nothing answers at this address and port.')
  assert.equal(resumable, true)
})

// The models afterwards

test('the new model is listed when the pull is done, also when its connection was closed', async t => {
  for (const pull of [[{ status: 'success' }], [{ status: 'success' }, 'close']]) {
    const { page, ollama } = await setup(t, { local: { models: [model('old')], behavior: { pull } }, timings: { ...FAST, checkMs: LONG } })
    await until(async () => (await page.list('models')).length === 1)
    const id = await start(page, 'new')
    await becomes(page, id, 'done')
    assert.deepEqual((await page.list('models')).map(({ name }) => name).sort(), ['new', 'old'])
    await until(() => ollama.sockets.size === 1, 'the connection of the pull stayed open')
  }
})

test('a list of models that was asked for earlier does not take back what changed since', async t => {
  const { page, ollama, worker } = await setup(t, { local: { models: [model('old')] }, timings: { ...FAST, checkMs: LONG } })
  await until(async () => (await page.list('models')).length === 1)
  ollama.behavior['/api/tags'] = { delay: 400, body: { models: [model('old')] } }
  const late = worker.state.refresh(LOCAL_ID)
  await until(() => paths(ollama, '/api/tags') === 2)
  delete ollama.behavior['/api/tags']
  await becomes(page, await start(page, 'one'), 'done')
  await becomes(page, await start(page, 'two'), 'done')
  await late
  assert.deepEqual((await page.list('models')).map(({ name }) => name).sort(), ['old', 'one', 'two'])
})

test('a list that was asked for earlier is asked for again when the one after the pull fails', async t => {
  const { page, ollama, worker } = await setup(t, { local: { models: [model('old')] }, timings: { ...FAST, checkMs: LONG } })
  await until(async () => (await page.list('models')).length === 1)
  const first = Promise.withResolvers()
  ollama.behavior['/api/tags'] = { until: first.promise, body: { models: [model('old')] } }
  const late = worker.state.refresh(LOCAL_ID)
  await until(() => paths(ollama, '/api/tags') === 2)
  ollama.behavior['/api/tags'] = { status: 500 }
  await becomes(page, await start(page, 'one'), 'done')
  delete ollama.behavior['/api/tags']
  first.resolve()
  await late
  assert.deepEqual((await page.list('models')).map(({ name }) => name).sort(), ['old', 'one'])
  assert.equal((await page.state()).lists.models.stale, false)
})

test('without a panel the models are read once at the end, and then nothing more', async t => {
  const { page, ollama, open } = await setup(t, { local: { behavior: { pull: [part('aa', 100, 60), 200, { status: 'success' }] } } })
  await page.server(answers, LOCAL_ID)
  await start(page, 'one')
  page.close()
  await until(() => pulls(ollama).length)
  await wait(50)
  const before = ollama.requests.length
  await until(() => ollama.requests.length > before)
  await wait(500)
  assert.deepEqual(ollama.requests.slice(before).map(({ path }) => path), ['/api/tags'])
  assert.equal((await open().list('operations'))[0].state, 'done')
})

// Two at once

test('from its start on a pull holds its server', async t => {
  const { page, orca, ollama } = await setup(t, { local: { behavior: { pull: HALF } } })
  const other = await another(t, { behavior: { pull: HALF } })
  const server = await add(page, { name: 'Box', address: other.url })
  const where = { id: server.id, dest: server.dest }
  const writes = hold(orca)
  const id = start(page, 'one', at(server))
  const change = input => page.ask('server.save', { ...where, input: { kind: 'address', name: 'Box', address: other.url, ...input } })
  const check = async () => {
    for (const answer of [await change({ address: '127.0.0.1:1' }), await page.ask('server.remove', at(server))]) {
      assert.equal(answer.ok, false)
      assert.match(answer.error.message, /the pull of one/)
    }
  }
  await until(() => writes.length)
  await check()
  assert.deepEqual(pulls(other), [], 'it is sent only when it is saved')
  writes.free()
  await until(() => pulls(other).length)
  await check()
  assert.ok((await change({ name: 'Renamed' })).ok)
  assert.equal((await find(page, await id)).serverName, 'Renamed')
  assert.equal((await find(page, await id)).state, 'running')
  await page.ask('operation.cancel', { id: await id })
  await becomes(page, await id, 'cancelled')
  assert.ok((await page.ask('server.remove', at(server))).ok)
  assert.deepEqual(pulls(ollama), [])
})

test('a server that is being changed takes no pull', async t => {
  const orca = kept([])
  const { page, worker } = await setup(t, { orca })
  const other = await another(t, { tls: authority.issue({ ip: ['127.0.0.1'] }) })
  const server = await add(page, { name: 'Box', address: other.url })
  orca.data.storage.set('operations', { v: 1, operations: [] })
  const interrupted = await becomes(page, await start(page, 'zero', { ...at(await add(page, { address: '127.0.0.1:1' })) }), 'interrupted')
  let holds
  const held = []
  const { call } = orca.host
  orca.host.call = (method, params) => method === 'secrets.protection' && holds ? new Promise(resolve => { held.push(() => resolve(call(method))) }) : call(method, params)
  for (const [id, dest, address] of [[server.id, server.dest, other.url], [interrupted.serverId, interrupted.dest, 'https://a.example']]) {
    holds = true
    const saved = page.ask('server.save', { id, dest, input: { kind: 'address', name: `Box ${address}`, address }, token: TOKEN })
    await until(() => worker.servers.changing(id) && held.length)
    const refused = id === server.id ? await page.ask('model.pull', { ...at(server), model: 'one' }) : await page.ask('operation.resume', { id: interrupted.id })
    assert.deepEqual([refused.ok, refused.error.message], [false, 'This server is being changed at the moment.'])
    holds = false
    for (const go of held.splice(0)) go()
    assert.ok((await saved).ok)
  }
  orca.host.call = call
  assert.deepEqual(pulls(other), [])
  assert.deepEqual(stored(orca).map(({ state }) => state), ['interrupted'])
  await becomes(page, await start(page, 'one', at(server)), 'done') // no claim was left behind
})

test('a pull waits for the deletion of the same model, and sends nothing when its server changed', async t => {
  const { page, ollama, worker, orca } = await setup(t)
  const free = worker.operations.claim({ ...HERE, model: 'one', kind: 'delete' })
  const id = await start(page, 'One:latest')
  assert.equal(await start(page, 'one'), id)
  await until(async () => (await progress(page, id))?.status === 'Waiting for the deletion of one to end.')
  await wait(50)
  assert.deepEqual(pulls(ollama), [])
  free()
  await becomes(page, id, 'done')
  assert.deepEqual(pulls(ollama), ['One:latest'])

  const again = worker.operations.claim({ ...HERE, model: 'one', kind: 'delete' })
  const second = await start(page, 'one')
  const { get } = worker.servers
  worker.servers.get = () => { throw new InputError('dest', 'This server was changed or removed in the meantime.') }
  again()
  await until(() => stored(orca).find(({ id }) => id === second).state === 'interrupted')
  worker.servers.get = get
  assert.match((await find(page, second)).reason, /changed or removed/)
  assert.equal(pulls(ollama).length, 1)
  assert.ok(worker.operations.claim({ ...HERE, model: 'one', kind: 'delete' }))
})

test('a pull whose deletion ended while it was saved does not say that it waits', async t => {
  const { page, orca, worker } = await setup(t, { local: { behavior: { pull: [500, LONG] } } })
  const free = worker.operations.claim({ ...HERE, model: 'one', kind: 'delete' })
  const waiting = hold(orca)
  const asked = page.ask('model.pull', { ...HERE, model: 'one' })
  await until(() => waiting.length)
  free()
  waiting.free()
  const { id } = await asked
  assert.equal((await until(() => progress(page, id))).status, null)
})

test('a waiting pull can be cancelled, and is none that holds its server', async t => {
  const { page, ollama, worker } = await setup(t)
  const free = worker.operations.claim({ ...HERE, model: 'one', kind: 'delete' })
  const id = await start(page, 'one')
  assert.equal(worker.operations.busy(LOCAL_ID), 'the deletion of one')
  await page.ask('operation.cancel', { id })
  await becomes(page, id, 'cancelled')
  free()
  assert.equal(worker.operations.busy(LOCAL_ID), undefined)
  await wait(50)
  assert.deepEqual(pulls(ollama), [])
})

// Restarts

test('pulls that ran when the worker ended are interrupted, and only Resume starts them again', async t => {
  const first = await setup(t, { local: { behavior: { pull: HALF } } })
  await Promise.all(Array.from({ length: 51 }, (_, i) => start(first.page, `model-${i}`)))
  await until(() => pulls(first.ollama).length === 51)
  await first.worker.close()

  const { page, ollama, orca } = await setup(t, { orca: fakeOrca({ data: first.orca.data }) })
  const operations = await page.list('operations')
  assert.equal(operations.length, 51)
  assert.ok(operations.every(({ state, resumable, reason }) => state === 'interrupted' && resumable && /was stopped/.test(reason)))
  await page.server(answers, LOCAL_ID)
  await wait(100)
  assert.deepEqual(pulls(ollama), [])
  const { id, model: name } = operations[7]
  assert.equal((await page.ask('operation.resume', { id })).id, id)
  await becomes(page, id, 'done')
  assert.deepEqual(pulls(ollama), [name])
  assert.equal((await page.ask('operation.resume', { id })).ok, false)
  assert.deepEqual(pulls(ollama), [name])
  await until(() => stored(orca).filter(({ state }) => state === 'interrupted').length === 50)
})

test('a pull whose server points elsewhere now cannot be resumed, also after a change back', async t => {
  const { page } = await setup(t)
  const other = await another(t, { behavior: { pull: HALF } })
  const server = await add(page, { name: 'Box', address: other.url })
  const id = await start(page, 'one', at(server))
  await until(() => pulls(other).length)
  await page.ask('operation.cancel', { id })
  await becomes(page, id, 'cancelled')
  let { dest } = server
  for (const address of ['127.0.0.1:1', other.url]) {
    ({ dest } = await page.ask('server.save', { id: server.id, dest, input: { kind: 'address', name: 'Box', address } }))
    const { resumable, reason } = await find(page, id)
    assert.deepEqual([resumable, reason], [false, 'The address of this server was changed since.'])
    assert.equal((await page.ask('operation.resume', { id })).ok, false)
  }
  assert.equal(pulls(other).length, 1)
})

test('a pull that cannot be saved is not sent', async t => {
  const { page, ollama, orca } = await setup(t)
  const { set } = orca.storage
  const refuse = () => { orca.storage.set = async () => { throw new Error('The disk is full.') } }
  refuse()
  const { ok, error } = await page.ask('model.pull', { ...HERE, model: 'one' })
  assert.deepEqual([ok, error.message], [false, 'This was not started, because Orca could not save it: The disk is full.'])
  assert.equal((await page.list('operations')).length, 0)
  orca.storage.set = set
  ollama.behavior.pull = HALF
  const id = await start(page, 'one')
  await page.ask('operation.cancel', { id })
  await becomes(page, id, 'cancelled')
  const sent = pulls(ollama).length
  await until(() => stored(orca)[0].state === 'cancelled')
  refuse()
  assert.equal((await page.ask('operation.resume', { id })).ok, false)
  assert.equal((await find(page, id)).state, 'cancelled')
  assert.equal(pulls(ollama).length, sent)
})

for (const path of ['/api/tags', '/api/ps']) for (const late of [false, true]) {
  test(`${path} times out ${late ? 'before' : 'after'} a pull that ended has read its list, and the server runs with both models`, async t => {
    const { page, ollama } = await setup(t, { timings: LATE, presentLimit: 60_000, limits: { ...LIMITS, checkMs: 1500 }, local: { models: [model('one')] } })
    await page.server(answers, LOCAL_ID)
    await until(async () => (await page.state()).lists.models.readAt)
    await pullBeside({ far: ollama, path, late, refresh: () => page.ask('refresh', HERE), pull: () => start(page, 'two') })
    await until(async () => (await page.server(() => true, LOCAL_ID)).state === 'running' && (await page.list('models')).length === 2)
  })
}

test('a server that goes silent after a deletion is told, also to a reading that waited for the deletion', async t => {
  const { page, ollama } = await setup(t, { timings: LATE, presentLimit: 60_000, limits: { ...LIMITS, checkMs: 800 }, local: { models: [model('one'), model('two')] } })
  await until(async () => (await page.list('models')).length === 2)
  const { digest } = (await page.list('models')).find(({ name }) => /one/.test(name))
  const held = Promise.withResolvers()
  ollama.behavior['/api/tags'] = { until: held.promise }
  const count = paths(ollama, '/api/tags')
  const deleted = page.ask('model.delete', { ...HERE, server: 'This computer', model: 'one', digest })
  await until(() => paths(ollama, '/api/tags') > count)
  for (const path of ['/api/ps', '/api/version', '/api/tags']) ollama.behavior[path] = { silent: true }
  page.ask('refresh', HERE)
  await wait(50) // it waits for its turn
  held.resolve()
  assert.ok((await deleted).ok)
  const start = performance.now()
  await page.server(({ state }) => state === 'not-answering', LOCAL_ID)
  const took = performance.now() - start
  assert.ok(took < 1200, `${took} ms, so it was asked twice`)
})

test('the reading after a load that fails once says nothing about the server, and the next one has the model', async t => {
  const { page, ollama } = await setup(t, { timings: { ...LATE, memoryMs: 500 }, presentLimit: 60_000, limits: { ...LIMITS, checkMs: 800 }, local: { models: [model('one')] } })
  await until(async () => (await page.list('models')).length === 1)
  await wait(100)
  const held = Promise.withResolvers()
  ollama.behavior['/api/version'] = { until: held.promise, once: true }
  const count = paths(ollama, '/api/version')
  page.ask('refresh', HERE)
  await until(() => paths(ollama, '/api/version') > count) // a check is on its way
  assert.ok((await page.ask('model.load', { ...HERE, model: 'one', keepAlive: null })).id)
  await until(async () => (await page.list('operations')).some(({ state }) => state === 'done'))
  ollama.behavior['/api/ps'] = { silent: true, once: true }
  held.resolve()
  const states = new Set()
  for (const end = performance.now() + 1500; performance.now() < end; await wait(20)) states.add((await page.server(() => true, LOCAL_ID)).state)
  assert.deepEqual([...states], ['running'])
  await until(async () => (await page.list('memory')).length === 1)
})

test('operations are written one after another, each time all of them', async t => {
  const { page, ollama, orca } = await setup(t, { local: { behavior: { pull: HALF } } })
  const writes = hold(orca)
  const both = [start(page, 'one'), start(page, 'two')]
  await until(() => writes.length)
  await wait(50)
  assert.equal(writes.length, 1)
  assert.deepEqual(writes[0].value.operations.map(({ model }) => model), ['one'])
  writes[0].go()
  await until(() => writes.length === 2)
  assert.deepEqual(writes[1].value.operations.map(({ model }) => model), ['two', 'one'])
  assert.deepEqual((await page.list('operations')).map(({ model }) => model), ['one'])
  writes[1].fail()
  await both[0]
  await assert.rejects(both[1])
  writes.free()
  await start(page, 'three')
  assert.deepEqual(stored(orca).map(({ model }) => model), ['three', 'one'])
  await until(() => pulls(ollama).length === 2)
})

test('an end that cannot be saved is shown, with the problem, and is saved with the next write', async t => {
  const { page, ollama, orca, worker } = await setup(t, { local: { behavior: { pull: HALF } } })
  const id = await start(page, 'one')
  const { set } = orca.storage
  orca.storage.set = async () => { throw new Error('The disk is full.') }
  await page.ask('operation.cancel', { id })
  await becomes(page, id, 'cancelled')
  const problem = await until(async () => (await page.state()).problem)
  assert.match(problem, /could not be saved.*The disk is full/)
  assert.equal(stored(orca)[0].state, 'running')
  orca.storage.set = set
  await start(page, 'two')
  assert.deepEqual(stored(orca).map(({ state }) => state), ['running', 'cancelled'])
  assert.equal((await page.state()).problem, null)
  assert.ok(worker && ollama)
})

test('a stored list that cannot be read is kept, and one that Orca does not hand out is not written over', async t => {
  for (const value of [{ v: 2 }, { v: 1, operations: [record(1, { state: 'odd' })] }, { v: 1, operations: [record(1, { model: 5 })] }, 'text']) {
    const orca = kept([])
    orca.data.storage.set('operations', value)
    const { page } = await setup(t, { orca })
    assert.match((await page.state()).problem, /saved downloads could not be read/)
    assert.deepEqual(orca.data.storage.get('operations'), value)
    await start(page, 'one')
    const [[, copy], ...more] = [...orca.data.storage].filter(([key]) => key.startsWith('operations.kept.'))
    assert.deepEqual([copy, more], [value, []])
  }
  const orca = kept([record(1)])
  const { get } = orca.storage
  orca.storage.get = async key => { if (key === 'operations') throw new Error('unavailable'); return get(key) }
  const { page, ollama } = await setup(t, { orca })
  assert.match((await page.state()).problem, /saved downloads could not be read/)
  assert.equal((await page.ask('model.pull', { ...HERE, model: 'one' })).ok, false)
  assert.deepEqual(pulls(ollama), [])
  assert.equal(stored(orca).length, 1)
})

test('a worker that ended does not write over the operations of the next one', async t => {
  const orca = fakeOrca()
  orca.data.storage.set('operations', 'no list')
  const { page, worker } = await setup(t, { orca })
  const { set } = orca.storage
  let go
  orca.storage.set = (key, value) => key.startsWith('operations.kept.') ? new Promise(resolve => { go = () => resolve(set(key, value)) }) : set(key, value)
  const late = page.ask('model.pull', { ...HERE, model: 'late' })
  await until(() => go)
  await worker.close()
  const next = await setup(t, { orca: fakeOrca({ data: orca.data }), local: { behavior: { pull: HALF } } })
  await start(next.page, 'next')
  go()
  assert.equal((await late).ok, false)
  assert.deepEqual(stored(orca).map(({ model }) => model), ['next'])
})

test('what has ended is saved before the worker is gone', async t => {
  const { page, orca, ollama, worker } = await setup(t, { local: { behavior: { pull: HALF } } })
  const [one, late] = [await start(page, 'one'), await start(page, 'late'), await start(page, 'open')]
  const { set } = orca.storage
  let writing = 0
  orca.storage.set = async (key, value) => {
    writing++
    await wait(60)
    await set(key, value)
    writing--
  }
  const two = page.ask('model.pull', { ...HERE, model: 'two' })
  await until(() => writing)
  await page.ask('operation.cancel', { id: one })
  await becomes(page, one, 'cancelled')
  worker.operations.cancel(late)
  await worker.close()
  await two
  assert.equal(writing, 0)
  const states = Object.fromEntries(stored(orca).map(({ model, state }) => [model, state]))
  assert.deepEqual(states, { one: 'cancelled', late: 'cancelled', open: 'running', two: 'running' })
  assert.ok(!pulls(ollama).includes('two'))
})

test('a pull that is cancelled while Resume is being saved stays cancelled when the worker ends', async t => {
  const orca = kept([record(1)])
  const { page, worker } = await setup(t, { orca })
  const { set } = orca.storage
  orca.storage.set = async (key, value) => { await wait(60); await set(key, value) }
  const { id } = (await page.list('operations'))[0]
  const resumed = page.ask('operation.resume', { id })
  await page.ask('operation.cancel', { id })
  const closed = worker.close()
  assert.equal((await page.ask('operation.clearEnded')).ok, false, 'nothing is accepted any more')
  await closed
  await resumed
  assert.equal(stored(orca)[0].state, 'cancelled')
})

test('a worker that ends while the models are read after a pull leaves no request, and the pull is done', async t => {
  const { page, orca, ollama, worker } = await setup(t, { timings: { ...FAST, memoryMs: LONG, checkMs: LONG } })
  await until(async () => (await page.state()).lists.models.readAt)
  ollama.behavior.pull = () => { ollama.behavior['/api/tags'] = { silent: true }; return [{ status: 'success' }] }
  const asked = paths(ollama, '/api/tags')
  await start(page, 'one')
  await until(() => paths(ollama, '/api/tags') > asked)
  await worker.close()
  await until(() => ollama.sockets.size === 0)
  assert.deepEqual(stored(orca).map(({ state }) => state), ['done'])
})

test('a second request for a pull hears whether the first could be saved', async t => {
  const { page, orca, ollama } = await setup(t)
  const waiting = hold(orca)
  const both = [page.ask('model.pull', { ...HERE, model: 'one' }), page.ask('model.pull', { ...HERE, model: 'One:latest' })]
  await until(() => waiting.length)
  waiting[0].fail()
  for (const { ok, error } of await Promise.all(both)) assert.deepEqual([ok, /^This was not started/.test(error?.message)], [false, true])
  assert.deepEqual(pulls(ollama), [])
})

test('a pull that is just being resumed is neither dismissed nor cleared', async t => {
  const orca = kept([record(1, { state: 'cancelled' }), record(2, { state: 'done' })])
  const { page } = await setup(t, { orca, local: { behavior: { pull: HALF } } })
  const waiting = hold(orca)
  const resumed = page.ask('operation.resume', { id: 'id-1' })
  await until(() => waiting.length)
  assert.equal((await page.ask('operation.dismiss', { id: 'id-1' })).error?.field, 'busy')
  assert.ok((await page.ask('operation.clearEnded')).ok)
  assert.deepEqual((await page.list('operations')).map(({ id }) => id), ['id-1'])
  waiting.free()
  assert.ok((await resumed).ok)
  await until(() => stored(orca).length === 1)
  assert.deepEqual((await page.list('operations')).map(({ id, state }) => [id, state]), [['id-1', 'running']])
})

test('an end that cannot be saved is named also beside an earlier problem', async t => {
  const orca = fakeOrca()
  orca.data.storage.set('operations', 'no list')
  const { page } = await setup(t, { orca, local: { behavior: { pull: HALF } } })
  const id = await start(page, 'one')
  orca.storage.set = async () => { throw new Error('The disk is full.') }
  await page.ask('operation.cancel', { id })
  await until(async () => /The disk is full.*could not be read/.test((await page.state()).problem))
})

// The list

test('the newest 50 that ended are kept, and every one that was interrupted', async t => {
  const orca = kept([...Array.from({ length: 50 }, (_, i) => record(i, { state: 'done' })), ...Array.from({ length: 60 }, (_, i) => record(100 + i))])
  const { page } = await setup(t, { orca })
  const id = await start(page, 'new')
  await becomes(page, id, 'done')
  const operations = await page.list('operations')
  assert.equal(operations.filter(({ state }) => state === 'interrupted').length, 60)
  const ended = operations.filter(({ state }) => state === 'done').map(({ id }) => id)
  assert.equal(ended.length, 50)
  assert.ok(ended.includes(id) && !ended.includes('id-0') && ended.includes('id-1'))
})

test('only what is saved is written, and what a load pushes out of the list stays out', async t => {
  const orca = kept(Array.from({ length: 50 }, (_, i) => record(i + 1, { state: 'done' })))
  const { page, worker } = await setup(t, { orca, local: { models: [model('one')] }, timings: SLOW })
  await shown(page, 1)
  const writes = hold(orca)
  const id = await load(page, 'one')
  await becomes(page, id, 'done')
  await until(() => writes.length)
  assert.equal((await page.list('operations')).length, 50)
  writes.free()
  await until(() => stored(orca).length === 49)
  orca.storage.set = async () => { throw new Error('The disk is full.') }
  await page.ask('operation.dismiss', { id })
  await wait(50)
  assert.equal((await page.list('operations')).length, 49)
  assert.equal(worker.operations.problem(), null)
})

test('Clear ended leaves what runs or was interrupted, and Dismiss sends nothing', async t => {
  const orca = kept([record(1, { state: 'done' }), record(2, { state: 'failed' }), record(3, { state: 'cancelled' }), record(4), record(5)])
  const { page, ollama } = await setup(t, { orca, local: { behavior: { pull: HALF } } })
  const id = await start(page, 'new')
  assert.ok((await page.ask('operation.clearEnded', {})).ok)
  assert.deepEqual((await page.list('operations')).map(({ id }) => id), [id, 'id-4', 'id-5'])
  assert.ok((await page.ask('operation.dismiss', { id: 'id-4' })).ok)
  assert.ok((await page.ask('operation.dismiss', { id: 'id-4' })).ok)
  const refused = await page.ask('operation.dismiss', { id })
  assert.match(refused.error.message, /still running/)
  assert.deepEqual((await page.list('operations')).map(({ id }) => id), [id, 'id-5'])
  await until(() => stored(orca).length === 2 && pulls(ollama).length)
  await wait(50)
  assert.equal(pulls(ollama).length, 1)
  assert.equal((await page.ask('operation.resume', { id: 'id-4' })).error.message, 'This is not in the list any more.')
})

test('with a server its operations go, also when that could not be saved at once', async t => {
  const { page, orca, worker } = await setup(t)
  const other = await another(t, { behavior: { pull: [] } })
  const server = await add(page, { name: 'Box', address: other.url })
  await becomes(page, await start(page, 'here'), 'done')
  await becomes(page, await start(page, 'there', at(server)), 'interrupted')
  await until(() => stored(orca).every(({ state }) => state !== 'running'))
  const { set } = orca.storage
  orca.storage.set = async (key, value) => { if (key === 'operations') throw new Error('The disk is full.'); return set(key, value) }
  assert.ok((await page.ask('server.remove', at(server))).ok)
  assert.deepEqual((await page.list('operations')).map(({ model }) => model), ['here'])
  assert.equal(stored(orca).length, 2)
  await worker.close()

  const second = fakeOrca({ data: orca.data })
  const servers = orca.data.storage.get('servers')
  orca.data.storage.set('servers', 'no list')
  const broken = await setup(t, { orca: second })
  assert.equal((await broken.page.list('operations')).length, 2, 'without a list of servers nothing is removed')
  await broken.worker.close()
  orca.data.storage.set('servers', servers)
  const whole = await setup(t, { orca: fakeOrca({ data: orca.data }) })
  assert.deepEqual((await whole.page.list('operations')).map(({ model }) => model), ['here'])
  await until(() => stored(orca).length === 1)
})

test('500 interrupted pulls with long reasons arrive complete', async t => {
  const reason = '€'.repeat(2000)
  const { page } = await setup(t, { orca: kept(Array.from({ length: 500 }, (_, i) => record(i, { reason }))) })
  const operations = await page.list('operations')
  assert.equal(new Set(operations.map(({ id }) => id)).size, 500)
  assert.ok(operations.every(operation => operation.reason === reason))
})

test('a server that repeats the token leaves it nowhere', async t => {
  const { page, orca } = await setup(t)
  const other = await another(t, { tls: authority.issue({ ip: ['127.0.0.1'] }), token: TOKEN, behavior: { pull: [{ status: `pulling with ${TOKEN}` }, 100, { error: `Bearer ${TOKEN} is not allowed` }] } })
  const server = await add(page, { address: other.url }, { token: TOKEN })
  const id = await start(page, 'one', at(server))
  await until(async () => /pulling with/.test((await progress(page, id))?.status))
  assert.equal((await progress(page, id)).status, 'pulling with [token]')
  assert.equal((await becomes(page, id, 'failed')).reason, 'Bearer [token] is not allowed')
  await until(() => stored(orca)[0].state === 'failed')
  assert.ok(!JSON.stringify([[...orca.data.storage], await page.state(), await page.list('operations'), orca.log.lines, orca.notifications]).includes(TOKEN))
})

// Update and Delete

const SLOW = { ...FAST, memoryMs: LONG, checkMs: LONG } // the list on the page stays as it was read first
const digest = name => model(name).digest
const change = async (page, name, request, more) => page.ask(`model.${request}`, { ...HERE, model: name, ...request === 'delete' && { server: 'This computer' }, ...more })
const deletions = ollama => ollama.requests.filter(({ path }) => path === '/api/delete').map(({ body }) => body.model)
const listed = async page => (await page.list('models')).map(({ name, size, digest }) => ({ name, size, digest }))
const shown = (page, count) => until(async () => (await page.state()).lists.models.count === count && (await page.state()).lists.models.readAt)

test('an update says whether the model changed, by what the server reports directly before and after', async t => {
  const { page, ollama } = await setup(t, { local: { models: [model('gemma3', { digest: 'sha256:a' })] }, timings: SLOW })
  await shown(page, 1)
  const pulled = to => { ollama.behavior.pull = () => { ollama.models[0] = model('gemma3', to); return [{ status: 'success' }] } }
  // The page still shows `a`. What it shows never counts.
  for (const [before, after, result] of [['b', 'b', 'current'], ['b', 'c', 'updated'], ['b', 'a', 'updated']]) {
    ollama.models[0] = model('gemma3', { digest: `sha256:${before}` })
    pulled({ digest: `sha256:${after}`, size: 77, modified_at: '2026-05-05T05:05:05Z' })
    const from = ollama.requests.length
    const { id } = await change(page, 'Gemma3:latest', 'update')
    const done = await becomes(page, id, 'done')
    assert.deepEqual([done.kind, done.result, done.reason], ['update', result, null])
    const sent = ollama.requests.slice(from)
    assert.deepEqual(sent.map(({ path }) => path), ['/api/tags', '/api/pull', '/api/tags'])
    assert.equal(new Set(sent.map(({ port }) => port)).size, 1)
    assert.deepEqual(await listed(page), [{ name: 'gemma3', size: 77, digest: `sha256:${after}` }])
  }
})

test('an update does not join a pull, which compares nothing, but a pull joins an update', async t => {
  const { page, ollama } = await setup(t, { local: { models: [model('one')], behavior: { pull: HALF } }, timings: SLOW })
  await shown(page, 1)
  const pulled = await start(page, 'one')
  await until(() => pulls(ollama).length)
  assert.equal((await change(page, 'one', 'update')).error?.message, 'This has to wait for the pull of one.')
  await page.ask('operation.cancel', { id: pulled })
  await becomes(page, pulled, 'cancelled')
  const { id } = await change(page, 'one', 'update')
  assert.equal(await start(page, 'one'), id)
  await until(() => pulls(ollama).length === 2)
})

test('an update that cannot be compared says so', async t => {
  const { page, ollama, orca } = await setup(t, { local: { models: [model('gemma3')] }, timings: SLOW })
  await shown(page, 1)
  const broken = { status: 500 }
  const nameless = { body: { models: [model('gemma3', { digest: undefined })] } }
  for (const [before, after] of [[broken], [undefined, broken], [nameless], [undefined, nameless]]) {
    ollama.behavior['/api/tags'] = before
    ollama.behavior.pull = () => { ollama.behavior['/api/tags'] = after; return [{ status: 'success' }] }
    const { id } = await change(page, 'gemma3', 'update')
    assert.equal((await becomes(page, id, 'done')).result, 'unknown')
  }
  assert.deepEqual(stored(orca).map(({ result }) => result), Array(4).fill('unknown'))
})

const readAfterPull = ollama => until(() => {
  const at = ollama.requests.findIndex(({ path }) => path === '/api/pull')
  return at >= 0 && ollama.requests.slice(at).some(({ path }) => path === '/api/tags')
})

test('what an update brought is told by the first answer after it, whatever changes later', async t => {
  const { page, ollama } = await setup(t, { local: { models: [model('one'), model('two')] }, timings: SLOW })
  await shown(page, 2)
  const held = Promise.withResolvers()
  const [old, other] = ollama.models
  const next = { ...old, digest: digest('next') }
  ollama.behavior.pull = () => {
    ollama.behavior['/api/tags'] = { until: held.promise, body: { models: [next, other] } }
    return [{ status: 'success' }]
  }
  const { id } = await change(page, 'one', 'update')
  await readAfterPull(ollama)
  delete ollama.behavior['/api/tags']
  assert.ok((await change(page, 'two', 'delete', { digest: digest('two') })).ok) // so the held answer is no longer the newest
  held.resolve()
  assert.equal((await becomes(page, id, 'done')).result, 'updated')
  assert.deepEqual((await listed(page)).map(({ name }) => name), ['one'])
})

test('Cancel after the last word of the server ends the wait for the list', async t => {
  const { page, ollama } = await setup(t, { local: { models: [model('one')] }, timings: SLOW })
  await shown(page, 1)
  const held = Promise.withResolvers()
  ollama.behavior.pull = () => {
    ollama.behavior['/api/tags'] = { until: held.promise }
    return [{ status: 'success' }]
  }
  const id = await start(page, 'two')
  await readAfterPull(ollama)
  await page.ask('operation.cancel', { id })
  assert.equal((await becomes(page, id, 'done')).result, undefined)
  held.resolve()
  await until(async () => (await listed(page)).length === 2)
})

test('an update that is cancelled while the server is read before it sends no pull', async t => {
  const { page, ollama } = await setup(t, { local: { models: [model('gemma3')] }, timings: SLOW })
  await shown(page, 1)
  ollama.behavior['/api/tags'] = { silent: true }
  const asked = paths(ollama, '/api/tags')
  const { id } = await change(page, 'gemma3', 'update')
  await until(() => paths(ollama, '/api/tags') > asked)
  await page.ask('operation.cancel', { id })
  await becomes(page, id, 'cancelled')
  assert.deepEqual(pulls(ollama), [])
})

test('a model is deleted when its name still stands for the one that was confirmed, and leaves the list at once', async t => {
  const { page, ollama } = await setup(t, { local: { models: [model('one', { size: 5 }), model('two', { size: 7 })] }, timings: SLOW })
  await shown(page, 2)
  const held = Promise.withResolvers()
  ollama.behavior['/api/delete'] = { until: held.promise }
  const deleted = change(page, 'one', 'delete', { digest: digest('one') })
  await until(() => deletions(ollama).length)
  const before = ollama.requests.length
  held.resolve()
  assert.deepEqual(await deleted, { ok: true, changed: null })
  await wait(100)
  assert.equal(ollama.requests.length, before, 'nothing more is asked, also without a panel')
  assert.deepEqual(deletions(ollama), ['one'])
  const { count, total, size } = (await page.state()).lists.models
  assert.deepEqual([count, total, size], [1, 1, 7])
  assert.deepEqual((await listed(page)).map(({ name }) => name), ['two'])
})

test('nothing comes between the look at a model and its deletion', async t => {
  const { page, ollama } = await setup(t, { local: { models: [model('one'), model('two')] }, timings: SLOW })
  await shown(page, 2)
  const held = Promise.withResolvers()
  const from = ollama.requests.length
  ollama.behavior['/api/tags'] = { until: held.promise }
  ollama.behavior['/api/show'] = { silent: true }
  const deleted = change(page, 'one', 'delete', { digest: digest('one') })
  await until(() => ollama.requests.length > from)
  const details = change(page, 'two', 'show')
  await wait(50)
  held.resolve()
  assert.ok((await deleted).ok)
  assert.deepEqual(deletions(ollama), ['one'])
  await until(() => ollama.requests.at(-1).path === '/api/show')
  for (const socket of ollama.sockets) socket.destroy()
  await details
})

test('a deletion takes only its own model from the list, whatever arrived meanwhile', async t => {
  const { page, ollama } = await setup(t, { local: { models: [model('one'), model('two')] }, timings: SLOW })
  await shown(page, 2)
  const held = Promise.withResolvers()
  ollama.behavior['/api/delete'] = { until: held.promise }
  const deleted = change(page, 'one', 'delete', { digest: digest('one') })
  await until(() => deletions(ollama).length)
  await becomes(page, await start(page, 'three'), 'done')
  assert.deepEqual((await listed(page)).map(({ name }) => name), ['one', 'two', 'three'])
  held.resolve()
  assert.ok((await deleted).ok)
  assert.deepEqual((await listed(page)).map(({ name }) => name), ['two', 'three'])
  const { stale, total, size } = (await page.state()).lists.models
  assert.deepEqual([stale, total, size], [false, 2, 2_000_000])
})

test('a deleted model is gone from the list by each of its names', async t => {
  const { page, ollama } = await setup(t, { local: { models: [model('one'), model('two')] }, timings: SLOW })
  await shown(page, 2)
  const held = Promise.withResolvers()
  ollama.behavior['/api/delete'] = { until: held.promise }
  const deleted = change(page, 'one', 'delete', { digest: digest('one') })
  await until(() => deletions(ollama).length)
  ollama.models[0].name = 'one:latest'
  await becomes(page, await start(page, 'three'), 'done')
  assert.deepEqual((await listed(page)).map(({ name }) => name), ['one:latest', 'two', 'three'])
  held.resolve()
  assert.ok((await deleted).ok)
  assert.deepEqual((await listed(page)).map(({ name }) => name), ['two', 'three'])
})

test('after a deletion a list that is not whole is read again', async t => {
  const { page } = await setup(t, { local: { models: Array.from({ length: 2001 }, (_, i) => model(`m${i}`)) }, timings: SLOW })
  await shown(page, 2000)
  assert.ok((await change(page, 'm0', 'delete', { digest: digest('m0') })).ok)
  const { count, total, note } = await until(async () => {
    const { models } = (await page.state()).lists
    return !models.stale && models
  })
  assert.deepEqual([count, total, note], [2000, 2000, null])
})

test('a deleted model leaves a list that is not whole at once, also when the list cannot be read again', async t => {
  const { page, ollama } = await setup(t, { local: { models: Array.from({ length: 2001 }, (_, i) => model(`m${i}`)) }, timings: SLOW })
  await shown(page, 2000)
  const held = Promise.withResolvers()
  ollama.behavior['/api/delete'] = { until: held.promise }
  const deleted = change(page, 'm0', 'delete', { digest: digest('m0') })
  await until(() => deletions(ollama).length)
  ollama.behavior['/api/tags'] = { status: 500 }
  held.resolve()
  assert.ok((await deleted).ok)
  const { count, total, stale } = await until(async () => {
    const { models } = (await page.state()).lists
    return models.count === 1999 && models
  })
  assert.deepEqual([count, total, stale], [1999, 2000, true])
  assert.ok(!(await page.list('models')).some(({ name }) => name === 'm0'))
})

test('until a list that is not whole is read again, it says nothing that a deletion made wrong', async t => {
  for (const moved of [false, true]) { // it can be one of those that are left out by now
    const { page, ollama } = await setup(t, { local: { models: Array.from({ length: 2001 }, (_, i) => model(`m${i}`)) }, timings: SLOW })
    await shown(page, 2000)
    const held = Promise.withResolvers(), late = Promise.withResolvers()
    t.after(late.resolve)
    ollama.behavior['/api/delete'] = { until: held.promise }
    if (moved) await page.ask('refresh', { serverId: 'local', dest: 'local', ...ollama.models.push(ollama.models.shift()) && {} })
    const deleted = change(page, 'm0', 'delete', { digest: digest('m0') })
    await until(() => deletions(ollama).length)
    ollama.behavior['/api/tags'] = { until: late.promise }
    held.resolve()
    assert.ok((await deleted).ok)
    const { count, total, stale, note } = (await page.state()).lists.models
    assert.deepEqual([count, total, stale, note], [moved ? 2000 : 1999, 2000, true, null])
  }
})

test('the size of a list from which the last model is deleted is known', async t => {
  const { page } = await setup(t, { local: { models: [model('one')] }, timings: SLOW })
  await shown(page, 1)
  assert.ok((await change(page, 'one', 'delete', { digest: digest('one') })).ok)
  const { total, size, stale } = (await page.state()).lists.models
  assert.deepEqual([total, size, stale], [0, 0, false])
})

test('a deletion that had to wait shows what it found, also when it refuses', async t => {
  const { page, ollama } = await setup(t, { local: { models: [model('one'), model('two')] }, timings: SLOW })
  await shown(page, 2)
  const held = Promise.withResolvers()
  ollama.behavior['/api/delete'] = { until: held.promise }
  const first = change(page, 'one', 'delete', { digest: digest('one') })
  await until(() => deletions(ollama).length)
  const second = change(page, 'two', 'delete', { digest: digest('two') })
  await wait(30)
  ollama.models.splice(1, 1) // by somebody else
  held.resolve()
  assert.ok((await first).ok)
  assert.match((await second).error.message, /no longer installed/)
  assert.deepEqual(await listed(page), [])
})

test('after the last operation nobody asks the server any more while the panel is closed', async t => {
  const { worker, ollama } = await setup(t, { page: false, local: { models: [model('one')] } })
  const quiet = async () => {
    await until(() => worker.operations.running() === 0)
    const { length } = ollama.requests
    await wait(100)
    assert.deepEqual(ollama.requests.slice(length).map(({ path }) => path), [])
  }
  await worker.operations.load({ ...HERE, model: 'one', keepAlive: null })
  await quiet()
  assert.equal(paths(ollama, '/api/ps'), 0)
  ollama.behavior['/api/tags'] = { status: 500 }
  await worker.operations.pull({ ...HERE, model: 'two' })
  await quiet()
  assert.equal(paths(ollama, '/api/tags'), 1)
})

test('a name as long as names can be is the same model in both lists', async t => {
  const name = 'a'.repeat(2000)
  const { page } = await setup(t, { local: { models: [model(name)], behavior: { '/api/generate': { silent: true } } }, timings: SLOW })
  await shown(page, 1)
  assert.ok((await change(page, name, 'load', { keepAlive: null })).ok)
  assert.equal((await page.list('models'))[0].is, (await page.list('operations'))[0].is)
})

test('two long names that differ only at the end are two models', async t => {
  const [one, two] = ['1', '2'].map(tag => `${'a'.repeat(1990)}:${tag}`)
  const { page } = await setup(t, { local: { models: [model(one), model(two)].map((m, i) => ({ ...m, digest: digest(String(i)) })) }, timings: SLOW })
  await shown(page, 2)
  assert.equal(new Set((await page.list('models')).map(({ is }) => is)).size, 2)
  assert.ok((await change(page, two, 'delete', { digest: digest('1') })).ok)
  assert.deepEqual((await page.list('models')).map(({ name }) => name), [one])
})

test('a list that was read while a model was deleted does not bring it back', async t => {
  const { page, ollama } = await setup(t, { local: { models: [model('one'), model('two')] }, timings: SLOW })
  await shown(page, 2)
  const [deleting, reading] = [Promise.withResolvers(), Promise.withResolvers()]
  ollama.behavior['/api/delete'] = { until: deleting.promise }
  const deleted = change(page, 'one', 'delete', { digest: digest('one') })
  await until(() => deletions(ollama).length)
  ollama.behavior.pull = () => {
    ollama.behavior['/api/tags'] = { until: reading.promise, body: { models: ['one', 'two', 'three'].map(name => model(name)) } }
    return [{ status: 'success' }]
  }
  const id = await start(page, 'three')
  await readAfterPull(ollama)
  delete ollama.behavior['/api/tags']
  deleting.resolve()
  assert.ok((await deleted).ok)
  reading.resolve()
  await becomes(page, id, 'done')
  await until(async () => String((await listed(page)).map(({ name }) => name)) === 'two,three')
})

test('deletions on one server come one after another, over the connection that is there', async t => {
  const { page, ollama } = await setup(t, { local: { models: [model('one'), model('two')] }, timings: SLOW })
  await shown(page, 2)
  const from = ollama.requests.length
  const { connections } = ollama.stats
  const both = ['one', 'two'].map(name => change(page, name, 'delete', { digest: digest(name) }))
  assert.ok((await Promise.all(both)).every(({ ok }) => ok))
  assert.deepEqual(ollama.requests.slice(from).map(({ path }) => path), ['/api/tags', '/api/delete', '/api/tags', '/api/delete'])
  assert.equal(ollama.stats.connections, connections)
  assert.deepEqual(await listed(page), [])
})

test('nothing is deleted when the model changed, is gone, or cannot be told', async t => {
  const { page, ollama } = await setup(t, { local: { models: [model('one', { size: 5 })] }, timings: SLOW })
  await shown(page, 1)
  const now = model('one', { digest: 'sha256:new', size: 9 })
  ollama.models[0] = now
  // Without a digest nothing was confirmed, so that the answer is what there is to confirm.
  for (const old of [digest('one'), null]) {
    assert.deepEqual(await change(page, 'one', 'delete', { digest: old }), { ok: true, changed: { dest: HERE.dest, server: 'This computer', moved: false, digest: 'sha256:new', size: 9, remote: false } })
  }
  assert.equal((await listed(page))[0].size, 9)
  const refused = async (rule, pattern) => {
    ollama.behavior['/api/tags'] = rule
    const { ok, error } = await change(page, 'one', 'delete', { digest: now.digest })
    assert.equal(ok, false)
    assert.match(error.message, pattern)
  }
  await refused({ body: { models: [model('one', { digest: undefined })] } }, /^Nothing was deleted, because the server does not say which model/)
  await refused({ body: { models: [model('other')] } }, /^This model is no longer installed/)
  await refused({ status: 500, body: { error: 'the disk is gone' } }, /the disk is gone/)
  await ollama.close()
  await refused(undefined, /./)
  assert.deepEqual(deletions(ollama), [])
})

test('a model that is worked on is not deleted, whatever it is called', async t => {
  const { page, ollama, worker } = await setup(t, { local: { models: [model('one')], behavior: { pull: HALF } }, timings: SLOW })
  await shown(page, 1)
  const refused = async () => (await change(page, 'one', 'delete', { digest: digest('one') })).error?.message
  for (const [request, name] of [['pull', 'the pull'], ['update', 'the update']]) {
    const { id } = await change(page, 'library/One:latest', request) // after the confirmation was opened
    assert.equal(await refused(), `This has to wait for ${name} of library/One:latest.`)
    await page.ask('operation.cancel', { id })
    await becomes(page, id, 'cancelled')
  }
  const free = worker.operations.claim({ ...HERE, model: 'ONE', kind: 'load' })
  assert.equal(await refused(), 'This has to wait for the loading of ONE.')
  free()
  assert.deepEqual(deletions(ollama), [])
  assert.equal(await refused(), undefined)
  assert.deepEqual(deletions(ollama), ['one'])
})

test('a pull during a deletion is sent after it, also when the deletion failed', async t => {
  const { page, ollama } = await setup(t, { local: { models: [model('one')] }, timings: SLOW })
  await shown(page, 1)
  for (const status of [undefined, 500]) {
    const held = Promise.withResolvers()
    const from = ollama.requests.length
    ollama.behavior['/api/delete'] = { until: held.promise, status }
    const deleted = change(page, 'one', 'delete', { digest: digest('one') })
    await until(() => ollama.requests.slice(from).some(({ path }) => path === '/api/delete'))
    const id = await start(page, 'one')
    await until(async () => (await progress(page, id))?.status === 'Waiting for the deletion of one to end.')
    await wait(50)
    assert.equal(ollama.requests.slice(from).some(({ path }) => path === '/api/pull'), false)
    ollama.behavior.pull = [300, { status: 'success' }]
    held.resolve()
    assert.equal((await deleted).ok, !status)
    await until(async () => (await progress(page, id))?.status === null) // it waits for the server now
    await becomes(page, id, 'done')
    assert.deepEqual((await listed(page)).map(({ name }) => name), ['one'])
  }
})

test('a changed server gets no deletion, and neither does the one before it', async t => {
  const { page, ollama, worker } = await setup(t, { timings: SLOW })
  const [first, second] = [await another(t, { models: [model('one')] }), await another(t, { models: [model('one')] })]
  const server = await add(page, { name: 'Box', address: first.url })
  await worker.servers.save({ ...at(server), id: server.id, input: { kind: 'address', name: 'Box', address: second.url } })
  const now = worker.servers.list().find(({ id }) => id === server.id)
  await page.server(({ installed }) => installed === 1, server.id)
  const sent = [first, second].map(({ requests }) => requests.length)
  assert.equal((await page.ask('model.delete', { ...at(server), server: 'Box', model: 'two', digest: digest('two') })).error?.field, 'dest')
  const { ok, changed } = await page.ask('model.delete', { ...at(server), server: 'Box', model: 'one', digest: digest('one') })
  assert.deepEqual([first, second].map(({ requests }) => requests.length), sent)
  assert.deepEqual([ok, changed?.moved, changed?.dest, changed?.server, changed?.digest], [true, true, now.dest, 'Box', digest('one')])
  assert.deepEqual([...deletions(first), ...deletions(second), ...deletions(ollama)], [])
  assert.equal((await page.ask('model.delete', { serverId: 'gone', dest: 'gone', model: 'one', digest: digest('one') })).error?.field, 'dest')

  // The name counts, too: another server can have it by now.
  const renamed = await page.ask('model.delete', { ...at(now), server: 'Other box', model: 'one', digest: digest('one') })
  assert.deepEqual([renamed.changed?.moved, renamed.changed?.server, deletions(second)], [true, 'Box', []])

  // While a deletion runs, the server stays as it is.
  const held = Promise.withResolvers()
  second.behavior['/api/delete'] = { until: held.promise }
  const deleted = page.ask('model.delete', { ...at(now), server: 'Box', model: 'one', digest: digest('one') })
  await until(() => deletions(second).length)
  const saved = await page.ask('server.save', { id: now.id, dest: now.dest, input: { kind: 'address', name: 'Box', address: first.url } })
  assert.equal(saved.error?.message, 'This has to wait for the deletion of one.')
  held.resolve()
  assert.ok((await deleted).ok)
})

test('a deletion that waits is not sent after the last panel closed, also when it is opened again meanwhile', async t => {
  for (const waits of ['the list', 'the connection']) {
    const { page, ollama, worker, open } = await setup(t, { local: { models: [model('one')] }, timings: SLOW })
    await shown(page, 1)
    const held = Promise.withResolvers()
    const { length } = ollama.requests
    let asked
    if (waits === 'the list') ollama.behavior['/api/tags'] = { until: held.promise }
    else {
      const { clientFor } = worker.state
      worker.state.clientFor = async (...at) => { asked = true; await held.promise; return clientFor(...at) }
    }
    const deleted = change(page, 'one', 'delete', { digest: digest('one') }).catch(() => ({ ok: false }))
    await until(() => asked || ollama.requests.length > length)
    page.close()
    await until(() => !worker.state.pages())
    open()
    held.resolve()
    assert.equal((await deleted).ok, false)
    await wait(200)
    assert.deepEqual(deletions(ollama), [], waits)
  }
})

test('a window that opens later does not make the last word of a closed one count for longer', async t => {
  const { page, ollama, open } = await setup(t, { local: { models: [model('one')] }, timings: { ...LATE, sureMs: 200 } })
  await shown(page, 1)
  const held = Promise.withResolvers()
  const { length } = ollama.requests
  ollama.behavior['/api/tags'] = { until: held.promise }
  const deleted = change(page, 'one', 'delete', { digest: digest('one') })
  await until(() => ollama.requests.length > length)
  page.close()
  await wait(300)
  open()
  held.resolve()
  assert.equal((await deleted).ok, false)
  assert.deepEqual(deletions(ollama), [])
})

test('a deletion whose list arrives when the panel was just closed is not sent, also when it is opened again at once', async t => {
  for (const again of ['no', 'in the same window', 'in another window']) {
    const { page, ollama, open } = await setup(t, { local: { models: [model('one')] }, timings: LATE })
    await shown(page, 1)
    const held = Promise.withResolvers()
    const { length } = ollama.requests
    ollama.behavior['/api/tags'] = { until: held.promise }
    const deleted = change(page, 'one', 'delete', { digest: digest('one') }).catch(() => ({ ok: false }))
    await until(() => ollama.requests.length > length)
    page.close()
    if (again !== 'no') open(undefined, again === 'in another window' ? undefined : page.panel)
    held.resolve()
    assert.equal((await deleted).ok, false)
    await wait(50)
    assert.deepEqual(deletions(ollama), [], again)
  }
})

test('a pull waits for a deletion that was sent, also after the panel closed', async t => {
  const { page, ollama } = await setup(t, { local: { models: [model('one')], behavior: { pull: [{ status: 'success' }] } }, timings: SLOW })
  await shown(page, 1)
  const held = Promise.withResolvers()
  ollama.behavior['/api/delete'] = { until: held.promise }
  change(page, 'one', 'delete', { digest: digest('one') }).catch(() => {})
  await until(() => deletions(ollama).length)
  await start(page, 'one')
  page.close()
  await wait(200)
  assert.deepEqual(pulls(ollama), [])
  held.resolve()
  await until(() => pulls(ollama).length)
})

test('a pull or a load is refused when the name that its form showed is no longer the one of its server', async t => {
  const { page, ollama } = await setup(t, { local: { models: [model('one')] } })
  for (const [request, more] of [['pull', {}], ['load', { keepAlive: '5m' }]]) {
    assert.equal((await change(page, 'one', request, { ...more, server: 'Other' })).error?.field, 'dest')
  }
  assert.deepEqual(pulls(ollama), [])
  assert.ok((await change(page, 'one', 'pull', { server: 'This computer' })).ok)
})

test('after a deletion whose answer never came the list is out of date until it is read again', async t => {
  const { page, ollama } = await setup(t, { local: { models: [model('one'), model('two')] }, timings: SLOW })
  await shown(page, 2)
  const held = Promise.withResolvers()
  ollama.behavior['/api/delete'] = { until: held.promise }
  const deleted = change(page, 'one', 'delete', { digest: digest('one') })
  await until(() => deletions(ollama).length)
  const waiting = await start(page, 'one')
  ollama.models.shift()
  for (const socket of ollama.sockets) socket.destroy()
  assert.equal((await deleted).ok, false)
  // The server can still be at it, so it would delete what a pull brings now.
  assert.match((await becomes(page, waiting, 'interrupted')).reason, /did not say whether the deletion of this model has ended/)
  assert.deepEqual(pulls(ollama), [])
  assert.equal((await page.state()).lists.models.stale, true)
  await page.ask('refresh', HERE)
  assert.deepEqual((await listed(page)).map(({ name }) => name), ['two'])
  held.resolve()
})

// Load and Unload

const memory = async page => (await page.list('memory')).map(({ name }) => name)
const inMemory = (page, ...names) => until(async () => String(await memory(page)) === String(names))
const load = async (page, name, keepAlive = null) => {
  const answer = await change(page, name, 'load', { keepAlive })
  assert.ok(answer.ok, JSON.stringify(answer.error))
  return answer.id
}
const loads = (ollama, path = '/api/generate') => ollama.requests.filter(request => request.path === path).map(({ body }) => body)

test('a model is loaded for the time that was chosen, and is in memory at once', async t => {
  const { page, ollama, orca } = await setup(t, { local: { models: [model('one')] }, timings: SLOW })
  await shown(page, 1)
  let last
  for (const [keepAlive, minutes, sent] of [['1h', 60], ['30m', 30], ['5m', 5], [null, 5, {}], [-1, null]]) {
    const id = await load(page, 'one', keepAlive)
    const { state, result, resumable } = await becomes(page, id, 'done')
    assert.deepEqual([state, result, resumable], ['done', 'loaded', false])
    assert.deepEqual(loads(ollama).at(-1), { model: 'one', stream: false, ...sent ?? { keep_alive: keepAlive } })
    const [{ name, expires }] = await until(async () => {
      const [first] = await page.list('memory')
      return first && first.expires !== last && [first]
    })
    last = expires
    assert.equal(name, 'one')
    if (minutes === null) assert.equal(expires, null)
    else assert.ok(Math.abs(Date.parse(expires) - Date.now() - minutes * 60_000) < 5000)
  }
  assert.equal(orca.data.storage.has('operations'), false)
  for (const more of [{ keepAlive: '2h' }, {}, { keepAlive: 0 }]) assert.equal((await change(page, 'one', 'load', more)).error?.field, 'keepAlive')
  assert.equal(loads(ollama).length, 5)
})

test('a model that only computes embeddings is loaded like any other', async t => {
  const { page, ollama } = await setup(t, { local: { models: [model('embed', { embedding: true })] }, timings: SLOW })
  await shown(page, 1)
  await becomes(page, await load(page, 'embed', '30m'), 'done')
  assert.deepEqual(loads(ollama, '/api/embed'), [{ model: 'embed', keep_alive: '30m', input: [] }])
  await inMemory(page, 'embed')
})

test('a load that does not fit has failed, with the words of the server', async t => {
  const error = 'model requires more system memory (8.0 GiB) than is available (4.0 GiB)'
  const { page } = await setup(t, { local: { models: [model('one')], behavior: { '/api/generate': { status: 500, body: { error } } } }, timings: SLOW })
  await shown(page, 1)
  const { reason, resumable } = await becomes(page, await load(page, 'one'), 'failed')
  assert.deepEqual([reason, resumable], [error, false])
  assert.deepEqual(await memory(page), [])
})

test('Unload takes a model out of memory and leaves it installed', async t => {
  const { page, ollama } = await setup(t, { local: { models: [model('one'), model('two')] }, timings: SLOW })
  await shown(page, 2)
  for (const name of ['one', 'two']) await becomes(page, await load(page, name), 'done')
  assert.deepEqual(await change(page, 'one', 'unload'), { ok: true })
  assert.deepEqual(loads(ollama).at(-1), { model: 'one', keep_alive: 0, stream: false })
  await inMemory(page, 'two')
  assert.deepEqual((await listed(page)).map(({ name }) => name), ['one', 'two'])
  assert.equal((await page.list('operations')).length, 2)
  ollama.behavior['/api/generate'] = { status: 500, body: { error: 'the runner is stuck' } }
  assert.equal((await change(page, 'two', 'unload')).error.message, 'the runner is stuck')
  assert.deepEqual(await memory(page), ['two'])
})

test('a load that waits goes on without a page, and Cancel ends it', async t => {
  const { page, open, ollama } = await setup(t, { local: { models: [model('one')], behavior: { '/api/generate': { silent: true } } }, timings: SLOW })
  await shown(page, 1)
  const id = await load(page, 'one')
  await until(() => loads(ollama).length)
  page.close()
  await wait(100)
  const next = open('next')
  assert.equal((await find(next, id)).state, 'running')
  assert.equal(ollama.stats.active, 1)
  const asked = Date.now()
  await next.ask('operation.cancel', { id })
  assert.equal((await becomes(next, id, 'cancelled')).resumable, false)
  await until(() => ollama.stats.active === 0)
  assert.ok(Date.now() - asked < 2000)
})

test('a load and an unload do not wait until the memory was read again', async t => {
  const { page, ollama, worker } = await setup(t, { local: { models: [model('one')] }, timings: SLOW })
  await shown(page, 1)
  for (const names of [['one'], []]) {
    const held = Promise.withResolvers()
    const from = ollama.requests.length
    ollama.behavior['/api/ps'] = { until: held.promise }
    if (names.length) assert.equal((await becomes(page, await load(page, 'one'), 'done')).result, 'loaded')
    else assert.deepEqual(await change(page, 'one', 'unload'), { ok: true })
    await until(() => ollama.requests.slice(from).some(({ path }) => path === '/api/ps'))
    assert.equal(worker.operations.busy(LOCAL_ID), undefined)
    held.resolve()
    await inMemory(page, ...names)
  }
})

test('a load without an answer has failed, and its server can be changed again', async t => {
  const { page } = await setup(t, { limits: { ...LIMITS, longMs: 300 }, timings: SLOW })
  const other = await another(t, { models: [model('one')], behavior: { '/api/generate': { silent: true } } })
  const server = await add(page, { name: 'Box', address: other.url })
  const save = () => page.ask('server.save', { id: server.id, dest: server.dest, input: { kind: 'address', name: 'Box', address: '127.0.0.1:1' } })
  const { id } = await page.ask('model.load', { ...at(server), model: 'one', keepAlive: null })
  assert.equal((await save()).error.message, 'This has to wait for the loading of one, or cancel it first.')
  const { reason } = await becomes(page, id, 'failed')
  assert.equal(reason, 'The server did not load the model within 10 minutes.')
  assert.ok((await save()).ok)
})

test('a load that ran when the worker ended is not listed any more', async t => {
  const orca = kept([record(1)])
  const { page, ollama, worker } = await setup(t, { orca, local: { models: [model('one')], behavior: { '/api/generate': { silent: true }, pull: HALF } }, timings: SLOW })
  await load(page, 'one')
  await until(() => loads(ollama).length)
  await start(page, 'two') // which saves the list
  await worker.close()
  assert.deepEqual(stored(orca).map(({ model }) => model), ['two', 'model-1'])
  const next = await setup(t, { orca: fakeOrca({ data: orca.data }) })
  assert.deepEqual((await next.page.list('operations')).map(({ kind, model }) => [kind, model]), [['pull', 'two'], ['pull', 'model-1']])
})

test('while a model is worked on it is neither loaded nor unloaded, and the other way round', async t => {
  const { page, ollama } = await setup(t, { local: { models: [model('one')], behavior: { '/api/generate': { silent: true }, pull: HALF } }, timings: SLOW })
  await shown(page, 1)
  const refused = async (request, words) => {
    const { ok, error } = await change(page, 'library/One:latest', request, { keepAlive: null, digest: digest('one') })
    assert.deepEqual([request, ok, error?.message], [request, false, `This has to wait for ${words}.`])
  }
  const id = await load(page, 'one')
  await until(() => loads(ollama).length)
  for (const request of ['load', 'unload', 'pull', 'update', 'delete']) await refused(request, 'the loading of one')
  await page.ask('operation.cancel', { id })
  await becomes(page, id, 'cancelled')
  const pulled = await start(page, 'one')
  await until(() => pulls(ollama).length)
  for (const request of ['load', 'unload']) await refused(request, 'the pull of one')
  await page.ask('operation.cancel', { id: pulled })
  await becomes(page, pulled, 'cancelled')
  assert.deepEqual([loads(ollama).length, deletions(ollama).length, pulls(ollama).length], [1, 0, 1])

  delete ollama.behavior['/api/generate']
  for (const [request, path, words] of [['unload', '/api/generate', 'the unloading of one'], ['delete', '/api/delete', 'the deletion of one']]) {
    for (const status of [500, undefined]) {
      const held = Promise.withResolvers()
      ollama.behavior[path] = { until: held.promise, status }
      const from = ollama.requests.length
      const ends = change(page, 'one', request, { digest: digest('one') })
      await until(() => ollama.requests.slice(from).some(sent => sent.path === path))
      for (const next of ['load', 'unload']) await refused(next, words)
      held.resolve()
      assert.equal((await ends).ok, !status)
      delete ollama.behavior[path]
      if (request === 'delete' && !status) continue
      await becomes(page, await load(page, 'one'), 'done')
    }
  }
})
