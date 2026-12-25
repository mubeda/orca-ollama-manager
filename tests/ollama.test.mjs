import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { LIMITS, OllamaError, canonicalName, createClient, cutText, redact } from '../worker/ollama.mjs'
import { DONE, model, says, startOllama } from './fake-ollama.mjs'

const TOKEN = 'Secret-Token-123'

async function setup(t, options = {}, client = {}) {
  const server = await startOllama(options)
  const made = createClient({ base: server.url, ...client })
  t.after(() => { made.close(); return server.close() })
  return { server, client: made }
}

// Only `https` addresses take a token, so these tests hand the client an agent that speaks plain HTTP
// for an https address.
function withToken(server, token = TOKEN, more = {}) {
  const agent = () => {
    const made = new http.Agent({ keepAlive: true, maxSockets: 1 })
    made.protocol = 'https:'
    made.createConnection = () => net.connect(server.port, '127.0.0.1')
    return made
  }
  return createClient({ base: server.url.replace('http:', 'https:'), agent, token, ...more })
}

const kind = expected => error => {
  assert.equal(error.kind, expected, error.stack)
  return true
}
const until = async check => {
  for (let i = 0; i < 200 && !check(); i++) await wait(10)
  assert.ok(check(), 'waited 2 s in vain')
}

test('something that is not Ollama is named as such', async t => {
  const { server, client } = await setup(t, { behavior: { '/api/version': { text: '<h1>Hello</h1>' } } })
  await assert.rejects(client.version(), kind('not-ollama'))
  for (const rule of [{ text: '{"version":' }, { body: { version: 7 } }, { body: [] }, { body: { version: 'abc' } }, { body: { version: '1.2hello' } }, { body: { version: '0.5' } }, { text: 'null' }, { status: 404 }]) {
    server.behavior['/api/version'] = rule
    await assert.rejects(client.version(), kind('not-ollama'))
  }
})

test('a program that does not speak HTTP is not Ollama', async t => {
  const other = net.createServer(socket => { socket.on('error', () => {}); socket.end('SSH-2.0-other\r\n') })
  await new Promise(resolve => other.listen(0, '127.0.0.1', resolve))
  t.after(() => other.close())
  const client = createClient({ base: `http://127.0.0.1:${other.address().port}` })
  await assert.rejects(client.version(), kind('not-ollama'))
})

test('a proxy whose server is down is not called something else', async t => {
  const { client } = await setup(t, { behavior: { '/api/version': { status: 502, body: 'Bad Gateway' } } })
  await assert.rejects(client.version(), error => kind('server')(error) && error.status === 502)
})

test('versions before 0.5.0 are too old', async t => {
  for (const [version, passes] of [['0.4.7', false], ['0.0.0', false], ['0.5.0', true], ['0.40.25', true], ['1.0.0-rc1', true]]) {
    const { client } = await setup(t, { version })
    if (passes) assert.equal(await client.version(), version)
    else await assert.rejects(client.version(), error => kind('too-old')(error) && error.message.includes('0.5.0'))
  }
})

test('nothing listens at the address', async () => {
  const client = createClient({ base: 'http://127.0.0.1:1' })
  await assert.rejects(client.version(), kind('unreachable'))
})

test('a redirect is not followed', async t => {
  const target = await startOllama()
  t.after(() => target.close())
  const { client } = await setup(t, { behavior: { '*': { redirect: `${target.url}/api/version` } } })
  await assert.rejects(client.version(), error => kind('redirect')(error) && error.message.includes(new URL(target.url).host))
  assert.equal(target.requests.length, 0)
})

test('401 and 403 ask for a sign-in', async t => {
  for (const status of [401, 403]) {
    const { client } = await setup(t, { behavior: { '*': { status } } })
    await assert.rejects(client.version(), kind('signin'))
  }
})

test('an answer is measured in bytes and ended at the limit', async t => {
  const text = '€'.repeat(6_000_000) // 6 million characters, 18 million bytes
  const { server, client } = await setup(t, { behavior: { '/api/tags': { body: { models: [], text } } } })
  await assert.rejects(client.tags(), kind('too-large'))
  await until(() => server.sockets.size === 0)
})

test('an answer without an end is ended', async t => {
  const { server, client } = await setup(t, { behavior: { '/api/tags': { endless: 'x'.repeat(65_536) } } })
  await assert.rejects(client.tags(), kind('too-large'))
  await until(() => server.sockets.size === 0)
  assert.equal(await client.version(), '0.40.25')
})

test('a silent server ends as timeout, a cancelled request at once', async t => {
  assert.equal(LIMITS.checkMs, 8000)
  const { server, client } = await setup(t, { behavior: { '*': { silent: true } } }, { limits: { ...LIMITS, checkMs: 150 } })
  const start = Date.now()
  await assert.rejects(client.version(), kind('timeout'))
  assert.ok(Date.now() - start < 1000)
  await until(() => server.sockets.size === 0)

  const stop = new AbortController()
  const patient = createClient({ base: server.url })
  t.after(() => patient.close())
  const pending = patient.tags({ signal: stop.signal })
  await until(() => server.requests.length === 2)
  stop.abort()
  await assert.rejects(pending, kind('cancelled'))
  await until(() => server.sockets.size === 0)
  await assert.rejects(patient.tags({ signal: stop.signal }), kind('cancelled'))
  assert.equal(server.requests.length, 2)
})

test('a request that waits for its turn can be cancelled', async t => {
  const { server, client } = await setup(t, { behavior: { '/api/version': { delay: 300 } } })
  const first = client.version()
  const stop = new AbortController()
  const second = client.tags({ signal: stop.signal })
  stop.abort()
  const start = Date.now()
  await assert.rejects(second, kind('cancelled'))
  assert.ok(Date.now() - start < 100)
  await first
  assert.deepEqual(server.requests.map(r => r.path), ['/api/version'])
})

for (const slow of [false, true]) {
  test(`short requests share one connection${slow ? ' that takes 100 ms to be ready' : ''}`, async t => {
    const { server, client } = await setup(t, {}, slow && {
      agent: () => {
        const agent = new http.Agent({ keepAlive: true, maxSockets: 1 })
        const connect = agent.createConnection
        agent.createConnection = (options, ready) => { setTimeout(() => ready(null, connect.call(agent, options)), 100) }
        return agent
      }
    })
    await Promise.all([client.version(), client.tags(), client.ps(), client.version(), client.tags()])
    assert.equal(server.requests.length, 5)
    assert.equal(server.stats.connections, 1)
    assert.equal(server.stats.most, 1)
  })
}

// Its server closes a connection when a second request comes over it.
async function once(t, options) {
  const seen = { connections: 0, requests: 0 }
  const server = http.createServer((request, response) => {
    seen.requests++
    if (request.socket.used) return request.socket.destroy()
    request.socket.used = true
    response.end('{"version":"1.0.0","models":[]}')
  })
  server.on('connection', () => seen.connections++)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const client = createClient({ base: `http://127.0.0.1:${server.address().port}`, ...options })
  t.after(() => { client.close(); server.close() })
  return { client, seen }
}

test('a read whose kept connection was just closed is sent once more, a change is not', async t => {
  const { client, seen } = await once(t)
  await client.version()
  await client.tags()
  assert.equal(seen.connections, 2)
  await assert.rejects(client.unload('gemma3'), kind('lost'))
  assert.equal(seen.connections, 2)
})

test('whether a request may still be sent is asked last, also before the second try', async t => {
  const { client, seen } = await once(t)
  const asked = []
  const first = client.version()
  await assert.rejects(client.version({ when: async () => { asked.push(seen.requests); return asked.length < 3 } }), kind('cancelled'))
  await first
  await wait(50)
  assert.deepEqual([asked, seen], [[1, 1, 2], { connections: 1, requests: 2 }]) // after the first one, once more before it leaves, and after its own first try
})

test('a request whose connection took long is not sent when it may not be sent any more', async t => {
  const agent = () => {
    const agent = new http.Agent({ keepAlive: true, maxSockets: 1 })
    const connect = agent.createConnection
    agent.createConnection = (options, ready) => { setTimeout(() => ready(null, connect.call(agent, options)), 100) }
    return agent
  }
  const { server, client } = await setup(t, {}, { agent })
  let open = true
  const deleted = client.remove('gemma3', { when: async () => open })
  await wait(50)
  open = false
  await assert.rejects(deleted, kind('cancelled'))
  await wait(50)
  assert.deepEqual(server.requests, [])
  await client.version()
})

test('for a request that was given up while it waited for its turn nobody is asked', async t => {
  const { client } = await once(t)
  const stop = new AbortController()
  let asked = 0
  const first = client.version()
  const given = client.version({ signal: stop.signal, when: async () => ++asked })
  stop.abort()
  await assert.rejects(given, kind('cancelled'))
  await first
  await client.version()
  assert.equal(asked, 0)
})

test('the question before the second try counts for the time limit', async t => {
  const { client, seen } = await once(t, { limits: { ...LIMITS, checkMs: 300 } })
  await client.version()
  let asked = 0
  await assert.rejects(client.version({ when: async () => ++asked !== 3 || wait(400, true) }), kind('timeout'))
  assert.equal(seen.requests, 2)
})

test('the second try has only the time that is left', async t => {
  let used = false
  const server = http.createServer((request, response) => {
    if (!used) { used = true; return response.end('{"models":[]}') }
    if (server.late) return
    server.late = setTimeout(() => request.socket.destroy(), 200)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const client = createClient({ base: `http://127.0.0.1:${server.address().port}`, limits: { ...LIMITS, checkMs: 300 } })
  t.after(() => { client.close(); server.close() })
  await client.tags()
  const start = Date.now()
  await assert.rejects(client.version(), kind('timeout'))
  assert.ok(Date.now() - start < 400, `${Date.now() - start} ms`)
})

test('the second try keeps its turn', async t => {
  const paths = []
  const server = http.createServer((request, response) => {
    paths.push(request.url)
    if (paths.length === 2) return void setTimeout(() => request.socket.destroy(), 100)
    if (request.url === '/api/show') return void setTimeout(() => response.end('{}'), 400)
    response.end(request.url === '/api/tags' ? '{"models":[]}' : '{"version":"1.0.0"}')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const client = createClient({ base: `http://127.0.0.1:${server.address().port}`, limits: { ...LIMITS, checkMs: 300 } })
  t.after(() => { client.close(); server.close() })
  await client.tags()
  const start = Date.now()
  const shown = client.version().then(() => Date.now() - start)
  await client.show('gemma3')
  assert.ok(await shown < 300)
  assert.deepEqual(paths, ['/api/tags', '/api/version', '/api/version', '/api/show'])
})

test('only a connection that was just closed is tried again', async t => {
  for (const [end, expected] of [
    [socket => socket.write('SSH-2.0-other\r\n'), 'not-ollama'],
    [(socket, kept) => kept.destroy(new OllamaError('ssh', 'SSH ended.')), 'ssh']
  ]) {
    let connections = 0
    let kept
    const server = http.createServer((request, response) => {
      if (request.socket.used) return end(request.socket, kept)
      request.socket.used = true
      response.end('{"version":"1.0.0","models":[]}')
    })
    server.on('connection', () => connections++)
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    const agent = () => {
      const made = new http.Agent({ keepAlive: true, maxSockets: 1 })
      made.createConnection = options => kept = net.connect(options.port, '127.0.0.1')
      return made
    }
    const client = createClient({ base: `http://127.0.0.1:${server.address().port}`, agent })
    t.after(() => { client.close(); server.closeAllConnections(); server.close() })
    await client.version()
    await assert.rejects(client.tags(), kind(expected))
    assert.equal(connections, 1)
  }
})

test('a pull has a connection of its own and keeps it', async t => {
  const { server, client } = await setup(t)
  await client.version()
  const own = client.own()
  t.after(() => own.close())
  await own.tags()
  const events = []
  await own.pull('gemma3', { onEvent: event => events.push(event.status) })
  assert.deepEqual((await own.tags()).map(m => m.name), ['gemma3'])
  assert.deepEqual(events, ['pulling manifest', 'success'])
  const ports = server.requests.map(r => r.port)
  assert.equal(new Set(ports.slice(1)).size, 1)
  assert.notEqual(ports[0], ports[1])
})

test('after seal() no new connection is opened', async t => {
  const { server, client } = await setup(t, { behavior: { pull: [{ status: 'success' }, 'close'] } })
  const own = client.own()
  t.after(() => own.close())
  await own.pull('gemma3', {})
  own.seal()
  await assert.rejects(own.tags(), kind('lost'))
  assert.equal(server.stats.connections, 1)

  const open = client.own()
  t.after(() => open.close())
  await open.tags()
  open.seal()
  assert.equal((await open.tags()).length, 1)
  assert.equal(server.stats.connections, 2)
})

test('a pull ends as the server says', async t => {
  const { server, client } = await setup(t)
  const pull = script => {
    server.behavior.pull = script
    const own = client.own()
    t.after(() => own.close())
    return own.pull('gemma3', {})
  }
  const progress = { status: 'pulling abc', digest: 'sha256:abc', total: 10, completed: 6 }
  await assert.rejects(pull([progress, { error: 'no space left' }]), error => kind('server')(error) && error.message === 'no space left')
  await assert.rejects(pull([progress, { error: '' }, { status: 'success' }]), kind('server'))
  await assert.rejects(pull([progress, '{"status":"succ']), kind('lost'))
  await assert.rejects(pull([progress]), kind('lost'))
  await assert.rejects(pull([progress, 'close']), kind('lost'))
  await pull([progress, { status: 'success' }, 'close'])
  await pull([progress, '{"status":"success"}'])
  const endless = Date.now()
  const own = client.own()
  server.behavior.pull = [{ status: 'success' }, ...Array(40).fill([{ status: 'more' }, 100]).flat()]
  await own.pull('gemma3', {})
  assert.equal((await own.tags()).length, 1)
  assert.ok(Date.now() - endless < 2000)
  own.close()
  await assert.rejects(pull([`{"status":"${'x'.repeat(1_100_000)}`, 5000]), kind('too-large'))
  server.behavior['/api/pull'] = { status: 404, body: { error: 'file does not exist' } }
  await assert.rejects(pull([]), error => kind('server')(error) && error.status === 404 && error.message === 'file does not exist')
})

test('who listens to a pull cannot change how it ends', async t => {
  const { server, client } = await setup(t, { behavior: { pull: [{ status: 'pulling', total: 'x', more: [1] }] } })
  const events = []
  await assert.rejects(client.own().pull('gemma3', { onEvent: event => { events.push({ ...event }); event.status = 'success' } }), kind('lost'))
  assert.deepEqual(events, [{ status: 'pulling' }])
  server.behavior.pull = [{ status: 'pulling' }]
  await assert.rejects(client.own().pull('gemma3', { onEvent: null }), kind('lost'))
  server.behavior.pull = [{ status: 'success' }]
  const stop = new AbortController()
  await client.own().pull('gemma3', { signal: stop.signal, onEvent: () => stop.abort() })
})

test('an answer that is not what was asked for is no success', async t => {
  const { server, client } = await setup(t, { models: [model('gemma3')] })
  const own = client.own()
  t.after(() => own.close())
  const calls = {
    '/api/tags': () => client.tags(), '/api/ps': () => client.ps(), '/api/show': () => client.show('gemma3'),
    '/api/delete': () => client.remove('gemma3'), '/api/generate': () => own.load('gemma3', {})
  }
  for (const [path, call] of Object.entries(calls)) {
    server.behavior[path] = { text: '<html>Sign in</html>' }
    await assert.rejects(call(), kind('not-ollama'), path)
    for (const text of ['false', 'null', '[]', '7', ...path === '/api/generate' ? ['{}', '{"done":false}'] : []]) {
      server.behavior[path] = { text }
      await assert.rejects(call(), kind('not-ollama'), `${path} ${text}`)
    }
    server.behavior[path] = { body: { error: 'not now' } }
    await assert.rejects(call(), error => kind('server')(error) && error.message === 'not now', path)
  }
  await assert.rejects(client.unload('gemma3'), kind('server'))
  server.behavior['/api/generate'] = { status: 400, body: { error: '"gemma3" does not support generate' } }
  server.behavior['/api/embed'] = { body: {} }
  await assert.rejects(own.load('gemma3', {}), kind('not-ollama'))
  for (const body of [{}, { models: 'x' }, { models: null }, { models: [{ name: 7 }] }]) {
    server.behavior['/api/tags'] = server.behavior['/api/ps'] = { body }
    await assert.rejects(client.tags(), kind('not-ollama'))
    await assert.rejects(client.ps(), kind('not-ollama'))
  }
  server.behavior['/api/ps'] = { body: { models: [1, ['2026-12-01'], { toString: 1 }, 'x'].map(expires_at => ({ name: 'gemma3', expires_at })) } }
  assert.deepEqual((await client.ps()).map(m => m.expires), Array(4).fill(undefined))
})

test('both attempts to load share one time limit', async t => {
  const { client } = await setup(t, { models: [model('embed', { embedding: true })], behavior: { '/api/generate': { delay: 200 }, '/api/embed': { delay: 200 } } }, { limits: { ...LIMITS, longMs: 300 } })
  await assert.rejects(client.own().load('embed', {}), kind('timeout'))
})

test('a refusal ends its connection and does not hold up the next request', async t => {
  let sockets = 0
  const server = http.createServer((request, response) => {
    if (request.url === '/api/version') return response.end('{"version":"1.0.0"}')
    response.writeHead(request.url === '/api/tags' ? 302 : 401, { location: '/', 'content-length': 10_000 })
    response.write('x') // the rest never comes
  })
  server.on('connection', socket => { sockets++; socket.on('close', () => sockets--) })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const client = createClient({ base: `http://127.0.0.1:${server.address().port}` })
  t.after(() => { client.close(); server.close() })
  const start = Date.now()
  await assert.rejects(client.tags(), kind('redirect'))
  await assert.rejects(client.ps(), kind('signin'))
  await client.version()
  assert.ok(Date.now() - start < 1000)
  assert.equal(sockets, 1)
})

test('a connection that cannot be started does not hold up the next one', async t => {
  let fail = true
  const { client } = await setup(t, {}, {
    agent: () => {
      const agent = new http.Agent({ keepAlive: true, maxSockets: 1 })
      const connect = agent.createConnection
      agent.createConnection = (...args) => {
        if (fail) { fail = false; throw new Error('no') }
        return connect.apply(agent, args)
      }
      return agent
    }
  })
  await assert.rejects(client.version(), kind('unreachable'))
  assert.equal(await client.version(), '0.40.25')
})

test('a pull that hears nothing ends, one that hears something goes on', async t => {
  const { server, client } = await setup(t, { behavior: { pull: [{ status: 'a' }, 400, { status: 'b' }, 400, { status: 'c' }, 400, { status: 'success' }] } })
  const own = client.own()
  await own.pull('gemma3', { silenceMs: 1000 })
  server.behavior.pull = [{ status: 'a' }, 5000]
  await assert.rejects(own.pull('gemma3', { silenceMs: 200 }), kind('timeout'))
  await until(() => server.sockets.size === 0)
})

test('the parts of a line may arrive one after another', async t => {
  const { client } = await setup(t, { behavior: { pull: ['{"status":"pul', 20, 'ling €"}\n{"sta', 20, 'tus":"success"}\n'] } })
  const events = []
  await client.own().pull('gemma3', { onEvent: event => events.push(event.status) })
  assert.deepEqual(events, ['pulling €', 'success'])
})

test('models, memory, details, loading and deleting', async t => {
  const { server, client } = await setup(t, {
    models: [model('gemma3:4b'), model('big:cloud', { remote_host: 'https://ollama.com', remote_model: 'big' }), model('embed', { embedding: true }), { name: 7 }]
  })
  const [first, remote, ...rest] = await client.tags()
  assert.deepEqual(first, {
    name: 'gemma3:4b', digest: server.models[0].digest, size: 1_000_000, modified: '2026-01-02T03:04:05Z',
    family: 'gemma3', parameters: '4B', quantization: 'Q4_K_M', remote: false
  })
  assert.equal(remote.remote, true)
  assert.equal(rest.length, 1)

  const own = client.own()
  t.after(() => own.close())
  await own.load('gemma3:4b', { keepAlive: -1 })
  await own.load('embed', { keepAlive: '5m' })
  await own.load('gemma3:4b', { keepAlive: null })
  assert.deepEqual(server.requests.slice(-4).map(r => [r.path, r.body.keep_alive]), [
    ['/api/generate', -1], ['/api/generate', '5m'], ['/api/embed', '5m'], ['/api/generate', undefined]
  ])
  await own.load('gemma3:4b', { keepAlive: -1 })
  const memory = await client.ps()
  assert.deepEqual(memory.map(m => [m.name, m.vram, m.context]), [['embed', 1_000_000, 4096], ['gemma3:4b', 1_000_000, 4096]])
  assert.equal(memory[1].expires, null)
  assert.ok(Date.parse(memory[0].expires) > Date.now())
  await client.unload('gemma3:4b')
  assert.deepEqual((await client.ps()).map(m => m.name), ['embed'])

  const details = await client.show('gemma3:4b')
  assert.equal(details.context, 131072)
  assert.equal(details.format, 'gguf')
  assert.ok(!('capabilities' in details) && !('license' in details))
  await client.remove('gemma3:4b')
  await assert.rejects(client.show('gemma3:4b'), error => kind('server')(error) && error.status === 404)
  await assert.rejects(client.remove('gemma3:4b'), error => kind('server')(error) && error.message.includes('not found'))
})

test('a path in the address is kept', async t => {
  const server = await startOllama()
  const client = createClient({ base: `${server.url}/ollama` })
  t.after(() => { client.close(); return server.close() })
  await client.version()
  assert.equal(server.requests[0].path, '/ollama/api/version')
})

test('an https address needs an agent, and a token needs https', () => {
  assert.throws(() => createClient({ base: 'https://gpu-box' }), /agent/)
  assert.throws(() => createClient({ base: 'http://gpu-box:11434', token: TOKEN }), /https/)
})

test('a server that repeats the token does not get it into an answer', async t => {
  const server = await startOllama({ token: TOKEN })
  const client = withToken(server)
  t.after(() => { client.close(); return server.close() })
  const clean = value => assert.ok(!JSON.stringify(value).toLowerCase().includes('secret'), JSON.stringify(value).slice(0, 300))
  const failure = async promise => {
    const error = await promise.then(() => assert.fail('did not fail'), e => e)
    clean([error.message, error.stack, String(error.cause)])
    return error
  }
  server.behavior['/api/version'] = { body: { version: `1.0.0-${TOKEN}` } }
  clean(await client.version())

  server.models.push(model('good', { details: { family: `f ${TOKEN}` } }), model(`bad-${TOKEN}`), model('worse', { digest: `sha256:${TOKEN}` }))
  const models = await client.tags()
  clean(models)
  assert.deepEqual(models.map(m => m.name), ['good'])
  assert.equal(models.hidden, 2)

  server.models[0].show = { license: `x${TOKEN}`, template: TOKEN, parameters: TOKEN, capabilities: [TOKEN] }
  const details = await client.show('good')
  clean(details)
  assert.equal(details.license, 'x[token]')

  server.behavior['/api/tags'] = { status: 500, body: { error: `${'x'.repeat(1990)}${TOKEN}` } }
  const error = await failure(client.tags())
  assert.ok(error.message.length <= 2000)
  for (const host of [TOKEN, TOKEN.toUpperCase()]) {
    server.behavior['/api/tags'] = { redirect: `https://${host}.example/` }
    assert.match((await failure(client.tags())).message, /redirects/)
  }

  const own = client.own()
  t.after(() => own.close())
  const events = []
  server.behavior.pull = [{ status: `pulling ${TOKEN}`, digest: TOKEN, [TOKEN]: 1 }, { error: `denied ${TOKEN}` }]
  await failure(own.pull('good', { onEvent: event => events.push(event) }))
  assert.equal(events.length, 1)
  clean(events)
})

test('texts are cut by the size they have as JSON', () => {
  const size = text => Buffer.byteLength(JSON.stringify(text)) - 2
  for (const text of ['a'.repeat(50), '€'.repeat(50), '\u0001'.repeat(50), '"\\\n'.repeat(50), '😀'.repeat(50), '\ud800'.repeat(50), 'aé€😀\u0007"'.repeat(20)]) {
    const cut = cutText(text, 40)
    assert.ok(size(cut) <= 40 && size(cut) > 40 - 6, `${size(cut)} for ${JSON.stringify(cut)}`)
    assert.ok(text.startsWith(cut))
    assert.equal(cutText(text, 1000), text)
  }
  assert.equal(redact('a b a', 'a'), '[token] b [token]')
  assert.equal(redact('a b a', undefined), 'a b a')
})

test('names that mean the same model', () => {
  const same = ['gemma3', 'gemma3:latest', 'Gemma3', 'library/gemma3:latest', 'registry.ollama.ai/library/gemma3:latest', ' gemma3 ']
  assert.deepEqual([...new Set(same.map(canonicalName))], ['registry.ollama.ai/library/gemma3:latest'])
  const others = ['gemma3:4b', 'me/gemma3', 'localhost:5000/library/gemma3'].map(canonicalName)
  assert.equal(new Set([...others, canonicalName('gemma3')]).size, 4)
  assert.equal(others[2], 'localhost:5000/library/gemma3:latest')
})

// A chat

const ASKED = { model: 'gemma3:4b', messages: [{ role: 'user', content: 'Hi' }] }
const think = text => ({ message: { role: 'assistant', content: '', thinking: text }, done: false })
const lines = (...texts) => texts.map(says)

// What a chat gives, and how it ends.
async function chat(client, { signal } = {}) {
  const own = client.own()
  const heard = { texts: [], thought: [] }
  try {
    const stats = await own.chat(ASKED, { signal, onText: text => heard.texts.push(text), onThinking: bytes => heard.thought.push(bytes) })
    return { ...heard, stats }
  } catch (error) {
    return { ...heard, error }
  } finally { own.close() }
}

test('an answer comes in parts, thinking is only counted, and the last line has the numbers', async t => {
  const { server, client } = await setup(t, { models: [model('gemma3:4b')], behavior: { chat: [think('hm'), think('é'), ...lines('Hello', ' there'), DONE] } })
  assert.deepEqual(await chat(client), { texts: ['Hello', ' there'], thought: [2, 2], stats: { tokens: 120, perSecond: 30, seconds: 6.2 } })
  assert.deepEqual(server.requests.at(-1).body, { ...ASKED, stream: true })
  for (const [last, stats] of [
    [{ done: true }, null], [{ done: true, eval_count: '120', total_duration: 'x' }, null], [{ ...DONE, eval_count: undefined }, { seconds: 6.2 }],
    [{ ...DONE, eval_duration: 0 }, { tokens: 120, seconds: 6.2 }], [{ ...DONE, eval_count: 0, eval_duration: 0 }, { tokens: 0, seconds: 6.2 }],
    [{ ...DONE, eval_duration: -4e9 }, { tokens: 120, seconds: 6.2 }], [{ ...DONE, eval_duration: 1e-305 }, { tokens: 120, seconds: 6.2 }],
    [{ done: true, eval_count: -12, eval_duration: -1e9, total_duration: -2e9 }, null], [{ ...DONE, total_duration: 'x' }, { tokens: 120, perSecond: 30 }]
  ]) {
    server.behavior.chat = [says('Hello'), last]
    assert.deepEqual(await chat(client), { texts: ['Hello'], thought: [], stats })
  }
  server.behavior.chat = ['{"message":{"content":"One"},"done":true}\n', says('Two')]
  assert.deepEqual((await chat(client)).texts, ['One']) // text of the last line counts, what comes after it does not
})

test('a token that arrives in parts is masked, also in an error, and thinking stays hidden when the token is a part of its mark', async t => {
  const { server } = await setup(t, { models: [model('gemma3:4b')] })
  const text = `My key is ${TOKEN}.`
  for (let cut = 11; cut < text.length - 1; cut++) {
    server.behavior.chat = [says(text.slice(0, cut)), 2, says(text.slice(cut)), DONE]
    const client = withToken(server)
    const { texts } = await chat(client)
    client.close()
    assert.equal(texts.join(''), 'My key is [token].')
    assert.equal(texts[0], 'My key is ', 'no part of the token is given before it is known')
  }
  server.behavior.chat = [says('a'), { error: `no ${TOKEN} here` }]
  const other = withToken(server)
  assert.equal((await chat(other)).error.message, 'no [token] here')
  other.close()

  const thinks = '<think>hidden</think>visible'
  for (let cut = 0; cut < thinks.length; cut++) {
    server.behavior.chat = [...lines(thinks.slice(0, cut), thinks.slice(cut)), DONE]
    const client = withToken(server, 'think')
    const { texts, thought } = await chat(client)
    client.close()
    assert.deepEqual([texts.join(''), thought.reduce((sum, bytes) => sum + bytes)], ['visible', 6])
  }
})

test('an error in what listens to an answer or a pull ends that request, and nothing else', async t => {
  const { client } = await setup(t, { models: [model('m')], behavior: { chat: [says('One'), says(' two'), DONE], pull: [{ status: 'one' }, { status: 'two' }, { status: 'success' }] } })
  const own = client.own()
  t.after(() => own.close())
  const boom = () => { throw new TypeError('One') }
  await assert.rejects(own.chat({ model: 'm', messages: [] }, { onText: boom, onThinking() {} }), TypeError)
  await assert.rejects(own.pull('m', { onEvent: boom }), TypeError)
})

test('an answer that fails says how, without a word of the answer', async t => {
  const { server, client } = await setup(t, { models: [model('gemma3:4b')] }, { limits: { ...LIMITS, lineBytes: 1000 } })
  for (const [script, expected] of [
    [[says('private'), { error: 'out of memory' }], 'server'], [[says('private'), 'close'], 'lost'], [[says('private')], 'lost'],
    [[says('private'), 'private, no JSON\n', DONE], 'lost'], [[says('private'), says('private'.repeat(200)), DONE], 'too-large']
  ]) {
    server.behavior.chat = script
    const { texts, error } = await chat(client)
    kind(expected)(error)
    assert.deepEqual(texts, ['private'])
    assert.ok(!error.message.includes('private'), error.message)
  }
  server.models.length = 0
  const { error } = await chat(client)
  assert.deepEqual([error.kind, error.status, error.message], ['server', 404, "model 'gemma3:4b' not found"])
})

test('an answer without text in its time ends, first the long one, then the short one', async t => {
  const { server, client } = await setup(t, { models: [model('gemma3:4b')] }, { limits: { ...LIMITS, longMs: 900, silenceMs: 300 } })
  const nothing = Array.from({ length: 40 }, () => [says(''), 50]).flat()
  for (const [script, texts, least] of [
    [[5000], [], 850], [nothing, [], 850], [[says('a'), 5000], ['a'], 250], [[says('a'), ...nothing], ['a'], 250], [[think('a'), 5000], [], 250]
  ]) {
    server.behavior.chat = script
    const start = performance.now()
    const heard = await chat(client)
    kind('timeout')(heard.error)
    const spent = performance.now() - start
    assert.ok(spent > least && spent < least + 1000, `${spent} ms`)
    assert.deepEqual(heard.texts, texts)
  }
  // The model takes longer to load than a pause may be, and thinking counts as a sign of life.
  server.behavior.chat = [600, think('a'), 200, think('b'), 200, says('c'), 200, DONE]
  assert.deepEqual((await chat(client)).texts, ['c'])
})

test('a chat does not follow a redirect', async t => {
  const { server: other } = await setup(t)
  const { server, client } = await setup(t, { behavior: { '/api/chat': { redirect: `${other.url}/api/chat` } } })
  kind('redirect')((await chat(client)).error)
  assert.deepEqual([server.requests.length, other.requests.length], [1, 0])
})

test('a chat that is ended closes its connection and gives nothing that it held back', async t => {
  const { server } = await setup(t, { models: [model('gemma3:4b')], behavior: { chat: [says('a Secret'), 5000] } })
  const client = withToken(server)
  t.after(client.close)
  const stop = new AbortController()
  const own = client.own()
  t.after(own.close)
  const texts = []
  const going = own.chat(ASKED, { signal: stop.signal, onText: text => { texts.push(text); setTimeout(() => stop.abort(), 50) } })
  await assert.rejects(going, kind('cancelled'))
  await until(() => server.sockets.size === 0)
  assert.deepEqual(texts, ['a '])
  // Who hears the last text can still end it.
  server.behavior.chat = [{ ...DONE, message: { content: 'b Secret' } }]
  const last = new AbortController()
  await assert.rejects(client.own().chat(ASKED, { signal: last.signal, onText: text => { texts.push(text); last.abort() } }), kind('cancelled'))
  assert.deepEqual(texts, ['a ', 'b '])
})

test('the list says whether a model can chat, where the server tells', async t => {
  const { client } = await setup(t, { models: [model('a', { capabilities: ['completion', 'vision'] }), model('b', { capabilities: ['embedding'] }), model('c')] })
  assert.deepEqual((await client.tags()).map(({ chat }) => chat), [true, false, undefined])
})

test('a token that is a part of a word of the server changes nothing about what a model can do', async t => {
  const { server } = await setup(t, { models: [model('one', { capabilities: ['completion'] })], token: 'let' })
  const client = withToken(server, 'let')
  t.after(() => client.close())
  assert.equal((await client.tags())[0].chat, true)
})
