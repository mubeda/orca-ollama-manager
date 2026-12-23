// The SSH hosts that Orca is connected to, as the worker reads them and hands them to the page in the list `offers`.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { createOffers } from '../worker/offers.mjs'
import { TIMINGS } from '../worker/state.mjs'
import { fakeOrca, orcaLine } from './fake-orca.mjs'
import { NO_SSH } from './fake-ssh.mjs'
import { LATE, TOKEN, add, setup, until } from './plugin.mjs'

const ARGS = ['host', 'list', '--json']
const host = (name, more) => ({ kind: 'ssh', name, connected: true, ...more })
const hosts = (...names) => ({ hosts: names.map(name => host(name)) })
const settle = (call, says) => says instanceof Error ? call.reject(says) : call.resolve(says)
const sshServer = (host, port = '11500') => ({ id: null, dest: null, input: { kind: 'ssh', name: '', host, port } })

// A worker whose SSH settings are those of the test, in a home of its own, and whose `ssh` is the one that does not exist.
async function begin(t, { names = ['box'], config, says = hosts('box'), ...more } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'ollama-manager-offers-'))
  t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 20 }))
  mkdirSync(join(home, '.ssh'))
  writeFileSync(join(home, '.ssh', 'config'), config ?? names.map(name => `Host ${/\s/.test(name) ? `"${name}"` : name}\n`).join(''))
  const runOrca = orcaLine(says)
  return { ...await setup(t, { runOrca, ssh: { ...NO_SSH, home }, ...more }), runOrca, home }
}

const offered = async page => (await page.list('offers')).map(({ name }) => name)
const kept = worker => worker.state.list('offers').items.map(({ name }) => name) // where no page is to ask
// A read that the page asks for. Its answer comes when the read is over.
async function read(page) {
  assert.deepEqual(await page.ask('hosts.read', {}), { ok: true })
  return offered(page)
}

// A window that reads the offers whenever a state names others, as panel/core.js does, and asks again what Orca refused.
function follow(page, seen) {
  const ask = async (name, input) => {
    for (;;) try { return await page.ask(name, input) } catch (error) {
      if (!error.retryAfterMs) throw error
      await wait(error.retryAfterMs)
    }
  }
  const run = async () => {
    let has
    for (let [worker, since] = [null, 0]; ;) {
      const answer = await ask('state', { worker, since })
      ;({ worker, revision: since } = answer)
      const { version } = answer.lists.offers // none when the worker ends, which ends this
      if (version === has) continue
      const { items } = await ask('list', { kind: 'offers', serverId: null, dest: null, version, from: 0 })
      has = version
      seen(items.map(({ name }) => name))
    }
  }
  run().catch(() => {})
}

test('a host that has a server is not offered, and is again once that server is removed', async t => {
  const { worker, open, runOrca } = await begin(t, { page: false })
  const at = await worker.servers.save(sshServer('alice@box:2222'))
  const page = open()
  assert.deepEqual(await read(page), [])
  await worker.servers.remove(at.id, at.dest)
  assert.deepEqual(await offered(page), ['box'])
  await worker.servers.save(sshServer('box', '11600'))
  assert.deepEqual(await offered(page), [])
  assert.deepEqual(runOrca.calls.map(({ args }) => args), [ARGS, ARGS], 'one read for the opening and one that the page asked for, each with these arguments')
})

test('a host is no longer offered as soon as its server is written, before an old token is removed', async t => {
  const { orca, page } = await begin(t)
  const address = { kind: 'address', name: '', address: 'https://127.0.0.1:1' }
  const old = await add(page, address, { token: TOKEN })
  const { delete: forget } = orca.secrets
  orca.secrets.delete = async () => { throw new Error('no key store') }
  assert.ok((await page.ask('server.save', { ...old, input: address, token: null })).ok) // its token is left to remove
  const held = Promise.withResolvers()
  let asked = 0
  orca.secrets.delete = async key => { asked++; await held.promise; return forget(key) }
  assert.deepEqual(await read(page), ['box'])
  let saved = false
  const saving = add(page, { kind: 'ssh', host: 'box', port: '11500' }).then(() => { saved = true })
  await until(async () => !(await offered(page)).length)
  assert.deepEqual([asked, saved], [1, false])
  held.resolve()
  await saving
})

test('only a connected SSH host that the SSH settings hold in the same spelling is offered', async t => {
  const names = ['box', 'gone', 'box:2222', 'alice@box', '[::1]', ' box ', '::1']
  const { page, worker, runOrca } = await begin(t, { names })
  assert.deepEqual((await page.ask('ssh.hosts', {})).hosts, names) // each in exactly this spelling
  const added = await worker.servers.save(sshServer('gone'))
  for (const one of [
    host('box', { connected: false }), host('box', { connected: 'true' }), host('box', { kind: 'environment' }), host('other'), host('Box'),
    host('box:2222'), host('alice@box'), host('[::1]'), host(' box ')
  ]) {
    runOrca.says = { hosts: [one] }
    assert.deepEqual(await read(page), [], JSON.stringify(one))
  }
  runOrca.says = hosts('::1')
  assert.deepEqual(await read(page), ['::1'])
  // What does not qualify is skipped, and does not keep the others out.
  runOrca.says = { hosts: [{ kind: 'ssh', connected: true }, host(7), host('x'.repeat(256)), null, 'box', host('box')] }
  assert.deepEqual(await read(page), ['box'])
  // An added server stays, whatever Orca says about its host.
  runOrca.says = { hosts: [host('gone', { connected: false })] }
  assert.deepEqual(await read(page), [])
  assert.ok((await page.list('servers')).some(({ id }) => id === added.id))
})

test('a name is offered once, and the names are in the order of their lower-case form', async t => {
  const { page, runOrca } = await begin(t, { names: ['box', 'Zebra', 'Box', 'alpha'] })
  runOrca.says = { hosts: [host('box', { connected: false }), host('box')] }
  assert.deepEqual(await read(page), ['box'])
  runOrca.says = hosts('box', 'box')
  assert.deepEqual(await read(page), ['box'])
  runOrca.says = hosts('box', 'Zebra', 'Box', 'alpha')
  assert.deepEqual(await read(page), ['alpha', 'Box', 'box', 'Zebra'])
})

test('the servers are listed while Orca takes its time, and the hosts are offered when it answers', async t => {
  const { page, runOrca } = await begin(t, { says: () => wait(500).then(() => hosts('box')) }) // 5 seconds, where a second takes 100 ms
  await until(() => runOrca.calls.length === 1)
  assert.equal((await page.list('servers')).length, 1)
  assert.deepEqual(await offered(page), [])
  await until(async () => (await offered(page)).length)
  assert.deepEqual(await offered(page), ['box'])
})

test('Orca is not asked while no panel is open', async t => {
  const { orca, worker, open, runOrca } = await begin(t, { page: false })
  assert.deepEqual(await orca.request('hosts.read', {}), { ok: true })
  // One word of a page that never sends another, as one that arrives after its page was closed.
  assert.deepEqual(await orca.request('present', { page: 'late' }), { ok: true, again: true })
  await until(() => worker.state.pages() === 0)
  assert.deepEqual([runOrca.calls.length, kept(worker)], [0, []])

  const page = open()
  await until(async () => (await offered(page)).length)
  page.close()
  await wait(6000) // 10 minutes, where a second takes 10 ms
  assert.deepEqual([runOrca.calls.length, worker.state.pages(), kept(worker)], [1, 0, []])
})

test('a panel that was just closed starts no read, although its last word is at hand', async t => {
  const { page, worker, runOrca } = await begin(t, { timings: { ...LATE, sureMs: 300 } })
  await until(async () => (await offered(page)).length)
  assert.equal(await worker.state.stillOpen(0), true)
  page.close()
  assert.equal(await worker.state.stillOpen(), true, 'the worker still keeps it, with its answer from just before')
  assert.deepEqual(await page.ask('hosts.read', {}), { ok: true })
  assert.deepEqual([runOrca.calls.length, worker.state.pages(), kept(worker)], [1, 0, []])
})

test('a word that a panel sent before it closed lets the read it was asked for start, and what that brings counts no more', async t => {
  const { orca, worker, open, runOrca } = await begin(t, { page: false, timings: { ...LATE, sureMs: 300, hereMs: 2000 } })
  const present = () => orca.request('present', { page: 'one' }, { timeoutMs: 60_000 })
  assert.deepEqual(await present(), { ok: true, again: true }) // asked for the read of the opening
  const second = present()
  await until(() => kept(worker).length)
  const asked = orca.request('hosts.read', {})
  assert.deepEqual(await second, { ok: true, again: true }) // asked for this read
  await wait(150)
  present().catch(() => {}) // its answer, which was under way when the panel closed
  assert.deepEqual(await asked, { ok: true })
  assert.equal(runOrca.calls.length, 2)
  runOrca.says = undefined
  const other = open(undefined, 'another window', 60_000)
  await until(() => runOrca.calls.length === 3)
  assert.deepEqual(await offered(other), [])
})

test('a panel that opens again is offered nothing from before, only what was read after it opened', async t => {
  const { worker, open, runOrca } = await begin(t, { page: false, names: ['box', 'new'] })
  const close = async page => { page.close(); await until(() => worker.state.pages() === 0) }
  // A read that had finished before the closing.
  const first = open()
  await until(async () => (await offered(first)).length)
  await close(first)
  assert.deepEqual(kept(worker), [])
  runOrca.says = undefined
  const second = open()
  await until(() => runOrca.calls.length === 2)
  assert.deepEqual(await offered(second), [])
  runOrca.calls[1].resolve(hosts('box'))
  await until(async () => (await offered(second)).length)
  // A read that was under way at the closing.
  await close(second)
  const third = open()
  await until(() => runOrca.calls.length === 3)
  await close(third)
  const fourth = open()
  await until(() => runOrca.calls.length === 4)
  runOrca.calls[2].resolve(hosts('box'))
  await wait(50)
  assert.deepEqual(await offered(fourth), [])
  runOrca.calls[3].resolve(hosts('new'))
  await until(async () => (await offered(fourth)).length)
  assert.deepEqual(await offered(fourth), ['new'])
})

test('a panel in another window is offered nothing that a closed one was, while the worker still keeps that one', async t => {
  const { orca, worker, open, runOrca } = await begin(t, { page: false, timings: { ...LATE, sureMs: 300, hereMs: 2000 } })
  const first = open('one', 'first window', 60_000)
  await until(async () => (await offered(first)).length)
  assert.equal(await worker.state.stillOpen(0), true)
  first.close()
  runOrca.says = undefined
  const second = open(undefined, 'second window', 60_000)
  await until(() => runOrca.calls.length === 2)
  assert.deepEqual(await offered(second), [])
  const third = open(undefined, 'third window', 60_000)
  await until(() => runOrca.calls.length === 3)
  // The closed one's answer to a question from before arrives only now.
  orca.request('present', { page: 'one' }, { timeoutMs: 60_000, panel: 'first window' }).catch(() => {})
  await wait(50)
  assert.equal(worker.state.pages(), 3)
  for (const page of [second, third]) assert.deepEqual(await offered(page), [])
  runOrca.calls[1].resolve(hosts('box')) // of an opening before the latest
  await wait(50)
  for (const page of [second, third]) assert.deepEqual(await offered(page), [])
  runOrca.calls[2].resolve(hosts('box'))
  await until(async () => (await offered(second)).length && (await offered(third)).length)
})

test('the state tells a page whether the worker knows it, and every change of the offers has a higher revision', async t => {
  const { orca, open, runOrca } = await begin(t, { page: false, timings: { ...LATE, sureMs: 300, hereMs: 2000 } })
  const state = page => orca.request('state', { worker: null, since: 0, ...page && { page } })
  assert.equal((await state('one')).known, false)
  const first = open('one', 'first window', 60_000)
  await until(async () => (await offered(first)).length)
  assert.deepEqual([(await state('one')).known, (await state()).known], [true, false])
  first.close()
  const { known, lists } = await state('two')
  assert.deepEqual([known, lists.offers.count], [false, 1]) // a closed page is still kept, with what it was offered
  const second = open('two', 'second window', 60_000)
  assert.equal((await state('two')).known, true)

  await until(async () => (await offered(second)).length)
  const revisions = [(await state()).revision]
  for (const says of [new Error('gone'), hosts('box'), hosts()]) {
    runOrca.says = says
    await read(second)
    revisions.push((await state()).revision)
  }
  assert.ok(revisions.every((revision, i) => !i || revision > revisions[i - 1]), String(revisions))
})

test('a page that comes back while another counts reads nothing, and one that was the only page reads again', async t => {
  const { orca, worker, open, runOrca } = await begin(t, { page: false })
  const { request } = orca
  let refused = false // as when Orca takes no more messages for longer than the worker waits for a page
  orca.request = (name, input, ...more) => refused && name === 'present' && input.page === 'one'
    ? Promise.reject(Object.assign(new Error('rate_limited'), { code: 'rate_limited', retryAfterMs: 5 }))
    : request(name, input, ...more)
  const stays = open(undefined, 'second window')
  const one = open('one', 'first window')
  await until(async () => runOrca.calls.length === 2 && (await offered(stays)).length)
  refused = true
  await until(() => worker.state.pages() === 1)
  refused = false
  await until(() => worker.state.pages() === 2)
  await wait(50)
  assert.deepEqual([runOrca.calls.length, await offered(stays)], [2, ['box']])

  stays.close()
  await until(() => worker.state.pages() === 1)
  refused = true
  await until(() => worker.state.pages() === 0)
  assert.deepEqual(kept(worker), [])
  refused = false
  await until(async () => (await offered(one)).length)
  assert.equal(runOrca.calls.length, 3)
})

test('a second window empties the offers of the first until its read has answered, and a later read decides for both', async t => {
  const { open, runOrca } = await begin(t, { page: false, names: ['box', 'new', 'old'] })
  const first = open(undefined, 'first window')
  await until(async () => (await offered(first)).length)
  runOrca.says = undefined
  const second = open(undefined, 'second window')
  await until(() => runOrca.calls.length === 2)
  for (const page of [first, second]) assert.deepEqual(await offered(page), [])
  runOrca.calls[1].resolve(hosts('new'))
  await until(async () => (await offered(first)).length)
  for (const page of [first, second]) assert.deepEqual(await offered(page), ['new'])

  // Refresh overtakes the read of an opening.
  const third = open(undefined, 'third window')
  await until(() => runOrca.calls.length === 3)
  const all = [first, second, third]
  for (const page of all) assert.deepEqual(await offered(page), [])
  const asked = first.ask('hosts.read', {})
  await until(() => runOrca.calls.length === 4)
  runOrca.calls[3].resolve(hosts('new'))
  await asked
  for (const page of all) assert.deepEqual(await offered(page), ['new'])
  runOrca.calls[2].resolve(hosts('old'))
  await wait(50)
  for (const page of all) assert.deepEqual(await offered(page), ['new'])
})

const tooMany = { hosts: Array.from({ length: 1001 }, () => host('box')) }

test('when Orca gives no list of hosts, nothing is offered and the servers are as before', async t => {
  const { page, runOrca } = await begin(t)
  const late = () => wait(150).then(() => { throw new Error('too late') }) // its limit of 15 seconds, where a second takes 10 ms
  for (const says of [new Error('no such program'), {}, { hosts: 'x' }, null, tooMany, late]) {
    runOrca.says = hosts('box')
    assert.deepEqual(await read(page), ['box'])
    runOrca.says = says
    const asked = read(page)
    assert.equal((await page.list('servers')).length, 1)
    assert.deepEqual(await asked, [], String(says))
    assert.equal((await page.list('servers')).length, 1)
  }
})

test('the SSH settings are read only for a list of hosts', async () => {
  const tried = async says => {
    let count = 0
    const shown = []
    const state = { stillOpen: async () => true, pages: () => 1, show: (kind, items) => shown.push(items), onPages() {}, onArrive() {} }
    const runOrca = async () => { if (says instanceof Error) throw says; return says }
    const offers = createOffers({ state, servers: { list: () => [] }, runOrca, names: async () => { count++; return ['box'] } })
    await offers.read()
    return { count, shown: shown.at(-1) }
  }
  for (const says of [new Error('no such program'), {}, { hosts: 'x' }, null, tooMany]) assert.deepEqual(await tried(says), { count: 0, shown: [] })
  assert.deepEqual(await tried(hosts('box')), { count: 1, shown: [{ name: 'box' }] })
})

test('of two reads the one that began later counts, however each of them ends', async t => {
  for (const [first, later, older, expected] of [
    ['later', hosts(), hosts('box'), []],
    ['later', hosts('box'), new Error('failed'), ['box']],
    ['later', hosts('box'), hosts(), ['box']],
    ['later', new Error('failed'), hosts('box'), []],
    ['older', hosts('new'), hosts('box'), ['new']]
  ]) {
    const { open, runOrca } = await begin(t, { page: false, names: ['box', 'new'] })
    runOrca.says = undefined
    const page = open()
    await until(() => runOrca.calls.length === 1)
    const asked = page.ask('hosts.read', {})
    await until(() => runOrca.calls.length === 2)
    const [opening, refresh] = runOrca.calls
    if (first === 'older') {
      settle(opening, older)
      await wait(50)
      assert.deepEqual(await offered(page), [])
    }
    settle(refresh, later)
    assert.deepEqual(await asked, { ok: true })
    if (first === 'later') {
      settle(opening, older)
      await wait(50)
    }
    assert.deepEqual(await offered(page), expected, `${first} first, the later one with ${JSON.stringify(later.hosts)}, the older one with ${JSON.stringify(older.hosts)}`)
  }
})

test('a host is offered exactly when the suggestions of the form hold its name', async t => {
  {
    const { page } = await begin(t, { names: [...Array.from({ length: 1000 }, (_, i) => `host-${i}`), 'box'] })
    assert.deepEqual(await read(page), [])
    await add(page, { kind: 'ssh', host: 'box', port: '11500' })
    assert.ok((await page.list('servers')).some(({ address }) => address === 'box'))
  }
  {
    const { page } = await begin(t, { names: ['x'.repeat(256), 'box'] })
    assert.deepEqual(await read(page), ['box'])
  }
  {
    const { page, home } = await begin(t, { config: 'Include big.conf\nInclude small.conf\n', says: hosts('big', 'box') })
    writeFileSync(join(home, '.ssh', 'big.conf'), `Host big\n${'#'.repeat(1024 * 1024)}\n`)
    writeFileSync(join(home, '.ssh', 'small.conf'), 'Host box\n')
    assert.deepEqual(await read(page), ['box'])
  }
})

test('with more messages than Orca takes, a change of the servers reaches every window later, and is not lost', async t => {
  const orca = fakeOrca({ limit: 120 })
  const { worker, open, runOrca } = await begin(t, { orca, page: false, timings: { ...LATE, stateMs: 20 } })
  const seen = [0, 1].map(i => {
    const mine = []
    follow(open(undefined, `window ${i}`, 60_000), names => mine.push(names))
    return mine
  })
  await until(() => seen.every(mine => mine.at(-1)?.includes('box')))
  await until(() => orca.refused.length)
  const start = Date.now()
  await worker.servers.save(sshServer('box'))
  await until(() => seen.every(mine => mine.at(-1).length === 0))
  assert.ok(Date.now() - start > 500, `${Date.now() - start} ms`)
  assert.deepEqual([worker.state.pages(), runOrca.calls.length], [2, 2], 'no window was lost, and nothing was read again')
})

test('four windows have the offers within 2 seconds of Orca’s answer, and a change of the servers within 3', async t => {
  const { worker, open, runOrca } = await begin(t, { page: false, timings: { ...LATE, gapMs: TIMINGS.gapMs } })
  runOrca.says = undefined
  const seen = [0, 1, 2, 3].map(i => {
    const mine = []
    follow(open(undefined, `window ${i}`, 60_000), names => mine.push({ names, at: Date.now() }))
    return mine
  })
  const last = () => Math.max(...seen.map(mine => mine.at(-1).at))
  await until(() => runOrca.calls.length === 4 && seen.every(mine => mine.length))
  let start = Date.now()
  runOrca.calls[3].resolve(hosts('box'))
  await until(() => seen.every(mine => mine.at(-1).names.includes('box')))
  assert.ok(last() - start <= 2000, `${last() - start} ms`)
  start = Date.now()
  await worker.servers.save(sshServer('box'))
  await until(() => seen.every(mine => !mine.at(-1).names.length))
  assert.ok(last() - start <= 3000, `${last() - start} ms`)
})

test('the end of the worker ends a read of Orca’s hosts that is under way', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'ollama-manager-offers-'))
  t.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 20 }))
  const file = JSON.stringify(join(folder, 'pid'))
  // Orca's command line is this Node here, which says where it runs and stays for a minute whatever it is asked.
  const stays = `require('fs').writeFileSync(${file}, String(process.pid)); setTimeout(() => {}, 60_000)`
  const program = `
    import { existsSync, readFileSync } from 'node:fs'
    import { start } from './worker/main.mjs'
    import { orcaRunner } from './worker/status.mjs'
    import { startOllama } from './tests/fake-ollama.mjs'
    import { fakeOrca } from './tests/fake-orca.mjs'
    import { NO_SSH } from './tests/fake-ssh.mjs'
    const ollama = await startOllama()
    const orca = fakeOrca()
    const run = orcaRunner(process.execPath)
    const worker = await start(orca, { localUrl: ollama.url, ssh: { home: NO_SSH.home }, runOrca: (args, options) => run(['-e', ${JSON.stringify(stays)}, ...args], options) })
    const present = async () => { while ((await orca.request('present', { page: 'one' })).again); }
    const asked = present()
    // The file is there before its content is.
    while (!(existsSync(${file}) && readFileSync(${file}, 'utf8'))) await new Promise(resolve => setTimeout(resolve, 5))
    const start_ = Date.now()
    await worker.close()
    await asked
    while (ollama.sockets.size) await new Promise(resolve => setTimeout(resolve, 5))
    await ollama.close()
    console.log('closed in', Date.now() - start_)
  `
  const child = spawn(process.execPath, ['--input-type=module', '-e', program], { cwd: new URL('..', import.meta.url), stdio: ['ignore', 'pipe', 'inherit'] })
  let output = ''
  child.stdout.on('data', data => { output += data })
  const late = setTimeout(() => child.kill('SIGKILL'), 10_000)
  const code = await new Promise(resolve => child.on('exit', resolve))
  clearTimeout(late)
  assert.equal(code, 0, 'the worker’s process ends by itself')
  assert.match(output, /^closed in \d{1,3}\n$/)
  const pid = Number(readFileSync(JSON.parse(file), 'utf8'))
  assert.ok(existsSync(JSON.parse(file)) && pid)
  await until(() => { try { return !process.kill(pid, 0) } catch { return true } })
})
