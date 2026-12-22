import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import tls from 'node:tls'
import { fileURLToPath } from 'node:url'
import { createClient } from '../worker/ollama.mjs'
import { createTlsAgent, systemVerify } from '../worker/trust.mjs'
import { makeAuthority, selfSigned } from './certificates.mjs'
import { model, startOllama } from './fake-ollama.mjs'
import { until } from './plugin.mjs'

const HOST = 'gpu-box.test'
const TOKEN = 'secret-token-123'
const folder = mkdtempSync(join(tmpdir(), 'ollama-manager-trust-'))
after(() => rmSync(folder, { recursive: true, force: true }))
const authority = makeAuthority()
const good = authority.issue({ dns: [HOST] })
const lookup = (host, options, done) => options.all ? done(null, [{ address: '127.0.0.1', family: 4 }]) : done(null, '127.0.0.1', 4)
let files = 0

// Each system with a switch for its answer: 'ok', 'refused', 'hang', or 'gone' for no check at all.
const systems = {
  ...Object.fromEntries(['darwin', 'win32'].map(platform => [platform, () => {
    const file = join(folder, `answer-${files++}`)
    const program = [process.execPath, fileURLToPath(new URL('fake-verify.mjs', import.meta.url)), file]
    return {
      set(answer) {
        writeFileSync(file, answer)
        program[0] = answer === 'gone' ? join(folder, 'no-such-program') : process.execPath
      },
      runs: () => existsSync(`${file}.runs`) && JSON.parse(readFileSync(`${file}.runs`, 'utf8')),
      asked: () => existsSync(`${file}.log`) ? readFileSync(`${file}.log`, 'utf8').trim().split('\n').map(line => JSON.parse(line)) : [],
      agent: () => createTlsAgent({ platform, verify: systemVerify({ platform, program, timeoutMs: 4000 }), lookup })
    }
  }])),
  linux: () => {
    const file = join(folder, `bundle-${files++}.crt`)
    return {
      set(answer) {
        if (answer === 'gone') rmSync(file, { force: true })
        else writeFileSync(file, answer === 'ok' ? other.cert + authority.cert : other.cert)
      },
      agent: () => createTlsAgent({ platform: 'linux', bundles: [join(folder, 'missing.crt'), file], lookup })
    }
  }
}
const other = makeAuthority()

// Answers one request per connection and counts what arrives after the handshake.
async function countingServer(t, identity) {
  const counted = { bytes: 0, connections: 0, open: 0 }
  const server = tls.createServer(identity, socket => {
    socket.on('error', () => {})
    socket.on('data', data => {
      counted.bytes += data.length
      socket.end('HTTP/1.1 200 OK\r\ncontent-length: 21\r\nconnection: close\r\n\r\n{"version":"0.40.25"}')
    })
  })
  server.on('connection', socket => {
    counted.connections++
    counted.open++
    socket.on('close', () => counted.open--)
  })
  server.on('tlsClientError', () => {})
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  return Object.assign(counted, { port: server.address().port })
}

function client(t, port, agent, host = HOST) {
  const made = createClient({ base: `https://${host}:${port}`, agent: () => agent, token: TOKEN })
  t.after(() => made.close())
  return made
}

const refused = (reason = /./) => error => {
  assert.equal(error.kind, 'certificate', error.stack)
  assert.match(error.message, reason)
  return true
}

for (const [platform, make] of Object.entries(systems)) {
  test(`${platform}: a trusted authority passes, with its host name or its IP address`, async t => {
    const system = make()
    system.set('ok')
    const server = await startOllama({ tls: good })
    t.after(() => server.close())
    const named = client(t, server.port, system.agent())
    assert.equal(await named.version(), '0.40.25')
    await named.tags()
    assert.equal(server.requests.length, 2)
    assert.equal(server.requests[0].headers.authorization, `Bearer ${TOKEN}`)
    assert.equal(server.stats.connections, 1)
    if (system.asked) assert.deepEqual(system.asked(), [{ host: platform === 'darwin' ? HOST : null, count: 2 }])

    const address = await startOllama({ tls: authority.issue({ ip: ['127.0.0.1'] }) })
    t.after(() => address.close())
    assert.equal(await client(t, address.port, system.agent(), '127.0.0.1').version(), '0.40.25')
  })

  test(`${platform}: every refusal comes before a byte of the request`, async t => {
    const system = make()
    const refuse = async (identity, answer, reason) => {
      system.set(answer)
      const server = await countingServer(t, identity)
      await assert.rejects(client(t, server.port, system.agent()).version(), refused(reason))
      await until(() => server.open === 0)
      assert.equal(server.bytes, 0)
    }
    await refuse(selfSigned(HOST), 'refused', /not trust/)
    await refuse(good, 'refused', platform === 'linux' ? /not trust/ : /not trust.*\([A-Za-z_, ]+\)\.$/)
    await refuse(good, 'gone', /could not/)
    if (system.asked) {
      const before = system.asked().length
      await refuse(authority.issue({ dns: ['other.test'] }), 'ok', /another host/)
      assert.equal(system.asked().length, before)
      await refuse(good, 'hang', /in time/)
      if (platform === 'win32') await refuse(good, 'ok, but failed', /could not/)
    } else {
      await refuse(authority.issue({ dns: ['other.test'] }), 'ok', /another host/)
    }
  })

  for (const answer of ['refused', 'gone']) {
    test(`${platform}: a new connection is refused after the check says "${answer}"`, async t => {
      const system = make()
      system.set('ok')
      const server = await countingServer(t, good)
      const made = client(t, server.port, system.agent())
      await made.version()
      await made.version()
      const before = server.bytes
      assert.equal(server.connections, 2)
      system.set(answer)
      await assert.rejects(made.version(), refused())
      await wait(20)
      assert.equal(server.bytes, before)
      system.set('ok')
      await made.version()
    })
  }
}

test('the first file of authorities counts, also when it is empty or cannot be read', async t => {
  const [empty, directory, trusted] = ['empty.crt', 'directory.crt', 'trusted.crt'].map(name => join(folder, name))
  writeFileSync(empty, '')
  mkdirSync(directory)
  writeFileSync(trusted, authority.cert)
  const server = await countingServer(t, good)
  for (const first of [empty, directory]) {
    const agent = createTlsAgent({ platform: 'linux', bundles: [first, trusted], lookup })
    await assert.rejects(client(t, server.port, agent).version(), refused(/could not/))
  }
  assert.equal(server.bytes, 0)
})

for (const platform of ['darwin', 'win32']) {
  test(`${platform}: a cancelled request ends the system's program and leaves no file`, async t => {
    const system = systems[platform]()
    system.set('hang')
    const server = await countingServer(t, good)
    const stop = new AbortController()
    const pending = client(t, server.port, system.agent()).version({ signal: stop.signal })
    pending.catch(() => {})
    for (let i = 0; i < 400 && !system.runs(); i++) await wait(5)
    const { pid, folder } = system.runs()
    stop.abort()
    await assert.rejects(pending, error => error.kind === 'cancelled')
    const start = Date.now()
    const runs = () => { try { return process.kill(pid, 0) } catch { return false } }
    await until(() => !runs() && !(folder && existsSync(folder)))
    assert.ok(Date.now() - start < 3000) // the program's own limit is 4 s
  })
}

test('a request that is cancelled before its connection is begun', async t => {
  const server = await countingServer(t, good)
  const file = join(folder, 'cancelled.crt')
  writeFileSync(file, authority.cert)
  for (const later of [() => {}, () => new Promise(setImmediate)]) {
    const stop = new AbortController()
    const pending = client(t, server.port, createTlsAgent({ platform: 'linux', bundles: [file], lookup })).version({ signal: stop.signal })
    await Promise.resolve()
    await Promise.resolve()
    await later()
    stop.abort()
    await assert.rejects(pending, error => error.kind === 'cancelled')
  }
  await wait(50)
  assert.equal(server.bytes, 0)
  assert.equal(server.open, 0)
})

test('a connection that ends during the check is no verdict on the certificate', async t => {
  const server = tls.createServer(good, socket => { socket.on('error', () => {}); setTimeout(() => socket.destroy(), 20) })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const agent = createTlsAgent({ platform: 'darwin', verify: async () => { await wait(200); return null }, lookup })
  await assert.rejects(client(t, server.address().port, agent).version(), error => error.kind === 'lost')
})

test('a client that is closed in the moment the check passes keeps no connection', async t => {
  const server = await countingServer(t, good)
  for (let turns = 0; turns < 12; turns++) {
    const made = createClient({
      base: `https://${HOST}:${server.port}`, token: TOKEN,
      agent: () => createTlsAgent({
        platform: 'darwin', lookup,
        async verify() {
          let later = Promise.resolve()
          for (let i = 0; i < turns; i++) later = later.then(() => {})
          later.then(() => made.close())
          return null
        }
      })
    })
    await assert.rejects(made.version(), error => error.kind === 'cancelled')
  }
  await wait(50)
  assert.equal(server.connections, 12)
  assert.equal(server.open, 0)
  assert.equal(server.bytes, 0)
})

test('every request of the client waits for the check, and can be cancelled meanwhile', async t => {
  const calls = {
    version: c => signal => c.version({ signal }),
    tags: c => signal => c.tags({ signal }),
    ps: c => signal => c.ps({ signal }),
    show: c => signal => c.show('gemma3', { signal }),
    remove: c => signal => c.remove('gemma3', { signal }),
    unload: c => signal => c.unload('gemma3', { signal }),
    'own tags': c => signal => c.own().tags({ signal }),
    pull: c => signal => c.own().pull('gemma3', { signal }),
    load: c => signal => c.own().load('gemma3', { signal })
  }
  const server = await countingServer(t, good)
  let check = wait(200)
  let asked = 0
  const agent = () => createTlsAgent({ platform: 'darwin', verify: async () => { asked++; await check; return 'refused' }, lookup })
  const clients = Object.entries(calls).map(([name, call]) => [name, call, createClient({ base: `https://${HOST}:${server.port}`, agent, token: TOKEN })])
  await Promise.all(clients.map(([name, call, made]) => assert.rejects(call(made)(), refused(), name)))
  // This check ends only after every request was cancelled.
  const held = Promise.withResolvers()
  check = held.promise
  asked = 0
  const stop = new AbortController()
  const pending = clients.map(([name, call, made]) => assert.rejects(call(made)(stop.signal), error => error.kind === 'cancelled', name))
  for (const each of pending) each.catch(() => {}) // the wait can fail before they are looked at
  try {
    await until(() => asked === clients.length)
    stop.abort()
    await Promise.all(pending)
  } finally {
    stop.abort()
    for (const [,, made] of clients) made.close()
    held.resolve()
  }
  await wait(250)
  assert.equal(server.bytes, 0)
  assert.equal(server.open, 0)
})

test('a server without TLS and one that never answers the handshake', async t => {
  const plain = await startOllama()
  t.after(() => plain.close())
  const agent = () => createTlsAgent({ platform: 'darwin', verify: async () => null, lookup })
  await assert.rejects(client(t, plain.port, agent()).version(), error => error.kind === 'unreachable')
  const net = await import('node:net')
  const sockets = new Set()
  const silent = net.createServer(socket => { sockets.add(socket); socket.resume(); socket.on('close', () => sockets.delete(socket)); socket.on('error', () => {}) })
  await new Promise(resolve => silent.listen(0, '127.0.0.1', resolve))
  t.after(() => silent.close())
  const made = createClient({ base: `https://${HOST}:${silent.address().port}`, agent, limits: { answerBytes: 1e6, checkMs: 150 } })
  await assert.rejects(made.version(), error => error.kind === 'timeout')
  await wait(50)
  assert.equal(sockets.size, 0)
})

test('models arrive over a checked connection', async t => {
  const server = await startOllama({ tls: good, models: [model('gemma3')], token: TOKEN })
  t.after(() => server.close())
  const made = createClient({ base: `https://${HOST}:${server.port}`, agent: () => createTlsAgent({ platform: 'darwin', verify: async () => null, lookup }), token: TOKEN })
  t.after(() => made.close())
  const own = made.own()
  await own.pull('me/new', {})
  assert.equal((await own.tags()).length, 2)
  own.close()
  assert.equal(server.stats.connections, 1)
})

// Without a stand-in: the program or the file that this computer really has.
test(`the check of this computer (${process.platform}) refuses a self-signed certificate`, async t => {
  const server = await countingServer(t, selfSigned(HOST))
  await assert.rejects(client(t, server.port, createTlsAgent({ lookup })).version(), refused(/not trust/))
  assert.equal(server.bytes, 0)
})
