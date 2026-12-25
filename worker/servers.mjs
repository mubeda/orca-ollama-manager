import { createHash, randomUUID } from 'node:crypto'
import { isIPv6 } from 'node:net'
import { isDeepStrictEqual } from 'node:util'
import { OllamaError, cancelled } from './ollama.mjs'

export const LOCAL_ID = 'local'
const LIST = 'servers'
const UNREADABLE = 'The saved servers could not be read.'

export class InputError extends Error {
  constructor(field, message) {
    super(message)
    this.name = 'InputError'
    this.field = field
  }
}

// The same value always gets the same key, so that it is kept once, however often this is tried.
export const keptKey = (list, value) => `${list}.kept.${createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 12)}`

const text = value => typeof value === 'string' ? value.trim() : ''

function parsePort(value, field, name) {
  const port = /^\d{1,5}$/.test(String(value)) ? Number(value) : 0
  if (port < 1 || port > 65535) throw new InputError(field, `${name} must be a number from 1 to 65535.`)
  return port
}

function parseAddress(value) {
  const refuse = message => { throw new InputError('address', message) }
  const given = text(value)
  if (!given) refuse('Enter an address.')
  if (/\s/.test(given)) refuse('An address cannot contain spaces.')
  const full = /^[a-z][a-z0-9+.-]*:\/\//i.test(given) ? given : `http://${given}`
  if (!/^https?:/i.test(full)) refuse('An address must start with http:// or https://.')
  const [authority] = full.slice(full.indexOf('//') + 2).split(/[/?#\\]/)
  if (authority.includes('@')) refuse('A user name and password cannot be part of the address.')
  if (!authority.replace(/:[^:\]]*$/, '')) refuse('The address has no host.')
  const port = /:([^:\]]*)$/.exec(authority)?.[1]
  if (port !== undefined) parsePort(port, 'address', 'The port')
  if (full.includes('?')) refuse('An address cannot contain a query, the part from “?” on.')
  if (full.includes('#')) refuse('An address cannot contain a fragment, the part from “#” on.')
  let url
  try { url = new URL(full) } catch { refuse('The host in this address is not valid.') }
  return { url: `${url.origin}${url.pathname.replace(/\/+$/, '')}`, name: url.hostname }
}

export function parseHost(value) {
  const refuse = message => { throw new InputError('host', message) }
  const given = text(value)
  if (!given) refuse('Enter an SSH host.')
  if (!/^[\w.@:[\]%-]+$/.test(given)) refuse('An SSH host can only contain letters, digits and . - _ @ : [ ] %.')
  const at = given.lastIndexOf('@')
  const user = at < 0 ? undefined : given.slice(0, at)
  const place = given.slice(at + 1)
  // host, host:port, [address]:port, or an IPv6 address without a port
  const [, inner, plain, port] = /^(?:\[([^[\]]+)\]|([^:[\]]+))(?::([^:]*))?$/.exec(place) ?? []
  const host = plain ?? inner ?? place
  if (!host || user === '' || (plain === undefined && !isIPv6(host))) refuse('Enter the SSH host as host, user@host or user@host:port.')
  if (user?.includes(':')) refuse('A password cannot be part of the SSH host.')
  if (user && /[[\]]/.test(user)) refuse('An SSH user cannot contain [ or ].')
  if (host.startsWith('-') || user?.startsWith('-')) refuse('An SSH host or user cannot start with “-”.')
  return { host, user, port: port === undefined ? undefined : parsePort(port, 'host', 'The SSH port') }
}

export function parseServer(input) {
  if (input?.kind === 'address') {
    const { url, name } = parseAddress(input.address)
    return { kind: 'address', name: text(input.name) || name, url }
  }
  if (input?.kind === 'ssh') {
    const { host, user, port } = parseHost(input.host)
    return {
      kind: 'ssh', name: text(input.name) || host, sshHost: host, ...user && { sshUser: user }, ...port && { sshPort: port },
      port: input.port === '' || input.port == null ? 11434 : parsePort(input.port, 'port', 'The Ollama port')
    }
  }
  throw new InputError('address', 'Enter an address or an SSH host.')
}

export function parseToken(value) {
  const token = text(value)
  if (!token) throw new InputError('token', 'Enter a token.')
  if (!/^[ -~]+$/.test(token)) throw new InputError('token', 'The token contains a line break or a character that cannot be sent.')
  return token
}

// The SSH host as a person writes it, and as parseServer reads it.
export const sshAddress = ({ sshUser, sshHost, sshPort }) =>
  `${sshUser ? `${sshUser}@` : ''}${sshPort && sshHost.includes(':') ? `[${sshHost}]` : sshHost}${sshPort ? `:${sshPort}` : ''}`

const place = server => server.kind === 'ssh' ? `ssh ${sshAddress(server)} ${server.port}` : server.url

function readList(value) {
  if (value === null) return { v: 1, selected: LOCAL_ID, servers: [], loose: [] }
  if (value.v !== 1 || !Array.isArray(value.servers) || !Array.isArray(value.loose)) throw new Error(UNREADABLE)
  const used = [LOCAL_ID, ...value.loose]
  for (const { id, dest, tokenKey, ...server } of value.servers) {
    const read = parseServer({ ...server, address: server.url, host: server.sshHost && sshAddress(server) })
    const key = tokenKey === undefined || (text(tokenKey) && server.url?.startsWith('https:'))
    if (!isDeepStrictEqual(read, server) || !text(id) || !text(dest) || !key || used.includes(id) || used.includes(tokenKey)) throw new Error(UNREADABLE)
    used.push(id, ...key && tokenKey ? [tokenKey] : [])
  }
  if (!value.loose.every(text)) throw new Error(UNREADABLE)
  return value
}

// `onWrite` hears of every change at the moment it counts, with the id of a server whose destination or
// token is another one now, or that is gone.
export async function openServers({ storage, secrets, protection, busy, chatted = () => false, onWrite = () => {}, localUrl = 'http://127.0.0.1:11434' }) {
  const local = { id: LOCAL_ID, kind: 'local', name: 'This computer', url: localUrl, dest: LOCAL_ID }
  const changing = new Set()
  let list = readList(null)
  let problem = null
  let locked = false // Orca did not hand out the list, so nothing may be written over it
  let ended = false // the next worker may have the list already

  // What other parts see of a server. `to` counts the changes of its destination and its token, so a higher one is newer. It
  // is stored with the list, so it goes on after a restart.
  const visible = ({ tokenKey, ...server }) => ({ ...server, to: list.changes?.[server.id] ?? 0, hasToken: Boolean(tokenKey) })
  let aside // a stored value that is no list. It stays, and is reported at every start, until the person saves a server.

  async function write(next) {
    if (locked) throw new Error(UNREADABLE)
    if (aside !== undefined) await storage.set(keptKey(LIST, aside), aside)
    if (ended) throw cancelled()
    await storage.set(LIST, next)
    aside = undefined
    list = next
  }

  // Deletes the tokens that no server uses. What fails stays noted for the next change or start.
  async function sweep() {
    const gone = []
    for (const key of list.loose) await secrets.delete(key).then(() => gone.push(key), () => {})
    if (gone.length) await write({ ...list, loose: list.loose.filter(key => !gone.includes(key)) }).catch(() => {})
  }

  const all = () => [local, ...list.servers]

  function current(id, dest) {
    const server = all().find(server => server.id === id && server.dest === dest)
    if (!server) throw new InputError('dest', 'This server was changed or removed in the meantime.')
    return server
  }

  function changeable(id, dest) {
    if (id === LOCAL_ID) throw new InputError('dest', 'This computer cannot be changed or removed.')
    return current(id, dest)
  }

  // Runs one change after another. `job` gets a function that marks the server as changing.
  let last = Promise.resolve()
  function turn(job) {
    const run = last.then(async () => {
      let marked
      const mark = (id, chat) => {
        const running = busy(id)
        if (running) throw new InputError('busy', `This has to wait for ${running}.`)
        if (chatted(id) && !chat) throw new InputError('chat', 'A chat with this server began in the meantime, and this would end it.')
        changing.add(marked = id)
      }
      const store = async next => {
        await write({ ...next, unread: undefined })
        changing.delete(marked)
        onWrite(marked)
      }
      try { return await job(mark, store) } finally {
        changing.delete(marked)
        await sweep()
      }
    })
    last = run.catch(() => {})
    return run
  }

  function unique(server, id) {
    const others = all().filter(other => other.id !== id)
    if (others.some(other => other.name.toLowerCase() === server.name.toLowerCase())) {
      throw new InputError('name', `The name “${server.name}” is already in use.`)
    }
    const { protocol, hostname, port, pathname } = server.url ? new URL(server.url) : {}
    const mine = protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(hostname) && port === new URL(localUrl).port && pathname === '/'
    const same = mine ? local : others.find(other => place(other) === place(server))
    if (same) throw new InputError(server.kind === 'ssh' ? 'host' : 'address', `This server is already listed as ${same.name}.`)
  }

  // The rules of the form. `token` is a new one, `null` to remove the saved one, or not there to keep it.
  function read({ id, dest, input, token }) {
    const server = parseServer(input)
    if (server.name.length > 5000) throw new InputError('name', 'This name is too long.') // it has to fit into every request that names the server
    const secret = token == null ? undefined : parseToken(token)
    const https = server.url?.startsWith('https:')
    if (secret && !https) throw new InputError('token', 'A token needs an address that starts with https://.')
    const old = id ? changeable(id, dest) : undefined
    const other = !old || place(old) !== place(server)
    if (old?.tokenKey && other && token === undefined) {
      throw new InputError('token', https
        ? 'The saved token belongs to the earlier address. Enter it again or remove it.'
        : 'A token needs an address that starts with https://. Remove the token first.')
    }
    return { server, secret, old, other, moved: other || Boolean(secret) || (token === null && Boolean(old.tokenKey)) }
  }

  async function protect(secret) {
    if (secret && await protection().catch(() => {}) !== 'os-keyring') {
      throw new InputError('token', 'This computer’s key store is not available, so the token cannot be stored safely.')
    }
  }

  // The token goes only to the exact address it was entered for.
  async function tokenFor(id, url) {
    const server = list.servers.find(server => server.id === id)
    if (!server?.tokenKey || server.url !== url) return undefined
    let saved
    try { if (await protection() === 'os-keyring') saved = JSON.parse(await secrets.get(server.tokenKey)) } catch {}
    if (!list.servers.includes(server)) return tokenFor(id, url) // changed meanwhile
    if (!text(saved?.token) || saved.url !== url) throw new OllamaError('signin', 'The saved token could not be read from this computer’s key store.')
    return saved.token
  }

  try {
    const value = await storage.get(LIST) ?? null
    try { list = readList(value) } catch { aside = value }
    // `unread` stays in the list until a server was saved, so that a restart before that still reports it.
    if (aside !== undefined || list.unread) {
      problem = `${UNREADABLE} The list starts empty, and the old one is kept in the plugin’s storage.`
    }
  } catch {
    problem = UNREADABLE
    locked = true
  }
  await sweep()

  return {
    list: () => all().map(visible),
    get: (id, dest) => visible(current(id, dest)),
    selected: () => all().some(server => server.id === list.selected) ? list.selected : LOCAL_ID,
    changing: id => changing.has(id),
    problem: () => problem,

    select: (id, dest) => turn(async () => {
      current(id, dest)
      if (list.selected === id) return
      await write({ ...list, selected: id })
      onWrite()
    }),

    save: form => turn(async (mark, store) => {
      const { token } = form
      const { server, secret, old, other, moved } = read(form)
      unique(server, old?.id)
      if (old && moved) mark(old.id, form.chat)
      await protect(secret)
      const entry = { id: old?.id ?? randomUUID(), dest: other ? randomUUID() : old.dest, ...server }
      if (old?.tokenKey && form.token === undefined) entry.tokenKey = old.tokenKey
      if (secret) {
        entry.tokenKey = `token:${randomUUID()}`
        await write({ ...list, unread: list.unread || aside !== undefined || undefined, loose: [...list.loose, entry.tokenKey] })
        await secrets.set(entry.tokenKey, JSON.stringify({ url: server.url, token: secret }))
      }
      await store({
        ...list,
        ...old && moved && { changes: { ...list.changes, [old.id]: (list.changes?.[old.id] ?? 0) + 1 } },
        servers: old ? list.servers.map(other => other === old ? entry : other) : [...list.servers, entry],
        loose: [...list.loose.filter(key => key !== entry.tokenKey), ...old?.tokenKey && old.tokenKey !== entry.tokenKey ? [old.tokenKey] : []]
      })
      return { id: entry.id, dest: entry.dest }
    }),

    // What a form would save, for Test connection. `same` when that is what the saved server has already.
    async trial(form) {
      const { server, secret, moved } = read(form)
      await protect(secret)
      return { server, token: secret, same: !moved }
    },

    remove: (id, dest, { chat } = {}) => turn(async (mark, store) => {
      const old = changeable(id, dest)
      mark(id, chat)
      await store({
        ...list,
        selected: list.selected === id ? LOCAL_ID : list.selected,
        servers: list.servers.filter(server => server !== old),
        loose: [...list.loose, ...old.tokenKey ? [old.tokenKey] : []]
      })
    }),

    tokenFor,
    close() { ended = true }
  }
}
