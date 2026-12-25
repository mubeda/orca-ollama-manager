import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { OllamaError, cancelled, canonicalName, inWords } from './ollama.mjs'
import { InputError, LOCAL_ID, sshAddress } from './servers.mjs'

export const TIMINGS = {
  presentMs: 10_000, // a page is asked whether it is still there, at the latest
  hereMs: 3000, // in which it has to say so
  sureMs: 500, // for which that counts, however many pages there are, because it is how long a closed one can go unnoticed
  gapMs: 400, // between two answers to `state`, times the number of pages, because Orca takes 120 messages in 10 s from all together
  stateMs: 25_000, // `state` is answered without a change
  memoryMs: 5_000,
  checkMs: 30_000,
  startMs: 3000, // in which a panel that was open is drawn again after a start
  barMs: 60_000 // the item in the status bar is sent again
}
export const PART = { bytes: 498 * 1024, items: 1990 }
const VERSIONS = 8
const MOST_MODELS = 2000
export const MOST_TEXT = 2000

const STATES = { signin: 'sign-in', 'not-ollama': 'not-ollama', 'too-old': 'too-old' }
const NEXT = { signin: 'token', 'not-ollama': 'address', 'too-old': 'update', redirect: 'address', certificate: 'certificate' }

// These say something about the server, any other failure only about one answer.
const AWAY = ['unreachable', 'timeout', 'lost', 'signin', 'redirect', 'certificate']
// Whether an SSH server is connected is told by its processes, not by a request that failed with them.
const TOLD = ['ssh', 'resting']

const NOTHING_KNOWN = { reason: null, command: null, next: null, version: null, checkedAt: null, stale: false }
const NOT_CHECKED = { ...NOTHING_KNOWN, state: 'not-checked' }
const NOT_CONNECTED = { ...NOTHING_KNOWN, state: 'not-connected', reason: 'There is no SSH connection to it at the moment.', next: 'connect' }

// `is` is the full name of a model, a little longer than the name, and has to stay whole to tell two models apart.
const cut = item => Object.fromEntries(Object.entries(item).map(([key, value]) => [key, typeof value === 'string' ? value.slice(0, key === 'is' ? MOST_TEXT + 100 : MOST_TEXT) : value]))
export const pause = (ms, signal) => delay(Math.max(0, ms), undefined, { signal }).catch(() => {})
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
export function createState({ servers, connect, local, chat = { about: () => ({}), shown: () => false }, now = Date.now, timings = TIMINGS, problem = servers.problem, onError = () => {} }) {
  const worker = randomUUID()
  const pages = new Map()
  const known = new Map() // the names of all pages so far, with the time at which one that came back was asked
  const told = new Map() // when each window got the state
  const entries = new Map() // what is known about a server, for one destination and token
  const shown = { running: [], operations: [], offers: [] }
  const versions = { servers: [], running: [], operations: [], offers: [], models: [], memory: [] }
  const listeners = { opened: new Set(), arrive: new Set(), change: new Set(), pages: new Set() }
  const ended = new AbortController()
  let revision = 1
  let bell = Promise.withResolvers()
  let open // aborts when the last page closes
  let openings = 0 // An answer to what was asked before the latest one, in any window, keeps the mark "out of date". A failure is told at once.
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

  function entryOf({ id, dest, kind }) {
    const known = entries.get(id)
    if (known?.dest === dest) return known
    drop(id)
    const entry = {
      id, dest, gone: new AbortController(), reads: 0, changed: 0, memoryAt: 0, visitedAt: 0, models: nothing(), memory: nothing(),
      rests: true, // no SSH process starts before a person does something that needs the server
      lost: undefined, // why its SSH connection for reading is gone
      status: { ...kind === 'ssh' ? NOT_CONNECTED : NOT_CHECKED }
    }
    entries.set(id, entry)
    return entry
  }

  async function clientFor(id, dest) {
    if (ended.signal.aborted) throw cancelled()
    const server = servers.get(id, dest)
    const entry = entryOf(server)
    if (!entry.client) {
      entry.connection ??= connect(server, linkOf(server, entry))
      const { connection } = entry
      try {
        const { client, links } = await unless(entry.gone.signal, connection)
        Object.assign(entry, { client, links })
      } catch (error) {
        if (entry.connection === connection) entry.connection = undefined
        if (entries.get(id) === entry) throw error
      }
    }
    // The destination or the token can have changed meanwhile.
    return entries.get(id) === entry ? entry.client : clientFor(id, dest)
  }

  // SSH servers. An operation has a connection of its own, so the one for reading can be lost while the server runs.

  const linkOf = (server, entry) => ({
    // Whoever asks next hears why there is no connection, and not only that there is none.
    held() {
      if (!entry.rests) return
      const { reason, command } = entry.lost ? failure(server, entry.lost) : entry.status
      return Object.assign(new OllamaError('resting', reason ?? NOT_CONNECTED.reason), command && { command })
    },
    onAnswer(role) {
      if (role !== 'shared') runs(entry)
    },
    onEnd({ how, role, left, error }) {
      if (entries.get(entry.id) !== entry) return
      const last = role === 'shared' || !left
      if (how === 'refused' && last) {
        entry.lost = undefined // SSH works
        return setStatus(entry, failure(server, error))
      }
      const lost = how === 'lost' || how === 'failed'
      if (lost && last) {
        entry.lost = error
        entry.rests = true
      }
      if (entry.lost && !left) setStatus(entry, failure(server, entry.lost))
      else if (lost && role === 'shared') {
        for (const kind of ['models', 'memory']) entry[kind] = { ...entry[kind], stale: true }
        changed()
      } else if (how === 'ended' && last && follow?.id !== entry.id) {
        const { state } = entry.status
        if (state === 'not-checked' || (state === 'running' && !left)) disconnected(entry)
        else if (!left) entry.rests = true
      }
    }
  })

  function runs(entry) {
    if (['not-connected', 'not-checked'].includes(entry.status.state)) setStatus(entry, { ...NOTHING_KNOWN, state: 'running' })
  }

  function disconnected(entry) {
    setStatus(entry, NOT_CONNECTED)
    entry.status.checkedAt = null
    entry.rests = !entry.links?.().length // an operation can be about to connect
  }

  // A person did something that needs this server. Gives whether that has to start a connection.
  function wanted(entry) {
    const { rests } = entry
    entry.rests = false
    entry.lost = undefined
    return rests
  }

  // Reading. An answer counts only while its entry is there and somebody still waits for it.

  const counts = (entry, signal) => entries.get(entry.id) === entry && !signal?.aborted && !ended.signal.aborted

  function beginRead(id) {
    const entry = entries.get(id)
    return { entry, number: entry && ++entry.reads, opening: openings }
  }

  function publish({ entry, number, opening }, kind, items) {
    if (!entry || !counts(entry) || number < entry[kind].read || number < entry.changed) return false
    const named = items.filter(item => item.name.length <= MOST_TEXT)
    const left = (items.hidden ?? 0) + items.length - named.length
    const note = [
      named.length > MOST_MODELS && `Only the first 2,000 of ${named.length.toLocaleString('en')} models are shown.`,
      left > 0 && `${left} ${left > 1 ? 'models are' : 'model is'} left out, because the name cannot be used.`
    ].filter(Boolean).join(' ') || null
    const local = items.filter(item => !item.remote)
    const size = items.hidden || local.some(item => item.size === undefined) ? null : local.reduce((sum, item) => sum + item.size, 0)
    entry[kind] = { items: named.slice(0, MOST_MODELS).map(item => cut({ ...item, is: canonicalName(item.name) })), total: items.length + (items.hidden ?? 0), size, readAt: now(), stale: opening !== openings, note, read: number }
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
    const { items, total, size, stale, note } = entry.models
    const whole = items.length === total
    const gone = items.find(item => item.is === canonicalName(name)) ?? (whole ? undefined : {}) // it can be one that was left out
    entry.changed = ++entry.reads
    if (gone) entry.models = { ...entry.models, items: items.filter(item => item !== gone), total: total - 1, size: size === null || gone.remote ? size : gone.size === undefined ? null : size - gone.size, stale: stale || !whole, note: whole ? note : null }
    changed()
    if (!whole) readAgain('models', id, entry.dest) // one of those that were left out takes its place
  }

  // Gives the error when it failed. A reading after an operation (`tells` false) says nothing about the server when it fails:
  // its list is out of date, and the next regular reading or check tells.
  async function read(kind, server, signal, tells = true) {
    const entry = entryOf(server)
    for (;;) {
      let turn = beginRead(server.id)
      // It counts from when it goes out, because it can wait behind a deletion.
      const when = async within => await stillOpen(within) && Boolean(turn = beginRead(server.id))
      const asked = Date.now()
      try {
        const client = await clientFor(server.id, server.dest)
        if (!counts(entry, signal)) return
        const items = await (kind === 'models' ? client.tags({ signal, when }) : client.ps({ signal, when }))
        if (!counts(entry, signal)) return
        if (publish(turn, kind, items) || turn.number > entry.changed) return
      } catch (error) {
        if (!counts(entry, signal)) return
        if (error.kind === 'resting') return error
        if (turn.number < entry.changed) continue
        if (turn.number > entry[kind].read) {
          entry[kind] = { ...entry[kind], stale: true, note: inWords(error).slice(0, MOST_TEXT), read: turn.number }
          changed()
        }
        if (tells && AWAY.includes(error.kind)) {
          fails(server, entry, error, turn.opening)
          if (!entry.visit) entry.visitedAt = Date.now() + timings.memoryMs - timings.checkMs // it is asked again soon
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
    if (open) background(read(kind, servers.get(id, dest), open.signal, false))
  }

  function failure(server, { kind, message, command = null }) {
    const reason = message.slice(0, MOST_TEXT)
    if (kind === 'ssh') return { state: 'not-connected', reason, command, version: null, next: 'connect' }
    if (server.kind === LOCAL_ID && kind === 'unreachable') return { version: null, ...local.away(reason) }
    if (kind === 'signin' && !server.url?.startsWith('https:')) {
      return { state: 'sign-in', reason: `${reason} A token can only be used with an address that starts with https://.`, version: null, next: 'address' }
    }
    return { state: STATES[kind] ?? 'not-answering', reason, version: null, next: NEXT[kind] ?? 'retry' }
  }

  // A server that fails says so at once, also to a question from before the latest opening. Another check follows then,
  // but not with SSH, where a person has to start it.
  const fails = (server, entry, error, opening) => setStatus(entry, failure(server, error), opening !== openings && server.kind !== 'ssh')

  function setStatus(entry, status, stale = false) {
    entry.status = { command: null, ...status, checkedAt: now(), stale }
    entry.rests = status.state !== 'running' || entry.lost !== undefined
    if (entry.id === LOCAL_ID && status.state === 'running') local.runs()
    if (status.state !== 'running') {
      for (const kind of ['models', 'memory']) entry[kind] = { ...entry[kind], stale: true }
    }
    changed()
  }

  async function visit(server, entry, signal) {
    // False when there is nothing more to ask.
    const look = async kind => {
      const error = await read(kind, server, signal)
      return counts(entry, signal) && ![...AWAY, ...TOLD].includes(error?.kind)
    }
    const ran = entry.status.state === 'running'
    if (ran && !await look('memory')) return // first, so that a model that was just loaded does not wait for two answers
    const opening = openings
    let status
    try {
      const client = await clientFor(server.id, server.dest)
      if (!counts(entry, signal)) return
      status = { state: 'running', reason: null, next: null, version: await client.version({ signal, when: stillOpen }) }
    } catch (error) {
      if (!TOLD.includes(error.kind) && counts(entry, signal)) fails(server, entry, error, opening)
      return
    }
    if (!counts(entry, signal)) return
    // A server turns Running when its lists answer, too. A proxy can let only the version through.
    const turns = entry.status.state !== 'running'
    if (!turns) setStatus(entry, status, opening !== openings)
    if (!ran && !await look('memory') || !await look('models')) return
    if (turns) setStatus(entry, status, opening !== openings)
  }

  // Asks a server for its state and both lists. There is one such visit at a time, whoever wants it.
  function examine(server) {
    const entry = entryOf(server)
    if (!entry.visit) {
      if (server.kind === 'ssh' && !entry.rests && entry.status.state === 'not-connected') {
        entry.status = { ...NOT_CHECKED } // while it connects
        changed()
      }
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
      else if (Date.now() >= memoryDue()) await read('memory', server, signal)
      // It looks again soon in any case, because Refresh can find a server running that was away.
      const due = Math.min(visitDue(), memoryDue())
      const next = Math.min(due, Date.now() + timings.memoryMs)
      // The pages are asked a little before, so that the reading does not wait for their answer.
      const ahead = 0.8 * timings.sureMs
      await pause(next - ahead - Date.now(), signal)
      if (next === due && !signal.aborted) background(stillOpen(timings.sureMs - ahead))
      await pause(next - Date.now(), signal)
    }
  }

  function followSelected() {
    follow?.controller.abort()
    const server = selected()
    wanted(entryOf(server))
    follow = { id: server.id, controller: new AbortController() }
    background(keepReading(server, follow.controller.signal))
  }

  // A visit that goes on can have read something before now, so another one follows. It does not bring back a connection that was lost meanwhile.
  function anew(server) {
    const entry = entryOf(server)
    background(entry.visit ? entry.visit.then(() => open && entries.get(server.id) === entry && examine(server)) : examine(server))
  }

  function checkAll() {
    const server = selected()
    if (follow?.id !== server.id) followSelected()
    else {
      wanted(entryOf(server))
      anew(server)
    }
    for (const server of others(follow.id)) anew(server)
  }

  async function check(id) {
    const server = servers.list().find(server => server.id === id)
    if (!open || !server) return
    wanted(entryOf(server))
    await examine(server)
  }

  // For what a person does with a server. One that has no SSH connection gets it, and is read again.
  function connectNow(server) {
    if (server.kind === 'ssh' && wanted(entryOf(server)) && open) background(examine(server))
  }

  // The list of servers was written. `moved` has another destination or token now, or is gone.
  function sync(moved) {
    if (moved) drop(moved)
    if (open) {
      if (follow.id !== servers.selected() || follow.id === moved) followSelected()
      for (const server of others(follow.id)) if (entryOf(server).status.checkedAt === null) background(examine(server))
    }
    changed()
  }

  // What every opening of the panel does, in whichever window: what is known is out of date until the servers answered.
  function startOver() {
    openings++
    for (const { status, models, memory } of entries.values()) {
      status.stale = status.checkedAt !== null
      for (const list of [models, memory]) list.stale ||= list.readAt !== null
    }
    checkAll()
    for (const server of servers.list()) {
      const entry = entryOf(server)
      if (server.kind !== 'ssh' || server.id === follow.id) continue
      const links = entry.links?.() ?? []
      const busy = links.filter(({ role }) => role !== 'shared') // with an operation
      if (busy.some(({ answered }) => answered)) runs(entry)
      else if (entry.lost) continue
      else if (!links.length && (entry.rests || !entry.visit)) disconnected(entry) // a check that may connect does so in a moment
      else if (busy.length && entry.status.state !== 'running') entry.status = { ...NOT_CHECKED } // it connects, or waits for its answer
    }
    changed()
  }

  function pagesChanged() {
    if (pages.size && !open) {
      open = new AbortController()
      startOver()
    } else if (!pages.size && open) {
      const stops = [open, follow.controller]
      open = follow = undefined // first, because it counts when a connection ends by this
      for (const stop of stops) stop.abort()
      for (const entry of entries.values()) entry.visit = undefined
    }
    for (const fn of listeners.pages) fn()
  }

  function opened(name, window) {
    // A window shows the panel once, so a new page there tells that the older one is gone. One that comes back was not.
    if (window && !known.has(name)) for (const page of [...pages.values()]) if (page.window === window) page.gone()
    known.set(name, -Infinity)
    const page = {
      window,
      heard: -Infinity,
      // Gives whether it was there after `since`. An answer can come late, so it counts from when the page was asked. For what it was
      // asked for it counts in any case, because a page in a busy window may never be faster.
      async ask(since = performance.now()) {
        if (page.heard >= since) return true
        if (page.asked && page.askedAt < since) return await page.asked && page.ask(since)
        return page.asked ??= new Promise(resolve => {
          page.askedAt = performance.now()
          const over = setTimeout(page.gone, timings.hereMs)
          page.here = yes => {
            clearTimeout(over)
            page.asked = page.here = undefined
            resolve(yes)
          }
          page.answer?.(true) // without one that waits, the next one tells it
        })
      },
      gone() {
        page.answer?.(false)
        clearInterval(page.timer)
        pages.delete(name)
        pagesChanged()
        page.here?.(false)
        page.heard = -Infinity
        page.asked = Promise.resolve(false)
      }
    }
    page.timer = setInterval(() => page.asked || page.ask(), timings.presentMs)
    pages.set(name, page)
    if (open) startOver() // the panel is open in another window, too, or was until now
    pagesChanged()
    return page
  }

  // Stays pending while the page lives. An answer of true asks whether it is still there, and it sends another one at once.
  function enter(name, signal, window) {
    if (signal.aborted || ended.signal.aborted) return Promise.resolve(false)
    // Only an answer tells that a page is there. A request that nobody asked for can have been under way since before the panel
    // was closed, so a page that comes back is asked before it counts.
    const now = performance.now() // not the clock, which can be set back
    if (!pages.has(name) && now - known.get(name) >= timings.hereMs) {
      known.set(name, now)
      return Promise.resolve(true)
    }
    const opens = !pages.has(name)
    // One that only comes back beside others brings nothing new: what it was shown, they are shown.
    const arrives = opens && (!known.has(name) || !pages.size)
    const page = pages.get(name) ?? opened(name, window)
    if (page.asked) page.heard = page.askedAt
    page.answer?.(true) // an older request, which the page no longer waits for
    const answer = new Promise(resolve => {
      page.answer = again => {
        page.answer = undefined
        signal.removeEventListener('abort', page.gone)
        resolve(again)
      }
      signal.addEventListener('abort', page.gone)
      page.here?.(true)
    })
    if (opens) for (const fn of listeners.opened) fn(page)
    if (arrives) for (const fn of listeners.arrive) fn()
    return answer
  }

  // Whether the panel is still open, asked right before something that needs it. Orca 1.4.317 ends the requests of a closed one only
  // at their time limit, so every page is asked. The first that is there decides, and without any it takes until each had its time.
  // With `more` one that opens meanwhile is asked, too.
  async function anyOf(some, within = timings.sureMs, more = false) {
    if (!some.length) return false
    const since = performance.now() - within
    const { promise, resolve } = Promise.withResolvers()
    let left = 0
    const look = page => {
      left++
      page.ask(since).then(yes => { if (--left === 0 || yes) resolve(yes) })
    }
    const off = more ? on(listeners.opened, look) : () => {}
    some.forEach(look)
    try { return await promise } finally { off() }
  }
  const stillOpen = within => anyOf([...pages.values()], within, true)

  // Lists

  function item(server) {
    const { status, models, memory } = entryOf(server)
    // The numbers of models are shown only while the server runs, and can be older than its state.
    const old = [{ ...status, readAt: status.checkedAt }, ...status.state === 'running' ? [models, memory] : []].filter(({ stale, readAt }) => stale && readAt !== null)
    return {
      id: server.id, kind: server.kind, name: server.name, address: server.url ?? sshAddress(server), port: server.port, dest: server.dest, to: server.to,
      ...status, stale: old.length > 0, checkedAt: old.length ? Math.min(...old.map(({ readAt }) => readAt)) : status.checkedAt,
      installed: models.readAt === null ? null : models.total, loaded: memory.readAt === null ? null : memory.total, hasToken: server.hasToken, ...chat.about(server.id),
      ...server.id === LOCAL_ID && local.about(status.state === 'running')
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
    const { items: _, ...about } = Object.assign(kept.at(-1), { count: items.length, total, size, readAt, stale, note, opening: openings })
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

  // `known` tells a page whether it counts as there: until then, what the lists hold was read for others.
  const answer = (name, window) => ({
    worker, revision, selected: servers.selected(), problem: problem(), known: pages.has(name), chat: chat.shown(window),
    lists: Object.fromEntries(Object.keys(versions).map(kind => [kind, head(kind)]))
  })

  // The pause between two answers counts from the last one to this window, so that the way of a request does not come on top.
  async function wait(from, since, signal, window, name) {
    if (from === worker) {
      const start = told.get(window) ?? performance.now()
      const stop = new AbortController()
      const until = AbortSignal.any([signal, ended.signal, stop.signal])
      const enough = pause(timings.stateMs, until).then(() => true)
      while (revision <= since && !await Promise.race([bell.promise, enough]));
      stop.abort()
      await pause(start + timings.gapMs * Math.max(pages.size, 1) - performance.now(), AbortSignal.any([signal, ended.signal]))
    }
    if (window) told.set(window, performance.now())
    return answer(name, window)
  }

  return {
    worker, enter, stillOpen, wait, list, beginRead, publish, changedModels, removedModel, readAgain, check, sync, changed,
    // The client of a server, for something that a person does there.
    async clientFor(id, dest) {
      connectNow(servers.get(id, dest))
      return clientFor(id, dest)
    },
    connect(id) {
      const server = servers.list().find(server => server.id === id)
      if (server) connectNow(server)
    },
    // Whether an SSH server has no connection, and gets none before a person needs it.
    rests(id, dest) {
      const server = servers.get(id, dest)
      return server.kind === 'ssh' && entryOf(server).rests
    },
    models: id => entries.get(id)?.models.items ?? [],
    about: id => entries.get(id)?.status ?? NOT_CHECKED,
    signal: ended.signal,
    // Aborts when the server is removed or gets another destination or token, and when the worker ends.
    gone: (id, dest) => ended.signal.aborted ? ended.signal : entryOf(servers.get(id, dest)).gone.signal,
    selected() {
      const server = selected()
      return { name: server.name, ...entryOf(server).status }
    },
    pages: () => pages.size,
    // The same for the pages that are open now only, for what is not to be done for a panel that is opened later.
    present() {
      const now = [...pages.values()]
      return within => anyOf(now, within)
    },
    opened: () => open?.signal, // aborts when the last panel closes
    onPages: fn => on(listeners.pages, fn),
    onArrive: fn => on(listeners.arrive, fn), // a page begins to count that is new, or the only one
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
      for (const page of [...pages.values()]) page.gone()
      const connections = [...entries.values()].map(({ connection }) => connection)
      for (const id of [...entries.keys()]) drop(id)
      const late = new AbortController()
      await Promise.race([Promise.allSettled(connections), pause(1000, late.signal)])
      late.abort()
    }
  }
}
