import { randomUUID } from 'node:crypto'
import { OllamaError, cancelled, canonicalName, inWords } from './ollama.mjs'
import { InputError, keptKey } from './servers.mjs'
import { MOST_TEXT, unless } from './state.mjs'

const LIST = 'operations'
const UNREADABLE = 'The saved downloads could not be read.'
const MOST_ENDED = 50
// Of one pull. Models have some dozens, and a server must not fill the memory with them.
const MOST_PARTS = 1000
const MOST_DIGEST = 100
const ENDED = ['done', 'failed', 'cancelled']
const STATES = ['running', 'interrupted', ...ENDED]
const PULLS = ['pull', 'update']
const TIMES = [null, '5m', '30m', '1h', -1] // how long a loaded model stays in memory; null is the server's own time
const NAMES = { pull: 'the pull', update: 'the update', delete: 'the deletion', load: 'the loading', unload: 'the unloading' }

function readList(value) {
  if (value === null) return []
  const text = value => typeof value === 'string' && value
  const fits = op => op && [op.id, op.serverId, op.serverName, op.dest, op.model].every(text) && PULLS.includes(op.kind) && STATES.includes(op.state)
  if (value.v !== 1 || !Array.isArray(value.operations) || !value.operations.every(fits)) throw new Error(UNREADABLE)
  return value.operations
}

const key = ({ serverId, model }) => `${serverId} ${canonicalName(model)}`
const find = (models, model) => models.find(({ name }) => canonicalName(name) === canonicalName(model))
const named = ({ kind, model }) => `${NAMES[kind]} of ${model}`
const saved = list => list.filter(({ kind }) => PULLS.includes(kind))
const put = op => list => [op, ...list.filter(({ id }) => id !== op.id)]

// What runs on the servers. An operation is a record that is replaced when it starts and when it ends.
// A pull is saved before its request is sent; its progress is only in memory. A load is never saved, because it ends with the worker.
// `writes` says whether an answer of a model of a server is being written.
export async function openOperations({ storage, servers, state, writes = () => false, now = Date.now, onError = () => {} }) {
  const claims = new Map() // who works on a model of a server; `next` is a pull that waits for a deletion
  const progress = new Map() // of the running operations
  const listeners = new Set() // of ends
  let list = []
  let problem = null
  let unsaved = null
  let locked = false // Orca did not hand out the list, so nothing may be written over it
  let aside // a stored value that is no list. It stays until the next write, which keeps a copy.
  let closing // aborts what runs when the worker ends
  let ended = false // nothing is written any more

  // Claims. All that could stand in the way is looked at in the tick in which the claim is taken.

  function look({ serverId, dest }) {
    servers.get(serverId, dest)
    if (servers.changing(serverId)) throw new InputError('dest', 'This server is being changed at the moment.')
  }

  const wait = held => new InputError('busy', `This has to wait for ${named(held)}.`)

  const ends = kind => ['delete', 'unload'].includes(kind) // these two take a model away from an answer

  function take(mine) {
    look(mine)
    const held = claims.get(key(mine))
    if (held) throw wait(held)
    if (ends(mine.kind) && writes(mine.serverId, mine.model)) throw new InputError('busy', `This has to wait for the answer of ${mine.model}.`)
    claims.set(key(mine), mine)
    return error => release(mine, error)
  }
  const claim = ({ serverId, dest, model, kind }) => take({ serverId, dest, model, kind })

  // With an error the pull that waits does not begin.
  function release(mine, error) {
    const held = claims.get(key(mine))
    if (held !== mine) {
      if (held?.next === mine) held.next = undefined
      return
    }
    if (!mine.next) return claims.delete(key(mine))
    claims.set(key(mine), mine.next)
    mine.next.go(error)
  }

  // The list

  const show = () => state.show('operations', list.map(view))

  function view({ untold, ...op }) {
    const server = servers.list().find(({ id }) => id === op.serverId)
    const open = PULLS.includes(op.kind) && (op.state === 'interrupted' || op.state === 'cancelled')
    const moved = open && server?.dest !== op.dest
    return {
      ...op, is: canonicalName(op.model), serverName: server?.name ?? op.serverName, resumable: open && !moved,
      reason: moved ? ['The address of this server was changed since.', op.reason].filter(Boolean).join(' ') : op.reason
    }
  }

  function showProgress() {
    state.show('running', [...progress].map(([id, { status, parts, uncounted }]) => {
      const sum = field => uncounted ? 0 : [...parts.values()].reduce((sum, part) => sum + part[field], 0)
      const [completed, total] = [sum('completed'), sum('total')]
      return { id, status, completed, total: total || null, percent: total ? Math.min(99, Math.floor(completed / total * 100)) : null }
    }))
  }

  // One write after another, each with the whole list. `change` counts once it is saved.
  let last = Promise.resolve()
  function write(change = list => list) {
    const run = last.then(async () => {
      if (locked) throw new Error(UNREADABLE)
      if (aside !== undefined) await storage.set(keptKey(LIST, aside), aside)
      if (ended) throw cancelled()
      await storage.set(LIST, { v: 1, operations: saved(change(list)) })
      aside = undefined
      unsaved = null
      list = change(list)
      show()
    })
    last = run.catch(() => {})
    return run
  }

  // What has happened is shown in any case, and saved now or with the next write.
  function settle(change) {
    const before = saved(list)
    list = change(list)
    const ends = list.filter(op => ENDED.includes(op.state)).sort((a, b) => b.endedAt - a.endedAt)
    const old = ends.slice(MOST_ENDED)
    list = list.filter(op => !old.includes(op))
    show()
    const after = saved(list)
    if (after.length === before.length && after.every((op, i) => op === before[i])) return
    write().catch(error => {
      if (closing) return
      unsaved = `The list of downloads could not be saved: ${error.message}`
      state.changed()
    })
  }

  // Pulls

  function failure({ op, stop, own }, error) {
    if (stop.signal.aborted) return { state: 'cancelled', reason: null }
    if (op.kind === 'load') return { state: 'failed', reason: own && error.kind === 'timeout' ? 'The server did not load the model within 10 minutes.' : inWords(error) }
    if (error.kind === 'server') return { state: 'failed', reason: error.message }
    return { state: 'interrupted', reason: own && error.kind === 'timeout' ? 'The server sent nothing for 10 minutes.' : inWords(error) }
  }

  // Gives what became of the model, by what the server reports directly before and after.
  async function pullModel({ op, stop, own, client, ssh }, onEvent) {
    const digest = models => models && find(models, op.model)?.digest
    const tags = client => client.tags({ signal: stop.signal })
    const before = op.kind === 'update' ? digest(await tags(own).catch(() => {})) : undefined
    await own.pull(op.model, { signal: stop.signal, onEvent })
    state.changedModels(op.serverId)
    const turn = state.beginRead(op.serverId)
    if (ssh) own.seal() // what is still open is used, before another process starts
    const models = await tags(own).catch(error => {
      // Its connection was closed after the pull. An answer that is an error counts, and is not asked for again.
      if (ssh && op.kind === 'update' && ['lost', 'ssh'].includes(error.kind)) return tags(client)
    }).catch(() => {})
    if (!models || !state.publish(turn, 'models', models)) state.readAgain('models', op.serverId, op.dest)
    // Only this answer counts, because a later one can know of other changes.
    const after = digest(models)
    if (op.kind === 'update') return !before || !after ? 'unknown' : before === after ? 'current' : 'updated'
  }

  async function loadModel({ op, stop, own, keepAlive }) {
    await own.load(op.model, { signal: stop.signal, keepAlive })
    state.readAgain('memory', op.serverId, op.dest)
    return 'loaded'
  }

  async function run(mine) {
    const { op, stop, turn } = mine
    const seen = { status: turn ? `Waiting for ${named(claims.get(key(mine)))} to end.` : null, parts: new Map() }
    const onEvent = ({ status, digest, total, completed = 0 }) => {
      if (status) seen.status = status
      if (digest && total) {
        if (digest.length <= MOST_DIGEST && (seen.parts.has(digest) || seen.parts.size < MOST_PARTS)) seen.parts.set(digest, { total, completed })
        else seen.uncounted = true
      }
      showProgress()
    }
    progress.set(op.id, seen)
    showProgress()
    let end
    try {
      if (turn) {
        await unless(stop.signal, turn)
        seen.status = null
        showProgress()
      }
      const client = await unless(stop.signal, state.clientFor(op.serverId, op.dest))
      const { kind } = servers.get(op.serverId, op.dest)
      Object.assign(mine, { client, own: client.own(), ssh: kind === 'ssh' })
      end = { state: 'done', reason: null, result: await (op.kind === 'load' ? loadModel : pullModel)(mine, onEvent) }
    } catch (error) {
      if (!error.kind && !(error instanceof InputError)) onError(error)
      end = failure(mine, error)
    }
    mine.own?.close()
    release(mine)
    progress.delete(op.id)
    showProgress()
    if (closing && end.state === 'cancelled' && stop.signal.reason === closing) return // the next start finds it as interrupted
    settle(list => list.map(one => one.id === op.id ? { ...one, ...end, endedAt: now() } : one))
    if (PULLS.includes(op.kind)) for (const fn of listeners) fn(view({ ...op, ...end }))
  }

  async function start(op) {
    look(op)
    const held = claims.get(key(op))
    const going = held?.next ?? held
    // An update tells more than a pull, so only the pull can be content with the other.
    if (going?.kind === op.kind || (going?.kind === 'update' && op.kind === 'pull')) {
      await going.saved
      return { id: going.op.id, startedAt: going.op.startedAt }
    }
    if (going && going.kind !== 'delete') throw wait(going)
    const mine = { ...op, op, stop: new AbortController() }
    if (held) {
      held.next = mine
      mine.turn = new Promise((resolve, reject) => {
        mine.go = error => {
          if (error) return reject(error)
          mine.turn = undefined
          resolve()
        }
      })
      mine.turn.catch(() => {}) // it can end before `run` waits for it
    } else claims.set(key(op), mine)
    mine.saved = write(put(op)).catch(error => {
      release(mine)
      throw new Error(`This was not started, because Orca could not save it: ${error.message}`)
    })
    mine.ran = mine.saved.then(() => run(mine), () => {})
    await mine.saved
    return { id: op.id, startedAt: op.startedAt }
  }

  // `server` is the name that a form showed. Another server can have it by now.
  function record(kind, { serverId, dest, model, server }) {
    const name = typeof model === 'string' ? model.trim() : ''
    if (!name) throw new InputError('model', 'Enter the name of a model.')
    const { name: serverName } = servers.get(serverId, dest)
    if (server !== undefined && server !== serverName) throw new InputError('dest', 'This server was changed or removed in the meantime.')
    return { id: randomUUID(), kind, serverId, serverName, dest, model: name, state: 'running', reason: null, startedAt: now(), endedAt: null }
  }

  async function load({ keepAlive, ...input }) {
    if (!TIMES.includes(keepAlive)) throw new InputError('keepAlive', 'Choose how long the model stays in memory.')
    const op = record('load', input)
    const mine = { ...op, op, keepAlive, stop: new AbortController() }
    take(mine)
    settle(put(op))
    mine.ran = run(mine)
    return { id: op.id, startedAt: op.startedAt }
  }

  async function unload({ serverId, dest, model }) {
    const free = claim({ serverId, dest, model, kind: 'unload' })
    try {
      await (await state.clientFor(serverId, dest)).unload(model, { when: state.stillOpen })
      state.readAgain('memory', serverId, dest)
    } finally { free() }
  }

  // Deletes a model if the server is where it was and is called `asked.server`, and the name still stands for `digest`.
  // Otherwise it gives what there is to confirm now.
  async function remove({ serverId, model, digest, ...asked }) {
    const { dest, name: server } = servers.list().find(({ id }) => id === serverId) ?? servers.get(serverId, asked.dest)
    const moved = dest !== asked.dest || server !== asked.server
    const told = one => one?.digest && one.digest.length < MOST_TEXT // the page can have only the start of another one
    const changed = ({ digest, size, remote }) => ({ changed: { dest, server, moved, digest, size, remote } })
    if (moved) { // the new place hears nothing before the person has confirmed it
      const known = find(state.models(serverId), model)
      if (!told(known)) throw new InputError('dest', 'The name or the address of this server was changed, so nothing was deleted.')
      return changed(known)
    }
    const free = claim({ serverId, dest, model, kind: 'delete' })
    let unknown
    try {
      const signal = state.gone(serverId, dest)
      // Without the panel it does not begin. Once it was sent, a pull that waits for it needs its answer.
      const open = AbortSignal.any([signal, state.opened() ?? AbortSignal.abort()])
      const when = state.present()
      const client = await state.clientFor(serverId, dest)
      return await client.together(async line => {
        const turn = state.beginRead(serverId)
        const models = await client.tags({ signal: open, line, when })
        state.publish(turn, 'models', models)
        const found = find(models, model)
        if (!found) throw new InputError('model', 'This model is no longer installed.')
        if (!told(found)) throw new InputError('model', 'Nothing was deleted, because the server does not say which model this name stands for.')
        if (found.digest !== digest) return changed(found)
        try { await client.remove(found.name, { signal, line, when }) } catch (error) {
          state.changedModels(serverId) // it can have been deleted all the same, or be deleted later
          if (['timeout', 'lost', 'ssh'].includes(error.kind)) unknown = new OllamaError('lost', 'This was not started, because the server did not say whether the deletion of this model has ended.')
          throw error
        }
        state.removedModel(serverId, found.name)
        return { changed: null }
      })
    } finally { free(unknown) }
  }

  // The claims of operations, also of those that wait or are still being saved.
  const working = () => [...claims.values()].flatMap(held => [held, held.next]).filter(one => one?.op)
  const works = id => working().some(({ op }) => op.id === id)

  function known(id) {
    const op = list.find(op => op.id === id)
    if (!op) throw new InputError('operation', 'This is not in the list any more.')
    return op
  }

  // Follows a write of the list of servers. Without a list that can be read no server counts as removed.
  function sync(moved) {
    const ids = servers.list().map(({ id }) => id)
    const gone = op => !ids.includes(op.serverId) && (op.serverId === moved || !servers.problem())
    if (list.some(gone)) settle(list => list.filter(op => !gone(op)))
    else show()
  }

  try {
    const value = await storage.get(LIST) ?? null
    try { list = readList(value) } catch {
      aside = value
      problem = `${UNREADABLE} The list starts empty, and the old one is kept in the plugin’s storage.`
    }
  } catch {
    problem = UNREADABLE
    locked = true
  }
  if (list.some(op => op.state === 'running')) {
    settle(list => list.map(op => op.state === 'running' ? { ...op, state: 'interrupted', reason: 'The plugin was stopped while this was running.', endedAt: now(), untold: true } : op))
  }
  sync()

  return {
    claim,
    // Throws while a model is being taken away.
    blocked(at) {
      const held = claims.get(key(at))
      if (held && ends(held.kind)) throw wait(held)
    },
    sync,
    // What ended with an earlier worker, until a notification or a panel has told the person.
    untold: () => list.filter(op => op.untold).map(view),
    told() { if (list.some(op => op.untold)) settle(list => list.map(({ untold, ...op }) => op)) },
    onEnded: fn => { listeners.add(fn) },
    running: () => list.filter(op => op.state === 'running').length,
    runsOn: serverId => list.filter(op => op.state === 'running' && op.serverId === serverId).map(op => op.id),
    problem: () => [unsaved, problem].filter(Boolean).join(' ') || null,
    // What runs on a server and keeps it from being changed.
    busy(serverId) {
      const held = [...claims.values()].find(held => held.serverId === serverId)
      return held && `${named(held)}${held.stop ? ', or cancel it first' : ''}`
    },
    pull: async input => start(record('pull', input)),
    update: async input => start(record('update', input)),
    remove,
    load,
    unload,
    async resume(id) {
      const { untold, ...op } = known(id)
      const { resumable, reason } = view(op)
      if (!resumable) throw new InputError('operation', reason ?? 'This cannot be resumed.')
      return start({ ...op, state: 'running', reason: null, startedAt: now(), endedAt: null })
    },
    cancel(id) {
      for (const { op, stop } of working()) if (op.id === id) stop.abort()
    },
    dismiss(id) {
      if (works(id)) throw new InputError('busy', 'This is still running. Cancel it first.')
      if (list.some(op => op.id === id)) settle(list => list.filter(op => op.id !== id))
    },
    clearEnded() { settle(list => list.filter(op => !ENDED.includes(op.state) || works(op.id))) },
    // Saves what has ended, for as long as Orca waits for it. What still ran is found as interrupted by the next start.
    async close() {
      closing = cancelled()
      const all = working()
      for (const { stop, own } of all) {
        stop.abort(closing)
        own?.close()
      }
      await unless(AbortSignal.timeout(1000), Promise.all(all.map(({ ran }) => ran)).then(() => last)).catch(() => {})
      ended = true
    }
  }
}
