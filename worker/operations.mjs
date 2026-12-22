import { randomUUID } from 'node:crypto'
import { cancelled, canonicalName } from './ollama.mjs'
import { InputError, keptKey } from './servers.mjs'
import { unless } from './state.mjs'

const LIST = 'operations'
const UNREADABLE = 'The saved downloads could not be read.'
const MOST_ENDED = 50
const ENDED = ['done', 'failed', 'cancelled']
const STATES = ['running', 'interrupted', ...ENDED]
const PULLS = ['pull', 'update']
const NAMES = { pull: 'the pull', update: 'the update', delete: 'the deletion', load: 'the loading' }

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
const put = op => list => [op, ...list.filter(({ id }) => id !== op.id)]

// What runs on the servers. An operation is a record that is replaced when it starts and when it ends.
// It is saved before its request is sent; its progress is only in memory.
export async function openOperations({ storage, servers, state, now = Date.now, onError = () => {} }) {
  const claims = new Map() // who works on a model of a server; `next` is a pull that waits for a deletion
  const progress = new Map() // of the running operations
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

  function claim({ serverId, dest, model, kind }) {
    look({ serverId, dest })
    const mine = { kind, serverId, model }
    const held = claims.get(key(mine))
    if (held) throw wait(held)
    claims.set(key(mine), mine)
    return () => release(mine)
  }

  function release(mine) {
    const held = claims.get(key(mine))
    if (held !== mine) {
      if (held?.next === mine) held.next = undefined
      return
    }
    if (!mine.next) return claims.delete(key(mine))
    claims.set(key(mine), mine.next)
    mine.next.go()
  }

  // The list

  const show = () => state.show('operations', list.map(view))

  function view(op) {
    const server = servers.list().find(({ id }) => id === op.serverId)
    const open = op.state === 'interrupted' || op.state === 'cancelled'
    const moved = open && server?.dest !== op.dest
    return {
      ...op, serverName: server?.name ?? op.serverName, resumable: open && !moved,
      reason: moved ? ['The address of this server was changed since.', op.reason].filter(Boolean).join(' ') : op.reason
    }
  }

  function showProgress() {
    state.show('running', [...progress].map(([id, { status, parts }]) => {
      const sum = field => [...parts.values()].reduce((sum, part) => sum + part[field], 0)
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
      await storage.set(LIST, { v: 1, operations: change(list) })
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
    list = change(list)
    const ends = list.filter(op => ENDED.includes(op.state)).sort((a, b) => b.endedAt - a.endedAt)
    const old = ends.slice(MOST_ENDED)
    list = list.filter(op => !old.includes(op))
    show()
    write().catch(error => {
      if (closing) return
      unsaved = `The list of downloads could not be saved: ${error.message}`
      state.changed()
    })
  }

  // Pulls

  function end({ stop, own }, error) {
    if (stop.signal.aborted) return { state: 'cancelled', reason: null }
    if (error.kind === 'server') return { state: 'failed', reason: error.message }
    return { state: 'interrupted', reason: own && error.kind === 'timeout' ? 'The server sent nothing for 10 minutes.' : error.message }
  }

  async function run(mine) {
    const { op, stop, turn } = mine
    const seen = { status: turn ? `Waiting for ${named(claims.get(key(mine)))} to end.` : null, parts: new Map() }
    const onEvent = ({ status, digest, total, completed = 0 }) => {
      if (status) seen.status = status
      if (digest && total) seen.parts.set(digest, { total, completed })
      showProgress()
    }
    progress.set(op.id, seen)
    showProgress()
    let result = { state: 'done', reason: null }
    try {
      if (turn) {
        await unless(stop.signal, turn)
        seen.status = null
        showProgress()
      }
      const client = await unless(stop.signal, state.clientFor(op.serverId, op.dest))
      servers.get(op.serverId, op.dest)
      mine.own = client.own()
      const { tags } = mine.own
      const digest = async () => find(await tags({ signal: stop.signal }), op.model)?.digest
      const before = op.kind === 'update' ? await digest().catch(() => {}) : undefined
      await mine.own.pull(op.model, { signal: stop.signal, onEvent })
      state.changedModels(op.serverId)
      let after
      await state.readModels(op.serverId, op.dest, {
        async tags(options) {
          const models = await tags(options)
          after = find(models, op.model)?.digest
          return models
        }
      })
      if (op.kind === 'update') result.result = !before || !after ? 'unknown' : before === after ? 'current' : 'updated'
    } catch (error) {
      if (!error.kind && !(error instanceof InputError)) onError(error)
      result = end(mine, error)
    }
    mine.own?.close()
    release(mine)
    progress.delete(op.id)
    showProgress()
    if (closing && result.state === 'cancelled' && stop.signal.reason === closing) return // the next start finds it as interrupted
    settle(list => list.map(one => one.id === op.id ? { ...one, ...result, endedAt: now() } : one))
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
      mine.turn = new Promise(resolve => {
        mine.go = () => {
          mine.turn = undefined
          resolve()
        }
      })
    } else claims.set(key(op), mine)
    mine.saved = write(put(op)).catch(error => {
      release(mine)
      throw new Error(`This was not started, because Orca could not save it: ${error.message}`)
    })
    mine.ran = mine.saved.then(() => run(mine), () => {})
    await mine.saved
    return { id: op.id, startedAt: op.startedAt }
  }

  async function begin(kind, { serverId, dest, model }) {
    const name = typeof model === 'string' ? model.trim() : ''
    if (!name) throw new InputError('model', 'Enter the name of a model.')
    const { name: serverName } = servers.get(serverId, dest)
    return start({ id: randomUUID(), kind, serverId, serverName, dest, model: name, state: 'running', reason: null, startedAt: now(), endedAt: null })
  }

  // Deletes a model if the server is where it was and the name still stands for `digest`.
  // Otherwise it gives what there is to confirm now. Both requests go over a connection that nobody else uses.
  async function remove({ serverId, dest: asked, model, digest }) {
    const { dest, name: server } = servers.list().find(({ id }) => id === serverId) ?? servers.get(serverId, asked)
    const free = claim({ serverId, dest, model, kind: 'delete' })
    let own
    try {
      own = (await state.clientFor(serverId, dest)).own()
      const signal = state.gone(serverId, dest)
      const turn = state.beginRead(serverId)
      const models = await own.tags({ signal })
      state.publish(turn, 'models', models)
      const found = find(models, model)
      if (!found) throw new InputError('model', 'This model is no longer installed.')
      if (!found.digest) throw new InputError('model', 'Nothing was deleted, because the server does not say which model this name stands for.')
      const moved = dest !== asked
      if (moved || found.digest !== digest) return { changed: { dest, server, moved, digest: found.digest, size: found.size, remote: found.remote } }
      try { await own.remove(found.name, { signal }) } finally { state.changedModels(serverId) }
      models.splice(models.indexOf(found), 1)
      state.publish(state.beginRead(serverId), 'models', models)
      return { changed: null }
    } finally {
      own?.close()
      free()
    }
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
    settle(list => list.map(op => op.state === 'running' ? { ...op, state: 'interrupted', reason: 'The plugin was stopped while this was running.', endedAt: now() } : op))
  }
  sync()

  return {
    claim,
    sync,
    problem: () => [unsaved, problem].filter(Boolean).join(' ') || null,
    // What runs on a server and keeps it from being changed.
    busy(serverId) {
      const held = [...claims.values()].find(held => held.serverId === serverId)
      return held && `${named(held)}${held.stop ? ', or cancel it first' : ''}`
    },
    pull: input => begin('pull', input),
    update: input => begin('update', input),
    remove,
    async resume(id) {
      const op = view(known(id))
      if (!op.resumable) throw new InputError('operation', op.reason ?? 'This cannot be resumed.')
      return start({ ...known(id), state: 'running', reason: null, startedAt: now(), endedAt: null })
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
