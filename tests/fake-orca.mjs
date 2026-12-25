// A stand-in for the `orca` object of a worker, with Orca's own limits. `request` plays a panel.
// It has no `events`: a worker that listens to a change of project would fail every test.
import assert from 'node:assert/strict'

// Orca takes nothing but JSON: a field that is there without a value makes it refuse the whole.
const copy = value => {
  assert.notEqual(value, undefined, 'not JSON')
  const plain = JSON.parse(JSON.stringify(value))
  assert.deepStrictEqual(value, plain, 'not JSON')
  return plain
}
export const count = value => value && typeof value === 'object' ? 1 + Object.values(value).reduce((sum, part) => sum + count(part), 0) : 0

function store(map, { strings, closed } = {}) {
  return {
    get: async key => map.has(key) ? copy(map.get(key)) : null,
    set: async (key, value) => {
      if (strings) assert.equal(typeof value, 'string')
      assert.ok(!closed, 'nothing can be protected here')
      map.set(key, copy(value))
    },
    delete: async key => { map.delete(key) },
    ...!strings && { keys: async () => [...map.keys()] }
  }
}

// `data` of an earlier one gives a second worker the same storage, as after a restart.
// `limit` is the number of messages that it takes from all panels in 10 s, 120 in Orca. The short times of most tests need more.
export function fakeOrca({ limit = Infinity, protection = 'os-keyring', data = { storage: new Map(), secrets: new Map(), settings: new Map() } } = {}) {
  const handlers = new Map()
  const taken = []
  const refused = []
  let most = 0
  const lines = []
  const sizes = []
  const commands = new Map()
  const notifications = []
  const statusBar = []
  const host = {
    'secrets.protection': () => ({ status: protection }),
    'notifications.show'({ title, body }) {
      assert.ok(title && body)
      notifications.push({ title, body })
      return { delivered: true }
    },
    'statusBar.update'({ id, text, tooltip, tone }) {
      assert.equal(id, 'ollama')
      assert.ok(tooltip.length <= 256, tooltip)
      statusBar.push({ text, tooltip, tone })
      return { ok: true }
    }
  }
  return {
    data,
    sizes,
    refused,
    most: () => most, // in 10 s
    notifications,
    statusBar,
    log: Object.assign(message => { lines.push(String(message)) }, { lines }),
    storage: store(data.storage),
    secrets: store(data.secrets, { strings: true, closed: protection === 'unavailable' }),
    settings: store(data.settings),
    commands: {
      register(id, run) {
        commands.set(id, run)
        return { dispose: () => commands.delete(id) }
      }
    },
    command: async id => commands.get(id)(undefined, { signal: new AbortController().signal }),
    host: {
      has: method => method in host,
      async call(method, params = null) { return host[method](copy(params)) }
    },
    panels: {
      handle(name, handler) {
        assert.ok(!handlers.has(name), name)
        handlers.set(name, handler)
        return { dispose: () => handlers.delete(name) }
      }
    },
    // Each window has a panel with an id of its own, which stays when the panel is closed there and opened again.
    request(name, input = null, { signal, timeoutMs = 30_000, panel = 'panel' } = {}) {
      assert.ok(Buffer.byteLength(JSON.stringify(input)) <= 64 * 1024, `${name}: input too large`)
      assert.ok(timeoutMs <= 120_000)
      const now = performance.now()
      while (taken[0] <= now - 10_000) taken.shift()
      if (taken.length >= limit) {
        refused.push(name)
        return Promise.reject(Object.assign(new Error('rate_limited'), { code: 'rate_limited', retryAfterMs: Math.ceil(taken[0] + 10_000 - now) }))
      }
      if (limit < Infinity) most = Math.max(most, taken.push(now))
      return new Promise((resolve, reject) => {
        const stop = new AbortController()
        const end = code => { reject(Object.assign(new Error(code), { code })); stop.abort() }
        const abort = () => end('cancelled')
        const handler = handlers.get(name)
        if (signal?.aborted) return abort()
        if (!handler) return end('unknown_method')
        const timer = setTimeout(end, timeoutMs, 'timeout')
        signal?.addEventListener('abort', abort, { once: true })
        stop.signal.addEventListener('abort', () => { clearTimeout(timer); signal?.removeEventListener('abort', abort) })
        Promise.resolve(handler(copy(input), { panel: { id: panel, surface: 'panel', contributionId: 'ollama' }, signal: stop.signal })).then(answer => {
          const size = Buffer.byteLength(JSON.stringify(answer))
          sizes.push({ name, size, objects: count(answer) })
          assert.ok(size <= 1024 * 1024, `${name}: answer of ${size} bytes`)
          assert.ok(count(answer) <= 10_000, `${name}: answer of ${count(answer)} objects`)
          resolve(copy(answer))
        }).catch(reject).finally(() => { clearTimeout(timer); signal?.removeEventListener('abort', abort) })
      })
    }
  }
}

// What `orca host list --json` gives for SSH hosts that are connected.
export const connected = (...names) => ({ hosts: names.map(name => ({ kind: 'ssh', name, connected: true })) })

// Orca's command line. `says` is the answer to each call: a result, an error, or a function that gives one.
// While it is `undefined` a call waits until the test settles it.
export function orcaLine(says) {
  const calls = []
  const settle = (call, says) => says instanceof Error ? call.reject(says) : call.resolve(says)
  const run = args => {
    const call = { args, ...Promise.withResolvers() }
    call.promise.catch(() => {})
    calls.push(call)
    if (run.says !== undefined) settle(call, typeof run.says === 'function' ? run.says() : run.says)
    return call.promise
  }
  // Answers every call that waits, and every later one.
  const release = says => {
    run.says = says
    for (const call of calls) settle(call, says)
  }
  return Object.assign(run, { calls, says, release })
}
