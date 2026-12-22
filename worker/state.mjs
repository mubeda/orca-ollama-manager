import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { cancelled, canonicalName } from './ollama.mjs'
import { InputError, LOCAL_ID, sshAddress } from './servers.mjs'

export const TIMINGS = {
  presentMs: 50_000, // a page's oldest `present` is answered, Orca would end it after 120 s
  stateMs: 25_000, // `state` is answered without a change
  gapMs: 250, // between two answers to `state`
  memoryMs: 5_000,
  checkMs: 30_000,
  startMs: 3000, // in which a panel that was open is drawn again after a start
  barMs: 60_000 // the item in the status bar is sent again
}
const PART = { bytes: 498 * 1024, items: 1990 }
const VERSIONS = 8
const MOST_MODELS = 2000
const MOST_TEXT = 2000

const STATES = { signin: 'sign-in', 'not-ollama': 'not-ollama', 'too-old': 'too-old' }
const NEXT = { signin: 'token', 'not-ollama': 'address', 'too-old': 'update', redirect: 'address', certificate: 'certificate' }

// These say something about the server, any other failure only about one answer.
const AWAY = ['unreachable', 'timeout', 'lost', 'signin', 'redirect', 'certificate']

// `is` is the full name of a model, a little longer than the name, and has to stay whole to tell two models apart.
const cut = item => Object.fromEntries(Object.entries(item).map(([key, value]) => [key, typeof value === 'string' ? value.slice(0, key === 'is' ? MOST_TEXT + 100 : MOST_TEXT) : value]))
const pause = (ms, signal) => delay(Math.max(0, ms), undefined, { signal }).catch(() => {})
const nothing = () => ({ items: [], total: 0, size: null, readAt: null, stale: false, note: null, read: 0 })

// Waits for `promise`, but no longer than until `signal` aborts.
export function unless(signal, promise, reason = cancelled) {
  const { promise: end, reject } = Promise.withResolvers()
  const stop = () => reject(reason())
  if (signal.aborted) stop()
  signal.addEventListener('abort', stop)
  return Promise.race([end, promise]).finally(() => signal.removeEventListener('abort', stop))
}

// What the page shows: the servers with their states, the models of the selected one, and the lists
// that other parts hand in with `show`. Servers are asked only while a page is open.
export function createState({ servers, connect, now = Date.now, timings = TIMINGS, problem = servers.problem, onError = () => {} }) {
  const worker = randomUUID()
  const pages = new Map()
  const entries = new Map() // what is known about a server, for one destination and token
  const shown = { running: [], operations: [] }
  const versions = { servers: [], running: [], operations: [], models: [], memory: [] }
  const listeners = { change: new Set(), pages: new Set() }
  const ended = new AbortController()
  let revision = 1
  let bell = Promise.withResolvers()
  let open // aborts when the last page closes
  let follow // the selected server that is read again and again, { id, controller }

  const background = promise => { promise.catch(onError) }
  const on = (set, fn) => { set.add(fn); return () => set.delete(fn) }

  function changed() {
    revision++
    bell.resolve()
    bell = Promise.withResolvers()
    for (const fn of listeners.change) fn()
  }

  // Entries

  function drop(id) {
    const entry = entries.get(id)
    entries.delete(id)
    entry?.connection?.then(connection => connection.close(), () => {})
    entry?.gone.abort()
  }

  function entryOf({ id, dest }) {
    const known = entries.get(id)
    if (known?.dest === dest) return known
    drop(id)
    const entry = {
      id, dest, gone: new AbortController(), reads: 0, changed: 0, memoryAt: 0, visitedAt: 0, models: nothing(), memory: nothing(),
      status: { state: 'not-checked', reason: null, next: null, version: null, checkedAt: null, stale: false }
    }
    entries.set(id, entry)
    return entry
  }

  async function clientFor(id, dest) {
    if (ended.signal.aborted) throw cancelled()
    const server = servers.get(id, dest)
    const entry = entryOf(server)
    if (!entry.client) {
      entry.connection ??= connect(server)
      const { connection } = entry
      try { entry.client = (await unless(entry.gone.signal, connection)).client } catch (error) {
        if (entry.connection === connection) entry.connection = undefined
        if (entries.get(id) === entry) throw error
      }
    }
    // The destination or the token can have changed meanwhile.
    return entries.get(id) === entry ? entry.client : clientFor(id, dest)
  }

  // Reading. An answer counts only while its entry is there and somebody still waits for it.

  const counts = (entry, signal) => entries.get(entry.id) === entry && !signal?.aborted && !ended.signal.aborted

  function beginRead(id) {
    const entry = entries.get(id)
    return { entry, number: entry && ++entry.reads }
  }

  function publish({ entry, number }, kind, items) {
    if (!entry || !counts(entry) || number < entry[kind].read || number < entry.changed) return false
    const named = items.filter(item => item.name.length <= MOST_TEXT)
    const left = (items.hidden ?? 0) + items.length - named.length
    const note = [
      named.length > MOST_MODELS && `Only the first 2,000 of ${named.length.toLocaleString('en')} models are shown.`,
      left > 0 && `${left} ${left > 1 ? 'models are' : 'model is'} left out, because the name cannot be used.`
    ].filter(Boolean).join(' ') || null
    const local = items.filter(item => !item.remote)
    const size = items.hidden || local.some(item => item.size === undefined) ? null : local.reduce((sum, item) => sum + item.size, 0)
    entry[kind] = { items: named.slice(0, MOST_MODELS).map(item => cut({ ...item, is: canonicalName(item.name) })), total: items.length + (items.hidden ?? 0), size, readAt: now(), stale: false, note, read: number }
    changed()
    return true
  }

  // Models were added or removed: what was read before no longer counts.
  function changedModels(id) {
    const entry = entries.get(id)
    if (!entry) return
    entry.changed = ++entry.reads
    entry.models = { ...entry.models, stale: true }
    changed()
  }

  // A model was deleted. The rest of the list is as current as it was.
  function removedModel(id, name) {
    const entry = entries.get(id)
    if (!entry) return
    const { items, total, size, stale } = entry.models
    const whole = items.length === total
    const gone = items.find(item => item.is === canonicalName(name))
    entry.changed = ++entry.reads
    if (gone) entry.models = { ...entry.models, items: items.filter(item => item !== gone), total: total - 1, size: size === null || gone.remote ? size : size - gone.size, stale: stale || !whole }
    changed()
    if (!whole) readAgain('models', id, entry.dest) // one of those that were left out takes its place
  }

  // Gives the error when it failed.
  async function read(kind, server, signal) {
    const entry = entryOf(server)
    for (;;) {
      const turn = beginRead(server.id)
      const asked = Date.now()
      try {
        const client = await clientFor(server.id, server.dest)
        if (!counts(entry, signal)) return
        const items = await (kind === 'models' ? client.tags({ signal }) : client.ps({ signal }))
        if (!counts(entry, signal) || publish(turn, kind, items) || turn.number > entry.changed) return
      } catch (error) {
        if (!counts(entry, signal)) return
        if (turn.number < entry.changed) continue
        if (turn.number > entry[kind].read) {
          entry[kind] = { ...entry[kind], stale: true, note: error.message.slice(0, MOST_TEXT), read: turn.number }
          changed()
        }
        return error
      } finally {
        // The pause counts from the request, unless that waited or took longer than a pause.
        if (kind === 'memory') entry.memoryAt = Date.now() - asked < timings.memoryMs ? asked : Date.now()
      }
    }
  }

  // After an operation, which does not wait for this. A panel that is opened later reads everything itself.
  function readAgain(kind, id, dest) {
    if (open) background(read(kind, servers.get(id, dest), open.signal))
  }

  function failure(server, { kind, message }) {
    const reason = message.slice(0, MOST_TEXT)
    if (server.kind === LOCAL_ID && kind === 'unreachable') return { state: 'not-running', reason, version: null, next: 'start' }
    if (kind === 'signin' && !server.url?.startsWith('https:')) {
      return { state: 'sign-in', reason: `${reason} A token can only be used with an address that starts with https://.`, version: null, next: 'address' }
    }
    return { state: STATES[kind] ?? 'not-answering', reason, version: null, next: NEXT[kind] ?? 'retry' }
  }

  function setStatus(entry, status) {
    entry.status = { ...status, checkedAt: now(), stale: false }
    if (status.state !== 'running') for (const kind of ['models', 'memory']) entry[kind] = { ...entry[kind], stale: true }
    changed()
  }

  async function visit(server, entry, signal) {
    let status
    try {
      const client = await clientFor(server.id, server.dest)
      if (!counts(entry, signal)) return
      status = { state: 'running', reason: null, next: null, version: await client.version({ signal }) }
    } catch (error) {
      status = failure(server, error)
    }
    if (!counts(entry, signal)) return
    // A server turns Running when its lists answer, too. A proxy can let only the version through.
    const turns = status.state === 'running' && entry.status.state !== 'running'
    if (!turns) setStatus(entry, status)
    if (status.state !== 'running') return
    for (const kind of ['memory', 'models']) {
      const error = await read(kind, server, signal)
      if (!counts(entry, signal)) return
      if (AWAY.includes(error?.kind)) return setStatus(entry, failure(server, error))
    }
    if (turns) setStatus(entry, status)
  }

  // Asks a server for its state and both lists. There is one such visit at a time, whoever wants it.
  function examine(server) {
    const entry = entryOf(server)
    if (!entry.visit) {
      const start = entry.visitedAt = Date.now()
      const going = entry.visit = visit(server, entry, open.signal).finally(() => {
        if (entry.visit === going) entry.visit = undefined
        if (Date.now() - start >= timings.checkMs) entry.visitedAt = Date.now() // it waited or took too long, so there is a pause
      })
    }
    return entry.visit
  }

  // While a page is open

  const selected = () => servers.list().find(server => server.id === servers.selected())
  const others = id => servers.list().filter(server => server.id !== id && server.kind !== 'ssh')

  async function keepReading(server, signal) {
    if (!entryOf(server).visit) entryOf(server).visitedAt = 0 // at once
    while (!signal.aborted) {
      const entry = entryOf(server)
      const visitDue = () => entry.visitedAt + timings.checkMs
      const memoryDue = () => entry.status.state === 'running' ? entry.memoryAt + timings.memoryMs : Infinity
      if (Date.now() >= visitDue() || entry.visit) await examine(server) // goes on when another server is selected meanwhile
      else if (Date.now() >= memoryDue()) {
        const error = await read('memory', server, signal)
        if (AWAY.includes(error?.kind) && !entry.visit) {
          setStatus(entry, failure(server, error))
          entry.visitedAt = Date.now() + timings.memoryMs - timings.checkMs // it is asked again soon
        }
      }
      // It looks again soon in any case, because Refresh can find a server running that was away.
      await pause(Math.min(visitDue(), memoryDue(), Date.now() + timings.memoryMs) - Date.now(), signal)
    }
  }

  function followSelected() {
    follow?.controller.abort()
    const server = selected()
    follow = { id: server.id, controller: new AbortController() }
    background(keepReading(server, follow.controller.signal))
  }

  async function check(id) {
    const server = servers.list().find(server => server.id === id)
    if (open && server) await examine(server)
  }

  // The list of servers was written. `moved` has another destination or token now, or is gone.
  // An SSH host is not contacted because it was saved.
  function sync(moved) {
    if (moved) drop(moved)
    if (open) {
      if (follow.id !== servers.selected() || follow.id === moved) followSelected()
      for (const server of others(follow.id)) if (entryOf(server).status.checkedAt === null) background(examine(server))
    }
    changed()
  }

  function pagesChanged() {
    if (pages.size && !open) {
      open = new AbortController()
      for (const { status, models, memory } of entries.values()) {
        status.stale = status.checkedAt !== null
        for (const list of [models, memory]) list.stale ||= list.readAt !== null
      }
      followSelected()
      for (const server of others(follow.id)) background(examine(server))
      changed()
    } else if (!pages.size && open) {
      open.abort()
      follow.controller.abort()
      open = follow = undefined
      for (const entry of entries.values()) entry.visit = undefined
    }
    for (const fn of listeners.pages) fn()
  }

  // Stays pending while the page lives. Of a page's requests the oldest is answered from time to
  // time, so that Orca ends none of them and one is always left.
  function enter(name, signal) {
    if (signal.aborted || ended.signal.aborted) return Promise.resolve()
    let page = pages.get(name)
    if (!page) {
      page = { waiting: new Set() }
      page.timer = setInterval(() => {
        if (page.waiting.size > 1) [...page.waiting][0]()
      }, timings.presentMs)
      pages.set(name, page)
      pagesChanged()
    }
    return new Promise(resolve => {
      const leave = () => {
        page.waiting.delete(leave)
        signal.removeEventListener('abort', leave)
        ended.signal.removeEventListener('abort', leave)
        resolve()
        if (page.waiting.size) return
        clearInterval(page.timer)
        pages.delete(name)
        pagesChanged()
      }
      page.waiting.add(leave)
      signal.addEventListener('abort', leave)
      ended.signal.addEventListener('abort', leave)
    })
  }

  // Lists

  function item(server) {
    const { status, models, memory } = entryOf(server)
    // The numbers of models are shown only while the server runs, and can be older than its state.
    const old = [{ ...status, readAt: status.checkedAt }, ...status.state === 'running' ? [models, memory] : []].filter(({ stale, readAt }) => stale && readAt !== null)
    return {
      id: server.id, kind: server.kind, name: server.name, address: server.url ?? sshAddress(server), port: server.port, dest: server.dest,
      ...status, stale: old.length > 0, checkedAt: old.length ? Math.min(...old.map(({ readAt }) => readAt)) : status.checkedAt,
      installed: models.readAt === null ? null : models.total, loaded: memory.readAt === null ? null : memory.total, hasToken: server.hasToken
    }
  }

  // The newest version of a list. It gets a new one only when its items are others.
  function head(kind) {
    const server = kind === 'models' || kind === 'memory' ? selected() : undefined
    const { items, total, size, readAt, stale, note } = server ? entryOf(server)[kind] : { ...nothing(), items: kind === 'servers' ? servers.list().map(item) : shown[kind] }
    const at = { serverId: server?.id ?? null, dest: server?.dest ?? null }
    const kept = versions[kind]
    const last = kept.at(-1)
    if (last?.serverId !== at.serverId || last.dest !== at.dest || (last.items !== items && JSON.stringify(last.items) !== JSON.stringify(items))) {
      kept.push({ version: randomUUID(), ...at, items })
      if (kept.length > VERSIONS) kept.shift()
    }
    const { items: _, ...about } = Object.assign(kept.at(-1), { count: items.length, total, size, readAt, stale, note })
    return about
  }

  // A part of a list. A version that is no longer kept is answered with the start of the newest one.
  function list(kind, id, dest, version, from) {
    if (id) servers.get(id, dest)
    head(kind)
    const wanted = versions[kind].find(kept => kept.version === version)
    const { items, ...at } = wanted ?? versions[kind].at(-1)
    if (at.serverId !== (id ?? null) || at.dest !== (dest ?? null)) throw new InputError('dest', 'Another server was selected in the meantime.')
    const start = wanted && Number.isInteger(from) && from > 0 ? from : 0
    let end = start
    for (let bytes = 0; end < items.length && end - start < PART.items; end++) {
      bytes += Buffer.byteLength(JSON.stringify(items[end])) + 1
      if (bytes > PART.bytes && end > start) break
    }
    return { ...at, items: items.slice(start, end), next: end < items.length ? end : null }
  }

  const answer = () => ({
    worker, revision, selected: servers.selected(), problem: problem(),
    lists: Object.fromEntries(Object.keys(versions).map(kind => [kind, head(kind)]))
  })

  async function wait(from, since, signal) {
    if (from === worker) {
      const start = Date.now()
      const stop = new AbortController()
      const until = AbortSignal.any([signal, ended.signal, stop.signal])
      const enough = pause(timings.stateMs, until).then(() => true)
      while (revision <= since && !await Promise.race([bell.promise, enough]));
      stop.abort()
      await pause(start + timings.gapMs - Date.now(), AbortSignal.any([signal, ended.signal]))
    }
    return answer()
  }

  return {
    enter, wait, list, clientFor, beginRead, publish, changedModels, removedModel, readAgain, check, sync, changed,
    models: id => entries.get(id)?.models.items ?? [],
    signal: ended.signal,
    // Aborts when the server is removed or gets another destination or token, and when the worker ends.
    gone: (id, dest) => ended.signal.aborted ? ended.signal : entryOf(servers.get(id, dest)).gone.signal,
    selected() {
      const server = selected()
      return { name: server.name, ...entryOf(server).status }
    },
    pages: () => pages.size,
    onPages: fn => on(listeners.pages, fn),
    onChange: fn => on(listeners.change, fn),
    show(kind, items) {
      shown[kind] = items.map(cut)
      changed()
    },
    // Reads one server completely again, and has the others checked.
    async refresh(id, dest = servers.list().find(server => server.id === id)?.dest) {
      if (open) for (const other of others(id)) background(examine(other))
      await entries.get(id)?.visit // it can have read the models before this was asked
      servers.get(id, dest)
      await check(id)
    },
    async close() {
      ended.abort()
      const connections = [...entries.values()].map(({ connection }) => connection)
      for (const id of [...entries.keys()]) drop(id)
      const late = new AbortController()
      await Promise.race([Promise.allSettled(connections), pause(1000, late.signal)])
      late.abort()
    }
  }
}
