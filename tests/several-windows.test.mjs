// The panel in several windows of Orca, with the times of the plugin and with Orca's limit for the messages of all of them together.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { TIMES } from '../worker/local.mjs'
import { TIMINGS } from '../worker/state.mjs'
import { DONE, model, says } from './fake-ollama.mjs'
import { stopped } from './fake-ollama-command.mjs'
import { fakeOrca } from './fake-orca.mjs'
import { add, another, setup, until } from './plugin.mjs'

const pull = seconds => Array.from({ length: seconds * 20 }, (_, i) => [{ status: 'pulling', digest: 'sha256:a', total: 1e10, completed: i * 1e6 }, 50]).flat()

// A window that does with each answer what panel/core.js does. `seen` gets every list, and the lists `without` are not read.
function openWindow(open, seen = () => {}, without = []) {
  const page = open(undefined, undefined, 120_000)
  let closed = false
  const ask = async (name, input) => {
    for (;;) try { return await page.ask(name, input) } catch (error) {
      if (!error.retryAfterMs) throw error
      await wait(error.retryAfterMs)
    }
  }
  const has = {}
  const reading = {}
  const read = async (kind, { serverId, dest, version }) => {
    if (reading[kind] || has[kind] === version) return
    reading[kind] = true
    let list
    const items = []
    for (let from = 0; from !== null; from = list.next) { // every part, as the page does
      list = await ask('list', { kind, serverId, dest, version, from })
      items.push(...list.items)
    }
    reading[kind] = false
    has[kind] = list.version
    seen(kind, items)
  }
  const follow = async () => {
    for (let [worker, since] = [null, 0]; !closed;) {
      const answer = await ask('state', { worker, since })
      ;({ worker, revision: since } = answer)
      for (const [kind, head] of Object.entries(answer.lists)) if (!without.includes(kind)) read(kind, head).catch(() => {})
    }
  }
  follow().catch(() => {})
  return { ...page, ask, close() { closed = true; page.close() } }
}

// A selected server that has a model, also in memory, and an Ollama on this computer that never answers after Start.
async function begin(t, { limit, timings, ...far }) {
  const other = await another(t, { models: [model('one')], ...far })
  other.loaded.push({ ...model('one'), size_vram: 5, context_length: 4096 })
  const { options, started } = await stopped(t, { acts: 'mute', timings: TIMES })
  const orca = fakeOrca({ limit })
  const made = await setup(t, { ...options, orca, page: false, timings: { ...TIMINGS, ...timings } })
  const here = await made.worker.servers.save({ id: null, dest: null, input: { kind: 'address', name: 'Other', address: other.url } })
  await made.worker.servers.select(here.id, here.dest)
  return { ...made, started, other, here: { serverId: here.id, dest: here.dest } }
}

test('two windows see progress every 2 s during a pull and a Start, and Orca refuses nothing', async t => {
  const { orca, open, worker, here, started } = await begin(t, { limit: 120, behavior: { pull: pull(9) } })
  const times = [[], []]
  let last = []
  const [first] = times.map((mine, i) => openWindow(open, (kind, [item]) => {
    if (kind !== 'running' || !item || item.completed === last[i]) return
    last[i] = item.completed
    mine.push(Date.now())
  }))
  await wait(2950)
  const start = Date.now()
  assert.ok((await first.ask('model.pull', { ...here, model: 'two' })).ok)
  await wait(1500)
  first.ask('local.start', {}).catch(() => {})
  await wait(7000)
  const now = Date.now()
  for (const mine of times) {
    const gaps = [start, ...mine, now].map((at, i, all) => i ? at - all[i - 1] : 0)
    assert.ok(Math.max(...gaps) <= 2000, `${gaps} ms between two of them`)
  }
  assert.deepEqual(orca.refused, [])
  assert.ok(orca.most() <= 100, `${orca.most()} messages in 10 s, and what a person does needs some, too`)
  assert.deepEqual([worker.state.pages(), started.length], [2, 1])
})

test('two windows see progress every 2 s also when they open beside six servers that keep no connection', async t => {
  const { orca, open, worker, here } = await begin(t, { limit: 120, behavior: { pull: pull(9) } })
  for (let i = 0; i < 6; i++) {
    const { url } = await another(t, { behavior: { '*': { close: true, delay: 60 + 5 * i } } })
    await worker.servers.save({ id: null, dest: null, input: { kind: 'address', name: `Server ${i}`, address: url } })
  }
  const times = [[], []]
  const last = []
  const [first] = times.map((mine, i) => openWindow(open, (kind, [item]) => {
    if (kind !== 'running' || !item || item.completed === last[i]) return
    last[i] = item.completed
    mine.push(Date.now())
  }))
  const start = Date.now()
  assert.ok((await first.ask('model.pull', { ...here, model: 'two' })).ok)
  await wait(8000)
  const now = Date.now()
  for (const mine of times) assert.ok(Math.max(...[start, ...mine, now].map((at, i, all) => i ? at - all[i - 1] : 0)) <= 2000, mine.map(at => at - start).join())
  assert.deepEqual(orca.refused, [])
  t.diagnostic(`${orca.most()} messages in 10 s`)
})

test('a model that another program loads appears within 7 s in two windows, also when something else changes all the time', async t => {
  const { open, worker, other } = await begin(t, { limit: 120, timings: { checkMs: 2 * TIMINGS.memoryMs } }) // the check falls on the reading after the next
  const times = []
  for (const i of [0, 1]) openWindow(open, (kind, items) => { if (kind === 'memory' && items.length === 2) times[i] ??= Date.now() })
  const asked = () => other.requests.filter(({ path }) => path === '/api/ps').length
  await until(() => asked() === 3) // each window had one of its own
  await wait(50) // the answer is on its way, so the model comes with the next one
  other.behavior['*'] = { delay: 950 }
  const changes = setInterval(worker.state.changed, 100)
  t.after(() => clearInterval(changes))
  const start = Date.now()
  other.loaded.push({ ...model('two'), size_vram: 5, context_length: 4096 })
  await until(() => times[0] && times[1])
  assert.ok(Math.max(...times) - start <= 7000, `${times.map(time => time - start)} ms`)
})

for (const windows of [1, 2]) test(`${windows === 1 ? 'one window has' : 'two windows have'} the text of an answer beside a pull within ${windows} s, and Orca refuses nothing`, async t => {
  const wrote = []
  const chat = function * () {
    for (let i = 0; i < 1200; i++) {
      yield 50
      wrote.push(Date.now())
      yield says('a')
    }
    yield DONE
  }
  const { orca, open, worker, here } = await begin(t, { limit: 120, behavior: { pull: pull(70), chat: () => chat() } })
  const pages = Array.from({ length: windows }, () => openWindow(open, () => {}, ['running']))
  const opened = Date.now()
  await until(() => worker.state.about(here.serverId).state === 'running')
  const { to, chat: id } = await pages[0].ask('chat.read', { ...here, version: null })
  assert.ok((await pages[0].ask('model.pull', { ...here, model: 'two', server: 'Other' })).ok)
  assert.ok((await pages[0].ask('chat.model', { ...here, to, model: 'one' })).ok)
  assert.ok((await pages[0].ask('chat.send', { ...here, to, chat: id, mark: null, id: '1', model: 'one', remote: false, text: 'Hi' })).ok)
  let early
  setTimeout(() => { early = orca.refused.length }, opened + 10_000 - Date.now())
  const late = await Promise.all(pages.map(async page => {
    let most = 0
    for (let [has, length] = [{ version: null }, 0]; ;) {
      const { worker, chat, version, turns } = await page.ask('chat.read', { ...here, ...has, turns: 1, answer: '1', length })
      const { offset, text, state } = turns[0].answer
      assert.equal(offset, length)
      for (const at of wrote.slice(length, length + text.length)) most = Math.max(most, Date.now() - at)
      length += text.length
      has = { worker, chat, version }
      if (state !== 'writing') {
        assert.equal(length, 1200)
        return most
      }
    }
  }))
  assert.equal(orca.refused.length, early, orca.refused.slice(early).join())
  assert.ok(Math.max(...late) <= windows * 1000, `${late} ms`)
  t.diagnostic(`${orca.most()} messages in 10 s, at most ${late} ms late`)
})

for (const limit of [120, 50]) test(`once the panel is closed in five windows no server is asked, and the pull is told, with ${limit} messages in 10 s`, async t => {
  const { orca, open, worker, here, other } = await begin(t, { limit, behavior: { pull: [...pull(4), { status: 'success' }] } })
  const windows = Array.from({ length: 5 }, () => openWindow(open))
  await until(() => other.requests.some(({ path }) => path === '/api/ps'))
  await wait(1000)
  await worker.operations.pull({ ...here, model: 'two' })
  await wait(3000) // the memory is due in a second
  if (limit === 120) assert.ok(await worker.state.stillOpen(0)) // all were heard right before
  else assert.ok(orca.refused.length)
  for (const one of windows) one.close()
  await wait(TIMINGS.sureMs)
  const { length } = other.requests
  await until(() => orca.notifications.length)
  await wait(3000)
  assert.deepEqual(other.requests.slice(length).map(({ path }) => path).filter(path => path !== '/api/tags'), []) // the pull looks for its model
  assert.equal(orca.notifications.length, 1)
  assert.match(orca.notifications[0].title, /two/)
})
