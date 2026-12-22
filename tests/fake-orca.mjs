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
const count = value => value && typeof value === 'object' ? 1 + Object.values(value).reduce((sum, part) => sum + count(part), 0) : 0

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
export function fakeOrca({ protection = 'os-keyring', data = { storage: new Map(), secrets: new Map(), settings: new Map() } } = {}) {
  const handlers = new Map()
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
    request(name, input = null, { signal, timeoutMs = 30_000 } = {}) {
      assert.ok(Buffer.byteLength(JSON.stringify(input)) <= 64 * 1024, `${name}: input too large`)
      assert.ok(timeoutMs <= 120_000)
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
        Promise.resolve(handler(copy(input), { panel: { id: 'panel', surface: 'panel', contributionId: 'ollama' }, signal: stop.signal })).then(answer => {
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
