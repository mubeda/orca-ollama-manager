import { parseHost } from './servers.mjs'

const MOST_HOSTS = 1000
const MOST_NAME = 255

// As the page shows them: by their lower-case form, code unit by code unit, and two that differ only in case by their own spelling.
const before = (a, b) => a < b ? -1 : a > b ? 1 : 0
const inOrder = (a, b) => before(a.toLowerCase(), b.toLowerCase()) || before(a, b)

// The form for a server takes it as an SSH host as it is: without a user, without a port, in this spelling.
function plain(name) {
  try {
    const { host, user, port } = parseHost(name)
    return host === name && user === undefined && port === undefined
  } catch { return false }
}

// The SSH hosts that Orca is connected to and that the SSH settings name, for the page to offer as servers.
// Orca is asked only while a page says that it is there, and of several reads the one that began last counts.
export function createOffers({ state, servers, runOrca, names }) {
  const ended = new AbortController()
  let kept = [] // what the read that counts found
  let turn = 0

  function show() {
    const added = new Set(servers.list().map(({ sshHost }) => sshHost))
    state.show('offers', [...new Set(kept)].filter(name => !added.has(name)).sort(inOrder).map(name => ({ name })))
  }

  // Orca gives no address, so only a name that the person's own settings hold leads somewhere.
  async function find() {
    // Every page is asked anew: an answer from before can be that of a panel that was closed since.
    if (!await state.stillOpen(0) || ended.signal.aborted) return []
    const { hosts } = await runOrca(['host', 'list', '--json'], { signal: ended.signal })
    if (!Array.isArray(hosts) || hosts.length > MOST_HOSTS) return []
    const held = new Set(await names())
    return hosts.filter(host => host?.kind === 'ssh' && host.connected === true && typeof host.name === 'string' &&
      host.name.length <= MOST_NAME && held.has(host.name) && plain(host.name)).map(({ name }) => name)
  }

  // A read that fails offers nothing, and says nothing.
  async function read() {
    const mine = ++turn
    const found = await find().catch(() => [])
    if (mine !== turn) return // a later one began, or the last page closed
    kept = found
    show()
  }

  // A page that begins to count gets nothing from before, in whichever window: that can be what a closed panel was offered.
  function arrive() {
    kept = []
    show()
    return read()
  }

  state.onArrive(arrive)
  state.onPages(() => {
    if (state.pages()) return
    turn++
    kept = []
    show()
  })

  return { read, arrive, show, close: () => ended.abort() }
}
