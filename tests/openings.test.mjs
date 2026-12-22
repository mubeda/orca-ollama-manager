// The panel opens in another window while a server is being asked. What was asked before may tell that the server
// does not answer, and never takes the mark "out of date" away. What is asked afterwards does.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { LIMITS } from '../worker/ollama.mjs'
import { LOCAL_ID } from '../worker/servers.mjs'
import { model } from './fake-ollama.mjs'
import { LATE, paths, setup, until } from './plugin.mjs'

const HERE = { serverId: LOCAL_ID, dest: LOCAL_ID }
const LIMIT = 800

async function begin(t, timings = LATE) {
  const { ollama, open, worker } = await setup(t, { page: false, timings, limits: { ...LIMITS, checkMs: LIMIT }, local: { models: [model('one')], version: '2.0.0' } })
  const page = open(undefined, undefined, 60_000)
  const look = async () => {
    const [{ state, version, stale }, { models, memory }] = [await page.server(() => true, LOCAL_ID), (await page.state()).lists]
    return { state, version, marks: [stale, models.stale, memory.stale] }
  }
  const fresh = async () => { const { state, version, marks } = await look(); return state === 'running' && version === '2.0.0' && !marks.includes(true) }
  await until(fresh)
  // Everything that is asked from now on waits.
  const hold = () => {
    const next = Promise.withResolvers()
    for (const path of Object.keys(ollama.behavior)) delete ollama.behavior[path]
    ollama.behavior['*'] = { until: next.promise }
    return next
  }
  return { ollama, worker, page, look, fresh, hold, another: () => open(undefined, 'another', 60_000) }
}

for (const path of ['/api/version', '/api/tags', '/api/ps']) for (const before of ['running', 'not-answering']) for (const answers of [true, false]) {
  test(`a window opens while ${path} of a server that is ${before} is asked, which then ${answers ? 'answers' : 'times out'}`, async t => {
    const { ollama, page, look, fresh, hold, another } = await begin(t)
    if (before !== 'running') {
      ollama.behavior['*'] = { silent: true }
      await page.ask('refresh', HERE)
      assert.equal((await look()).state, before)
      delete ollama.behavior['*']
    }
    const held = Promise.withResolvers()
    ollama.behavior[path] = answers ? { until: held.promise, ...path === '/api/version' && { body: { version: '1.0.0' } } } : { silent: true }
    const count = paths(ollama, path)
    const refreshed = page.ask('refresh', HERE)
    await until(() => paths(ollama, path) > count)
    const asked = performance.now()
    const next = hold()
    another()
    if (answers) {
      held.resolve()
      while (performance.now() - asked < 250) {
        assert.deepEqual((await look()).marks, [true, true, true])
        await wait(10)
      }
    } else {
      await until(async () => {
        const { state, marks } = await look()
        assert.deepEqual(marks, [true, true, true])
        return state === 'not-answering'
      })
      assert.ok(performance.now() - asked < LIMIT * 1.6, 'its time began again')
    }
    ollama.behavior['*'] = { delay: 40 }
    next.resolve()
    await until(async () => {
      const { version, marks: [stale] } = await look()
      assert.ok(stale || version !== '1.0.0', 'the version from before counts as current')
      return fresh()
    })
    await refreshed
  })
}

// A server that stops to answer says so within one time limit, whoever asked first and whatever comes in between.
const REGULAR = { ...LATE, memoryMs: 100 }
const SILENT = [
  ['the regular reading waits, and a window opens', REGULAR, () => {}, ({ another }) => another()],
  ['the regular reading waits, and Refresh is pressed', REGULAR, () => {}, ({ page }) => page.ask('refresh', HERE)]
]
for (const [what, timings, first, then] of SILENT) test(`${what}, but the server is silent`, async t => {
  const all = await begin(t, timings)
  const { ollama, look, fresh } = all
  ollama.behavior['/api/ps'] = { silent: true }
  const count = paths(ollama, '/api/ps')
  first(all)
  await until(() => paths(ollama, '/api/ps') > count)
  const asked = performance.now()
  await wait(LIMIT * 0.7)
  then(all)
  await until(async () => (await look()).state === 'not-answering')
  assert.ok(performance.now() - asked < LIMIT * 1.5, 'its time began again')
  delete ollama.behavior['/api/ps']
  await all.page.ask('refresh', HERE)
  await until(fresh)
})

test('a window that opens while the closed one is still asked does not wait for it', async t => {
  const { ollama, page, worker, another } = await begin(t, { ...REGULAR, hereMs: LIMIT * 2 })
  ollama.behavior['*'] = { silent: true }
  page.close()
  await wait(200) // the regular reading is due, and asks the closed one
  assert.equal(worker.state.pages(), 1)
  const opened = performance.now()
  const later = another()
  await until(async () => (await later.server(() => true, LOCAL_ID)).state === 'not-answering')
  assert.ok(performance.now() - opened < LIMIT * 1.5, 'it waited for the closed one')
})
