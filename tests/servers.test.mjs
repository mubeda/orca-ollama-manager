import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { LOCAL_ID, openServers, parseServer, parseToken } from '../worker/servers.mjs'

const wrong = (field, text = /./, hidden) => error => {
  assert.equal(error.name, 'InputError', error.stack)
  assert.equal(error.field, field, error.message)
  assert.match(error.message, text)
  if (hidden) assert.ok(!error.message.includes(hidden))
  return true
}
const address = (address, name = '') => ({ kind: 'address', name, address })
const ssh = (host, port = '', name = '') => ({ kind: 'ssh', name, host, port })

// Orca's storage and secrets. `plan(n, call)` is asked before each write, counted from 1: it can throw,
// or return 'end before' or 'end after' for a worker that Orca stops there.
function backing(data = {}) {
  const stored = new Map(Object.entries(data))
  const secret = new Map()
  const box = { stored, secret, writes: [], plan: () => {}, busy: () => undefined, protection: async () => 'os-keyring' }
  box.open = () => {
    let ended = false
    const never = () => new Promise(() => {})
    const write = (call, apply) => async (key, value) => {
      if (ended) return never()
      box.writes.push([call, key, value])
      const order = await box.plan(box.writes.length, call, key)
      if (order === 'end before') { ended = true; return never() }
      apply(key, value === undefined ? value : JSON.parse(JSON.stringify(value)))
      if (order === 'end after') { ended = true; return never() }
    }
    return openServers({
      storage: { get: async key => stored.get(key) ?? null, set: write('storage.set', (k, v) => stored.set(k, v)) },
      secrets: { get: async key => { const value = secret.get(key) ?? null; await box.read?.(); return value }, set: write('secrets.set', (k, v) => secret.set(k, v)), delete: write('secrets.delete', k => secret.delete(k)) },
      protection: () => box.protection(), busy: id => box.busy(id)
    })
  }
  return box
}
const find = (servers, id) => servers.list().find(server => server.id === id)

test('addresses', () => {
  const url = text => parseServer(address(text)).url
  assert.deepEqual(parseServer(address('192.0.2.7:11434')), { kind: 'address', name: '192.0.2.7', url: 'http://192.0.2.7:11434' })
  assert.equal(parseServer(address('gpu-box', ' GPU box ')).name, 'GPU box')
  assert.equal(url(' https://GPU-Box/ollama/ '), 'https://gpu-box/ollama')
  assert.equal(url('https://gpu-box:443/'), 'https://gpu-box')
  assert.equal(url('localhost:11435'), 'http://localhost:11435')
  assert.equal(url('http://[2001:DB8::1]:11434'), 'http://[2001:db8::1]:11434')
  for (const [text, part] of [
    ['ftp://gpu-box', /http/], ['file:///etc', /http/], ['', /address/], ['http://', /host/], ['http://:11434', /host/],
    ['http://me:secret@gpu-box:11434', /user name and password/], ['me:secret@gpu-box', /user name and password/],
    ['http://gpu-box?x=secret', /\?/], ['http://gpu-box?', /\?/], ['http://gpu-box#secret', /#/],
    ['gpu-box:0', /port/], ['gpu-box:65536', /port/], ['gpu-box:abc', /port/], ['http://me:se/cret@gpu-box', /./], ['gpu\nbox', /space/], ['gpu box', /space/]
  ]) assert.throws(() => parseServer(address(text)), wrong('address', part, 'secret'), text)
  assert.throws(() => parseServer({ kind: 'other', name: '' }), wrong('address'))
  assert.throws(() => parseServer(address(7)), wrong('address'))
})

test('SSH hosts', () => {
  assert.deepEqual(parseServer(ssh('gpu-box')), { kind: 'ssh', name: 'gpu-box', sshHost: 'gpu-box', port: 11434 })
  assert.deepEqual(parseServer(ssh('alice@gpu-box:2222', '11500', 'Box')), { kind: 'ssh', name: 'Box', sshHost: 'gpu-box', sshUser: 'alice', sshPort: 2222, port: 11500 })
  assert.deepEqual(parseServer(ssh('[2001:db8::1]:2222', 11434)), { kind: 'ssh', name: '2001:db8::1', sshHost: '2001:db8::1', sshPort: 2222, port: 11434 })
  assert.equal(parseServer(ssh('fe80::1%en0')).sshHost, 'fe80::1%en0')
  for (const host of [
    '-oProxyCommand=x', 'gpu-box;$(id)', 'alice@-gpu-box', '-alice@gpu-box', 'alice@', '@gpu-box', '', 'gpu box', 'alice:secret@gpu-box',
    'gpu-box:0', 'gpu-box:65536', 'gpu-box:abc', 'gpu-box:', '[2001:db8::1', 'gpu]box', '[-x]:22', 'gpu-box\nx',
    '[gpu-box]', '[gpu-box:bad]', '[gpu-box:2222]', 'gpu-box:22:33', ':::', 'alice@gpu-box:secret:more', '2001:db8::1:', '[]:22'
  ]) assert.throws(() => parseServer(ssh(host)), wrong('host', /./, 'secret'), host)
  for (const port of ['0', '65536', 'abc', '1.5', '-1', 0]) assert.throws(() => parseServer(ssh('gpu-box', port)), wrong('port'), String(port))
})

test('tokens as text', () => {
  assert.equal(parseToken('abc\r\n'), 'abc')
  assert.equal(parseToken('abc~!'), 'abc~!')
  for (const text of ['ab\nc', 'ab\u007f', 'abé', '', '\n']) assert.throws(() => parseToken(text), wrong('token'))
})

test('a token needs https and a key store', async () => {
  const box = backing()
  const servers = await box.open()
  for (const url of ['http://gpu-box:11434', 'http://127.0.0.1:11435']) {
    await assert.rejects(servers.save({ id: null, dest: null, input: address(url), token: 'abc' }), wrong('token', /https/))
  }
  await assert.rejects(servers.save({ id: null, dest: null, input: ssh('gpu-box'), token: 'abc' }), wrong('token', /https/))
  assert.deepEqual(box.writes, [])
  box.protection = async () => 'unavailable'
  await assert.rejects(servers.save({ id: null, dest: null, input: address('https://gpu-box'), token: 'abc' }), wrong('token', /safely/))
  box.protection = async () => { throw new Error('no answer') }
  await assert.rejects(servers.save({ id: null, dest: null, input: address('https://gpu-box'), token: 'abc' }), wrong('token', /safely/))
  assert.deepEqual(box.writes, [])
  await servers.save({ id: null, dest: null, input: address('https://gpu-box') })
  assert.equal(servers.list().length, 2)
  assert.ok(!box.writes.some(([call]) => call === 'secrets.set'))
})

test('a saved token is not used while the key store is not available', async () => {
  const box = backing()
  const servers = await box.open()
  const { id } = await servers.save({ id: null, dest: null, input: address('https://gpu-box'), token: 'abc' })
  assert.equal(await servers.tokenFor(id, 'https://gpu-box'), 'abc')
  box.protection = async () => 'unavailable'
  await assert.rejects(servers.tokenFor(id, 'https://gpu-box'), /could not be read from this computer’s key store/)
})

test('a name that would not fit into a later request is refused', async () => {
  const servers = await backing().open()
  await assert.rejects(servers.save({ id: null, dest: null, input: address('http://gpu-box', 'x'.repeat(5001)) }), wrong('name', /too long/))
})

test('a saved token stays with its address', async () => {
  const box = backing()
  const servers = await box.open()
  const { id, dest } = await servers.save({ id: null, dest: null, input: address('https://gpu-box/a'), token: 'secret-1\n' })
  assert.equal(await servers.tokenFor(id, 'https://gpu-box/a'), 'secret-1')
  for (const url of ['http://gpu-box/a', 'https://gpu-box:444/a', 'https://gpu-box/b', 'https://gpu-box', 'https://other/a']) {
    assert.equal(await servers.tokenFor(id, url), undefined, url)
  }
  assert.equal(await servers.tokenFor(LOCAL_ID, 'http://127.0.0.1:11434'), undefined)
  assert.ok(find(servers, id).hasToken)
  assert.ok(!JSON.stringify([servers.list(), ...box.stored]).includes('secret'))
  assert.ok(!('tokenKey' in find(servers, id)))

  await assert.rejects(servers.save({ id, dest, input: address('http://gpu-box/a') }), wrong('token', /https/))
  for (const url of ['https://other/a', 'https://gpu-box:444/a', 'https://gpu-box/b']) {
    await assert.rejects(servers.save({ id, dest, input: address(url) }), wrong('token', /again/))
  }
  await assert.rejects(servers.save({ id, dest, input: ssh('gpu-box') }), wrong('token'))
  assert.equal(find(servers, id).url, 'https://gpu-box/a')

  const moved = await servers.save({ id, dest, input: address('https://other'), token: 'secret-2' })
  assert.equal(await servers.tokenFor(id, 'https://other'), 'secret-2')
  assert.equal(box.secret.size, 1)
  await servers.save({ id, dest: moved.dest, input: address('http://other'), token: null })
  assert.equal(box.secret.size, 0)
  assert.ok(!find(servers, id).hasToken)
})

test('names and destinations are used once', async () => {
  const servers = await backing().open()
  const add = input => servers.save({ id: null, dest: null, input })
  const first = await add(address('gpu-box:11434', 'GPU box'))
  await assert.rejects(add(address('other', 'gpu box')), wrong('name', /in use/))
  await assert.rejects(add(address('other', 'this computer')), wrong('name', /in use/))
  for (const url of ['http://localhost:11434', 'http://127.0.0.1:11434/', 'http://[::1]:11434']) {
    await assert.rejects(add(address(url)), wrong('address', /This computer/), url)
  }
  await add(address('http://localhost:11435'))
  await assert.rejects(add(address('http://GPU-box:11434/', 'again')), wrong('address', /GPU box/))
  await add(ssh('alice@gpu-box', '', 'by ssh'))
  await assert.rejects(add(ssh('alice@gpu-box', 11434, 'again')), wrong('host', /by ssh/))
  await add(ssh('alice@gpu-box:2222', '', 'other port'))
  await servers.save({ ...first, input: address('gpu-box:11434', 'gpu BOX') })
  assert.equal(find(servers, first.id).name, 'gpu BOX')
})

test('every change of the destination gets a new number', async () => {
  const box = backing()
  const servers = await box.open()
  const first = await servers.save({ id: null, dest: null, input: address('a') })
  const renamed = await servers.save({ ...first, input: address('a', 'Name') })
  assert.equal(renamed.dest, first.dest)
  const second = await servers.save({ ...first, input: address('b', 'Name') })
  const third = await servers.save({ ...second, input: address('a', 'Name') })
  assert.equal(new Set([first.dest, second.dest, third.dest]).size, 3)

  const writes = box.writes.length
  for (const stale of [first, second, { id: 'nobody', dest: first.dest }]) {
    await assert.rejects(servers.save({ ...stale, input: address('c') }), wrong('dest'))
    await assert.rejects(servers.remove(stale.id, stale.dest), wrong('dest'))
    await assert.rejects(servers.select(stale.id, stale.dest), wrong('dest'))
    assert.throws(() => servers.get(stale.id, stale.dest), wrong('dest'))
  }
  assert.equal(box.writes.length, writes)
  assert.equal(servers.get(third.id, third.dest).url, 'http://a')

  const changes = [servers.save({ ...third, input: address('d') }), servers.save({ ...third, input: address('e') }), servers.remove(third.id, third.dest), servers.select(third.id, third.dest)]
  const [fourth] = await Promise.all([changes[0], ...changes.slice(1).map(change => assert.rejects(change, wrong('dest')))])
  assert.equal(servers.get(fourth.id, fourth.dest).url, 'http://d')
})

test('each change of the address or the token gives a server a higher `to`, also after a restart, and a new name does not', async () => {
  const box = backing()
  let servers = await box.open()
  const input = address('https://a')
  const { id, dest } = await servers.save({ id: null, dest: null, input, token: 'x' })
  let { to } = servers.get(id, dest)
  for (const token of ['x', 'x', null, 'x']) {
    await servers.save({ id, dest, input, token })
    servers.close()
    servers = await box.open()
    assert.ok(servers.get(id, dest).to > to)
    ;({ to } = servers.get(id, dest))
  }
  await servers.save({ id, dest, input: { ...input, name: 'Another' } })
  assert.equal(servers.get(id, dest).to, to)
  const { dest: moved } = await servers.save({ id, dest, input: address('https://b'), token: null })
  assert.ok(servers.get(id, moved).to > to)
})

test('This computer cannot be changed, and is selected when nothing else is', async () => {
  const box = backing()
  const servers = await box.open()
  assert.deepEqual(servers.list().map(({ to, ...server }) => server), [{ id: 'local', kind: 'local', name: 'This computer', url: 'http://127.0.0.1:11434', dest: 'local', hasToken: false }])
  assert.equal(servers.selected(), LOCAL_ID)
  await assert.rejects(servers.save({ id: LOCAL_ID, dest: 'local', input: address('a') }), wrong('dest'))
  await assert.rejects(servers.remove(LOCAL_ID, 'local'), wrong('dest'))
  const { id, dest } = await servers.save({ id: null, dest: null, input: address('https://a'), token: 'x' })
  await servers.select(id, dest)
  const again = await box.open()
  assert.equal(again.selected(), id)
  await again.remove(id, dest)
  assert.equal(again.selected(), LOCAL_ID)
  assert.equal(box.secret.size, 0)
  assert.equal((await box.open()).list().length, 1)
})

test('a list that cannot be read is kept aside', async () => {
  const good = { id: 'a', kind: 'address', name: 'a', url: 'http://a', dest: 'd' }
  const box = { id: 'b', kind: 'ssh', name: 'b', sshHost: 'gpu-box', port: 11434, dest: 'd' }
  const list = servers => ({ v: 1, selected: 'local', servers, loose: [] })
  for (const value of ['text', 7, { v: 2 }, list([{ id: 1 }]), list([{ ...good, url: 'ftp://a' }]), list('x'),
    list([{ ...box, sshHost: '-oProxyCommand=x' }]), list([{ ...box, sshHost: 'alice@gpu-box:2222' }]), list([{ ...box, sshHost: 7 }]),
    list([{ ...box, port: '11434' }]), list([null]), list([good, good]), list([{ ...good, id: 'local' }]), list([{ ...good, more: 1 }]),
    list([{ ...good, tokenKey: 'token:1' }]), list(['a', 'b'].map(id => ({ ...good, id, url: 'https://a', tokenKey: 'token:1' }))), list([{ ...good, url: 'https://a', tokenKey: 7 }]),
    { ...list([{ ...good, url: 'https://a', tokenKey: 'token:1' }]), loose: ['token:1'] }, { ...list([]), loose: [null] }]) {
    const box = backing({ servers: value })
    await box.open()
    const servers = await box.open()
    assert.match(servers.problem(), /could not be read/, JSON.stringify(value))
    await servers.select(LOCAL_ID, LOCAL_ID)
    assert.deepEqual(box.writes, [])
    await servers.save({ id: null, dest: null, input: address('b') })
    const kept = [...box.stored].filter(([key]) => key.startsWith('servers.kept.'))
    assert.deepEqual(kept.map(([, v]) => v), [value])
    assert.equal((await box.open()).problem(), null)
    assert.equal([...box.stored.keys()].length, 2)
  }
  const full = backing({ servers: 'text' })
  full.plan = () => { throw new Error('disk full') }
  const servers = await full.open()
  await assert.rejects(servers.save({ id: null, dest: null, input: address('b') }), /disk full/)
  assert.equal(full.stored.get('servers'), 'text')
  full.plan = () => {}
  await servers.save({ id: null, dest: null, input: address('b') })
  assert.equal(full.stored.size, 2)
  for (const more of [{}, { sshUser: 'alice' }, { sshPort: 22 }, { sshHost: 'fe80::1%en0' }, { sshHost: '2001:db8::1', sshPort: 22, sshUser: 'alice' }]) {
    assert.equal((await backing({ servers: list([good, { ...box, ...more }]) }).open()).problem(), null, JSON.stringify(more))
  }
})

test('a list that Orca does not hand out is not written over', async () => {
  const written = []
  const servers = await openServers({
    storage: { get: async () => { throw new Error('unavailable') }, set: async key => { written.push(key) } },
    secrets: {}, protection: async () => 'os-keyring', busy: () => undefined
  })
  assert.match(servers.problem(), /could not be read/)
  await assert.rejects(servers.save({ id: null, dest: null, input: address('b') }), /could not be read/)
  assert.deepEqual(written, [])
})

// Each change of a token is tried with a failure, and with the end of the worker, at every single write.
const changes = {
  add: { token: undefined, change: (servers, at) => servers.save({ ...at, input: address('https://a'), token: 'new' }), after: 'new' },
  replace: { token: 'old', change: (servers, at) => servers.save({ ...at, input: address('https://a'), token: 'new' }), after: 'new' },
  'replace and move': { token: 'old', change: (servers, at) => servers.save({ ...at, input: address('https://b'), token: 'new' }), after: 'new', url: 'https://b' },
  'remove token': { token: 'old', change: (servers, at) => servers.save({ ...at, input: address('https://a'), token: null }), after: undefined },
  'remove server': { token: 'old', change: (servers, at) => servers.remove(at.id, at.dest), after: 'gone' }
}
const names = list => (list.servers ?? []).map(server => server.tokenKey).filter(Boolean)

for (const [name, { token, change, after, url = 'https://a' }] of Object.entries(changes)) {
  const prepare = async () => {
    const box = backing()
    const servers = await box.open()
    const at = await servers.save({ id: null, dest: null, input: address('https://a'), token })
    box.writes.length = 0
    return { box, servers, at }
  }
  const look = async (servers, id) => {
    const server = find(servers, id)
    return server ? `${server.url} ${await servers.tokenFor(id, server.url)}` : 'gone'
  }
  const before = `https://a ${token}`
  const done = after === 'gone' ? 'gone' : `${url} ${after}`
  const total = async () => {
    const { box, servers, at } = await prepare()
    await change(servers, at)
    return box.writes.length
  }

  test(`${name}: a write that fails`, async () => {
    const writes = await total()
    const outcomes = []
    for (let n = 1; n <= writes; n++) {
      const { box, servers, at } = await prepare()
      box.plan = count => { if (count === n) throw new Error('disk full') }
      const result = await change(servers, at).then(() => 'saved', error => error.message)
      const now = await look(servers, at.id)
      assert.equal(now, result === 'saved' ? done : before, `write ${n}: ${result}`)
      if (result !== 'saved') assert.equal(result, 'disk full')
      outcomes.push(result)
      box.plan = () => {}
      const again = await box.open()
      assert.equal(await look(again, at.id), now, `write ${n}, opened again`)
      assert.equal(box.secret.size, names(box.stored.get('servers')).length, `write ${n}: a token is left over`)
      assert.deepEqual(box.stored.get('servers').loose, [])
    }
    // Failures come first, then only cleaning up is left: never a failure after a success.
    assert.match(outcomes.join(), token ? /^(disk full,)+saved,saved$/ : /^disk full,disk full,disk full$/)
  })

  test(`${name}: the worker ends at a write`, async () => {
    const writes = await total()
    const seen = new Set()
    for (let n = 1; n <= writes; n++) {
      for (const order of ['end before', 'end after']) {
        const { box, servers, at } = await prepare()
        box.plan = count => count === n ? order : undefined
        change(servers, at)
        await wait(2)
        box.plan = () => {}
        const again = await box.open()
        const now = await look(again, at.id)
        assert.ok(now === before || now === done, `${order} ${n}: ${now}`)
        seen.add(now)
        assert.equal(again.problem(), null)
        assert.equal(box.secret.size, names(box.stored.get('servers')).length, `${order} ${n}: a token is left over`)
        assert.deepEqual(box.stored.get('servers').loose, [])
      }
    }
    assert.equal(seen.size, 2)
  })
}

test('a token that cannot be deleted is noted, and the list opens', async () => {
  const box = backing()
  const servers = await box.open()
  const at = await servers.save({ id: null, dest: null, input: address('https://a'), token: 'old' })
  box.plan = (n, call) => { if (call === 'secrets.delete') throw new Error('no key store') }
  await servers.save({ ...at, input: address('https://a'), token: null })
  assert.equal(box.stored.get('servers').loose.length, 1)
  const again = await box.open()
  assert.equal(again.list().length, 2)
  assert.equal(box.stored.get('servers').loose.length, 1)
  box.plan = () => {}
  await again.save({ ...at, input: address('https://a', 'New name') })
  assert.equal(box.secret.size, 0)
  assert.deepEqual(box.stored.get('servers').loose, [])
})

test('a key store that gives no token stops the request', async () => {
  const box = backing()
  const first = await box.open()
  const { id } = await first.save({ id: null, dest: null, input: address('https://a'), token: 'old' })
  for (const get of [async () => { throw new Error('locked') }, async () => null, async () => 'text', async () => '7', async () => '{"url":"https://a"}', async () => '{"token":"x"}', async () => '{"token":"x","url":"https://b"}']) {
    const servers = await openServers({
      storage: { get: async key => box.stored.get(key), set: async () => {} },
      secrets: { get }, protection: async () => 'os-keyring', busy: () => undefined
    })
    await assert.rejects(servers.tokenFor(id, 'https://a'), error => error.kind === 'signin' && /key store/.test(error.message), String(get))
  }
})

test('a token that is replaced while it is read is read again', async () => {
  const box = backing()
  const servers = await box.open()
  const at = await servers.save({ id: null, dest: null, input: address('https://a'), token: 'old' })
  let go
  box.read = () => new Promise(resolve => { go = resolve })
  const pending = servers.tokenFor(at.id, 'https://a')
  await wait(1)
  box.read = undefined
  await servers.save({ ...at, input: address('https://a'), token: 'new' })
  go()
  assert.equal(await pending, 'new')
})

test('a token counts as changing while the key store is asked', async () => {
  const box = backing()
  const servers = await box.open()
  const at = await servers.save({ id: null, dest: null, input: address('https://a'), token: 'old' })
  let go
  box.protection = () => new Promise(resolve => { go = resolve })
  const saved = servers.save({ ...at, input: address('https://a'), token: 'new' })
  await wait(1)
  assert.equal(servers.changing(at.id), true)
  go('os-keyring')
  await saved
  assert.equal(servers.changing(at.id), false)
})

test('a token that is no text changes nothing', async () => {
  const box = backing()
  const servers = await box.open()
  const at = await servers.save({ id: null, dest: null, input: address('https://a'), token: 'old' })
  box.writes.length = 0
  for (const token of [false, 0, {}, '']) await assert.rejects(servers.save({ ...at, input: address('https://a'), token }), wrong('token'))
  assert.deepEqual(box.writes, [])
})

test('a selection that cannot be saved is refused', async () => {
  const box = backing()
  const servers = await box.open()
  const at = await servers.save({ id: null, dest: null, input: address('a') })
  box.plan = () => { throw new Error('disk full') }
  await assert.rejects(servers.select(at.id, at.dest), /disk full/)
  assert.equal(servers.selected(), LOCAL_ID)
})

test('an unreadable list is reported until a server was really saved', async () => {
  for (const order of ['fails', 'list fails', 'end before', 'end after']) {
    const box = backing({ servers: 'text' })
    const servers = await box.open()
    box.plan = (n, call, key) => {
      if (order === 'list fails' && key === 'servers') throw new Error('locked')
      if (call === 'secrets.set') { if (order === 'fails') throw new Error('locked'); return order }
    }
    const saving = servers.save({ id: null, dest: null, input: address('https://a'), token: 'x' })
    if (order.endsWith('fails')) {
      await assert.rejects(saving, /locked/)
      await wait(5)
      box.plan = (n, call) => { if (call === 'secrets.set') throw new Error('locked') }
      await assert.rejects(servers.save({ id: null, dest: null, input: address('https://a'), token: 'x' }), /locked/)
    } else await wait(2)
    box.plan = () => {}
    const again = await box.open()
    assert.match(again.problem() ?? '', /could not be read/, order)
    assert.equal(box.secret.size, 0)
    await again.save({ id: null, dest: null, input: address('https://a'), token: 'x' })
    assert.equal((await box.open()).problem(), null)
    assert.equal(box.stored.size, 2)
  }
})

test('a server that is busy keeps its destination and its token', async () => {
  const box = backing()
  const servers = await box.open()
  const at = await servers.save({ id: null, dest: null, input: address('https://a'), token: 'old' })
  const refusedAll = async () => {
    const stored = JSON.stringify(box.stored.get('servers'))
    const busy = wrong('busy', /the pull of gemma3/)
    await assert.rejects(servers.remove(at.id, at.dest), busy)
    await assert.rejects(servers.save({ ...at, input: address('https://b'), token: 'new' }), busy)
    await assert.rejects(servers.save({ ...at, input: address('https://a'), token: 'new' }), busy)
    await assert.rejects(servers.save({ ...at, input: address('https://a'), token: null }), busy)
    assert.equal(JSON.stringify(box.stored.get('servers')), stored)
  }
  box.busy = id => id === at.id ? 'the pull of gemma3' : undefined
  await refusedAll()
  await servers.save({ ...at, input: address('https://a', 'New name') })
  assert.equal(find(servers, at.id).name, 'New name')

  // It becomes busy while the change waits for one before it.
  box.busy = () => undefined
  let go
  box.plan = () => new Promise(resolve => { go = resolve })
  const first = servers.save({ id: null, dest: null, input: address('c') })
  const waiting = servers.remove(at.id, at.dest)
  await wait(1)
  assert.equal(servers.changing(at.id), false)
  box.busy = () => 'the pull of gemma3'
  box.plan = () => {}
  go()
  await first
  await assert.rejects(waiting, wrong('busy'))
  assert.equal(servers.changing(at.id), false)
})

test('a server counts as changing until the change is stored', async () => {
  const box = backing()
  const servers = await box.open()
  const at = await servers.save({ id: null, dest: null, input: address('https://a'), token: 'old' })
  const seen = []
  box.plan = (n, call) => { seen.push([call, servers.changing(at.id)]) }
  await servers.save({ ...at, input: address('https://a'), token: 'new' })
  assert.deepEqual(seen, [['storage.set', true], ['secrets.set', true], ['storage.set', true], ['secrets.delete', false], ['storage.set', false]])
  box.plan = () => { throw new Error('disk full') }
  await assert.rejects(servers.remove(at.id, at.dest), /disk full/)
  assert.equal(servers.changing(at.id), false)
})
