// A stand-in for the `orca` object of a worker, with Orca's own limits. `request` plays a panel.
// It has no `events`: a worker that listens to a change of project would fail every test.
import assert from 'node:assert/strict'

const copy = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value))
const count = value => value && typeof value === 'object' ? 1 + Object.values(value).reduce((sum, part) => sum + count(part), 0) : 0

function store(map, strings) {
  return {
    get: async key => copy(map.get(key)) ?? null,
    set: async (key, value) => {
      if (strings) assert.equal(typeof value, 'string')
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
  return {
    data,
    sizes,
    notifications: [],
    statusBar: [],
    log: Object.assign(message => { lines.push(String(message)) }, { lines }),
    storage: store(data.storage),
    secrets: store(data.secrets, true),
    settings: store(data.settings),
    commands: { register: () => ({ dispose() {} }) },
    host: {
      async call(method) {
        assert.equal(method, 'secrets.protection')
        return { status: protection }
      }
    },
    panels: {
      handle(name, handler) {
        assert.ok(!handlers.has(name), name)
        handlers.set(name, handler)
        return { dispose: () => handlers.delete(name) }
      }
    },
    request(name, input, { signal, timeoutMs = 30_000 } = {}) {
      assert.ok(Buffer.byteLength(JSON.stringify(input ?? null)) <= 64 * 1024, `${name}: input too large`)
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
