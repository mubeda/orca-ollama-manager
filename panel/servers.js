const TONES = { running: 'good', 'not-answering': 'bad', 'not-ollama': 'bad', 'sign-in': 'warn', 'too-old': 'warn', 'not-connected': 'warn' }
const isLocal = server => server.kind === 'local'
const overSsh = server => server.kind === 'ssh'
// An SSH server is only unchecked while it connects.
const connecting = server => overSsh(server) && server.state === 'not-checked'
const stateOf = server => connecting(server) ? TEXT.connecting : server.starting && server.state !== 'running' ? TEXT.here.starting : TEXT.states[server.state]
const at = server => ({ serverId: server.id, dest: server.dest })
// The list can be older than the state, which already names the server's new destination.
const selectedServer = () => app.items('servers')?.find(({ id, dest }) => id === app.state.selected && dest === app.state.lists.models.dest)

async function run(name, input, how = act) {
  const answer = await how(name, input)
  if (!answer.ok) toast(answer.error.message, 'bad')
}

let refreshing = false
async function refresh(server) {
  if (refreshing) return
  refreshing = true
  app.changed()
  await run('refresh', at(server))
  refreshing = false
  app.changed()
}

const pageHead = () => el('header', { class: 'page-head' },
  el('span', { class: 'logo' }, icon('logo')), el('h1', {}, TEXT.title),
  iconButton('plus', TEXT.addServer, () => openServerForm()),
  iconButton('refresh', TEXT.refresh, () => {
    const server = selectedServer()
    if (server) refresh(server) // first: it is not sent again when Orca takes no more messages, the hosts are
    readHosts()
  }, { 'aria-busy': refreshing ? 'true' : 'false' }))

const notice = (text, tone = 'warn') => el('p', { class: `notice ${tone}` }, icon('alert'), el('span', {}, text))

const sectionHead = (title, count, ...more) => el('header', { class: 'section-head' },
  el('h2', {}, title), count !== undefined && el('span', { class: 'count' }, number(count)), more)

// A menu can stay open while another window changes its server. The state knows first where the selected one points.
const latest = server => (server.id !== app.state.selected || server.dest === app.state.lists.models.dest) &&
  app.items('servers')?.find(({ id, dest }) => id === server.id && dest === server.dest)

function serverMenu(server) {
  // What comes of it is shown for the selected server only, and selecting one connects it.
  const items = connecting(server) ? [] : [server.next === 'connect' ? { label: TEXT.connect, icon: 'plug', run: () => run(server.id === app.state.selected ? 'connect' : 'select', at(server)) }
    : { label: TEXT.checkAgain, icon: 'refresh', run: () => refresh(server) }]
  if (isLocal(server)) items.push(...localMenu(server))
  else {
    items.push(
      { label: TEXT.edit, icon: 'edit', run: () => openServerForm(latest(server)) },
      { label: TEXT.remove, icon: 'trash', danger: true, run: () => confirmRemove(latest(server)) }
    )
  }
  return items
}

function serverRow(server) {
  const { id, name, state, version, installed, loaded, stale, checkedAt } = server
  const facts = state === 'running' ? [version, installed !== null && TEXT.models(installed), loaded !== null && TEXT.loaded(loaded)] : []
  if (stale && checkedAt) facts.push(TEXT.asOf(time(checkedAt)))
  if (server.answering) facts.unshift(TEXT.chat.answering)
  const chosen = id === app.state.selected
  const labels = () => {
    const now = latest(server)
    return now && serverMenu(now).map(({ label }) => label).join()
  }
  const open = ({ currentTarget }) => {
    const offered = labels()
    openMenu(currentTarget, serverMenu(server), () => offered && labels() === offered)
  }
  return el('li', { class: chosen ? 'server chosen' : 'server', 'data-key': id },
    el('button', { type: 'button', class: 'server-main', 'aria-current': chosen ? 'true' : undefined, title: server.address, onclick: () => run('select', at(server)) },
      el('span', { class: `dot ${TONES[state] ?? ''}`, 'aria-hidden': 'true' }),
      el('span', { class: 'server-text' },
        el('span', { class: 'server-name' }, name),
        el('span', { class: 'meta' }, el('span', { class: `state ${TONES[state] ?? ''}` }, stateOf(server)), facts.filter(Boolean).map(fact => el('span', {}, fact))))),
    iconButton('more', TEXT.actionsOf(name), open, { 'aria-haspopup': 'menu', 'aria-expanded': 'false' }))
}

function serverSection() {
  const servers = app.items('servers')
  return el('section', { class: 'section', 'data-key': 'servers' },
    sectionHead(TEXT.servers, servers?.length),
    servers ? el('ul', { class: 'rows' }, servers.map(serverRow)) : skeleton(2, TEXT.loading))
}

const MOST_OFFERS = 20
const offerKey = name => `offer ${name}`

// The SSH hosts that Orca is connected to and that have no server here. A row keeps its key, so that its Add control stays
// that of one host when rows above it go.
function offerSection() {
  const offers = app.state.known && app.items('offers')
  if (!offers?.length) return
  return el('section', { class: 'section', 'data-key': 'offers' },
    sectionHead(TEXT.offers, offers.length),
    el('ul', { class: 'rows' }, offers.slice(0, MOST_OFFERS).map(({ name }) => el('li', { class: 'offer', 'data-key': offerKey(name) },
      el('span', { class: 'dot', 'aria-hidden': 'true' }),
      el('span', { class: 'server-text' }, el('span', { class: 'server-name' }, name), el('span', { class: 'meta' }, el('span', {}, TEXT.inSshSettings))),
      button(TEXT.add, () => openServerForm(undefined, undefined, { name }), { icon: 'plus', tone: 'small', 'aria-label': TEXT.addHost(name) })))),
    offers.length > MOST_OFFERS && el('p', { class: 'hint' }, TEXT.moreHosts(offers.length - MOST_OFFERS)))
}

// The rows that are being read, with a dot and two lines each.
const skeleton = (rows, words) => el('div', { class: 'skeleton' },
  words && el('p', {}, el('span', {}), words), Array.from({ length: rows }, () => el('div', { 'aria-hidden': 'true' }, el('i', {}), el('i', {}), el('i', {}))))

let seen // what was last seen of the selected server

// After every redraw: gives what became of the selected server.
function serverNews() {
  const server = selectedServer()
  if (!server) return
  const { id, name, state, starting, reason, note } = server
  const words = [`${name}: ${stateOf(server)}.`, state === 'running' ? note : !starting && reason].filter(Boolean).join(' ')
  const news = seen?.id === id && seen.words !== words ? words : undefined
  seen = { id, words }
  return news
}

// What the panel says about a server that cannot be used, and what to do next.
function serverProblem(server) {
  const { state, reason, command, next, name, starting, output } = server
  const actions = []
  const connects = connecting(server)
  if (isLocal(server)) actions.push(...localActions(server))
  if (connects || next === 'connect') {
    actions.push(button(TEXT.connect, () => run('connect', at(server)), { icon: connects ? 'refresh' : 'plug', tone: 'primary', busy: connects, 'aria-busy': connects ? 'true' : undefined, 'data-key': 'connect' }))
  } else if (next === 'token') actions.push(button(TEXT.enterToken, () => openServerForm(server, 'token'), { icon: 'key', tone: 'primary', 'data-key': 'token' }))
  else if (['address', 'certificate'].includes(next) && !isLocal(server)) actions.push(button(TEXT.editServer, () => openServerForm(server), { icon: 'edit', 'data-key': 'edit' }))
  if (!connects && !starting && next !== 'connect') actions.push(button(TEXT.tryAgain, () => refresh(server), { icon: 'refresh', busy: refreshing, 'data-key': 'again' }))
  if (!chatting()) actions.push(chatButton(server))
  return emptyState({
    icon: { 'sign-in': 'key', 'not-running': 'power', 'not-installed': 'power' }[state] ?? 'plug', tone: TONES[state],
    title: `${name}: ${stateOf(server)}`, actions,
    ...!starting && { text: reason, command, output, hint: (overSsh(server) && TEXT.nextOverSsh[next]) || (isLocal(server) && TEXT.nextHere[next]) || TEXT.next[next] }
  })
}

function serverContent() {
  const server = selectedServer()
  if (!server) return skeleton(3, app.items('servers') && TEXT.loading) // without the list, that one says it
  return el('section', { class: 'section', tabindex: '-1', 'data-key': `content ${server.id} ${server.dest}`, 'aria-label': server.name },
    server.state === 'not-checked' && !connecting(server) ? [skeleton(3, TEXT.checking(server.name)), chatButton(server)]
      : server.state === 'running' ? [server.note && notice(server.note), runningContent(server)] : [serverProblem(server), app.items('memory') && app.head('memory').total > 0 && memorySection()])
}

const hasChat = server => Boolean(app.items('servers')?.find(({ id }) => id === server?.id)?.chatted)

function confirmRemove(server) {
  let busy = false
  let chat // whether the question says that it ends the chat
  const message = document.createTextNode('')
  const holds = () => {
    if (busy || chat === hasChat(server)) return
    chat = hasChat(server)
    message.data = [TEXT.removeBody, chat && TEXT.chat.endedByRemoval].filter(Boolean).join(' ')
  }
  holds()
  const dialog = openDialog({
    title: TEXT.removeTitle(server.name), message, holds,
    actions: [
      button(TEXT.cancel, () => dialog.close()),
      button(TEXT.removeServer, async () => {
        if (busy) return
        busy = true
        const answer = await act('server.remove', { ...at(server), chat })
        dialog.close()
        toast(answer.ok ? TEXT.removed(server.name) : answer.error.message, answer.ok ? 'good' : 'bad')
      }, { icon: 'trash', tone: 'danger' })
    ]
  })
  dialog.querySelector('footer button').focus()
}

// The scheme, host, port and path of an address as it was typed, to see whether it still means the same.
function destination(text) {
  const address = text.trim()
  try { return new URL(address.includes('://') ? address : `http://${address}`).href.replace(/\/$/, '') } catch { return address }
}

const MOST_INPUT = 64 * 1024 // more is refused by Orca

// `offer` is a host that Orca is connected to: the form for a new server opens with it, and adds nothing until it is saved.
function openServerForm(server, focus, offer) {
  const texts = TEXT.form
  const id = `form-${++ids}`
  let kind = server?.kind ?? (offer ? 'ssh' : 'address')
  let hosts // the names in the person's SSH configuration
  let token = server?.hasToken ? 'saved' : 'field' // or 'removed'
  let typedFor // the destination a token was typed for
  let emptied = false
  let errors = {}
  let result // of Test connection
  let busy // 'test' or 'save'
  let attempt = 0
  let chat // whether the form says that it can end the chat

  const field = name => form.querySelector(`[name="${name}"]`)

  function redraw() {
    morph(form, draw())
  }

  const shown = () => ({ address: ['address', 'name', 'token'], ssh: ['host', 'port', 'name'] })[kind]

  // What belongs to the other kind is hidden, so that a change of the kind takes nothing away.
  const input = (name, label, hint, props) => el('div', { class: 'field', 'data-key': name, hidden: !shown().includes(name) },
    el('label', { for: `${id}-${name}` }, label, name === 'name' && el('span', { class: 'optional' }, ` (${texts.optional})`)),
    el('input', {
      id: `${id}-${name}`, name, type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
      'aria-describedby': `${id}-${name}-hint`, 'aria-invalid': errors[name] ? 'true' : undefined, readonly: busy === 'save', oninput: () => changed(name), ...props
    }),
    el('p', { id: `${id}-${name}-hint`, class: errors[name] ? 'hint error' : 'hint', 'aria-live': 'polite' }, errors[name] ?? hint))

  // The field would take a line break out and make another token of what was pasted.
  function pasted(event) {
    if (busy === 'save' || !/[\r\n]/.test(event.clipboardData.getData('text').trim())) return
    event.preventDefault()
    changed('token')
    errors.token = texts.tokenBreak
    redraw()
  }

  function tokenPart() {
    const set = (value, label) => button(label, () => {
      if (busy === 'save') return
      outdated()
      token = value
      errors = {}
      redraw()
      form.querySelector('[data-key="token"] input, [data-key="saved"] button').focus()
    }, { tone: 'small', 'aria-describedby': errors.token && token !== 'field' ? `${id}-token-hint` : undefined })
    if (token === 'field') {
      return [
        input('token', texts.token, emptied ? texts.tokenEmptied : texts.tokenHint, { type: 'password', autocomplete: 'new-password', onpaste: pasted }),
        server?.hasToken && el('div', { class: 'choices', 'data-key': 'choices' }, set('saved', texts.keepSaved), set('removed', texts.removeSaved))
      ]
    }
    return el('div', { class: 'field', 'data-key': 'saved', role: 'group', 'aria-label': texts.token },
      el('span', { class: 'label' }, texts.token),
      el('div', { class: 'saved' }, icon('key'), el('span', {}, token === 'saved' ? texts.tokenSaved : texts.tokenRemoved),
        token === 'saved' ? [set('field', TEXT.replace), set('removed', TEXT.remove)] : set('saved', TEXT.keep)),
      errors.token && el('p', { id: `${id}-token-hint`, class: 'hint error' }, errors.token))
  }

  function changeKind(event) {
    outdated()
    errors = {}
    kind = event.currentTarget.value
    suggest()
    redraw()
  }

  const kindPart = () => el('fieldset', { class: 'field', 'data-key': 'kind' },
    el('legend', {}, texts.kind),
    el('div', { class: 'segments' }, Object.entries(texts.kinds).map(([value, label]) => el('label', {},
      el('input', { type: 'radio', name: 'kind', value, checked: value === kind, disabled: busy === 'save' && value !== kind, onchange: changeKind }), label))))

  function suggest() {
    if (kind !== 'ssh' || hosts) return
    hosts = []
    const read = () => ask('ssh.hosts').then(answer => {
      hosts = answer.hosts ?? []
      redraw()
    }, error => { if (error?.retryAfterMs && form.isConnected) rest(0, error).then(read) }) // otherwise it goes without them
    read()
  }

  // The line of an offered host holds only as long as the host is the name that Orca gave.
  const asOffered = () => offer && kind === 'ssh' && (field('host')?.value ?? offer.name) === offer.name

  const draw = () => el('form', { class: 'form', novalidate: true, onsubmit: save },
    !server && kindPart(),
    input('address', texts.address, texts.addressHint, { value: kind === 'address' ? server?.address : undefined, required: true, inputmode: 'url' }),
    input('host', texts.host, texts.hostHint, {
      value: offer?.name ?? (kind === 'ssh' ? server?.address : undefined), required: true, list: `${id}-hosts`,
      'aria-describedby': asOffered() ? `${id}-host-hint ${id}-offered` : `${id}-host-hint` // a hidden line would be read out, too
    }),
    offer && el('p', { id: `${id}-offered`, class: 'hint', 'data-key': 'offered', hidden: !asOffered() }, texts.offered),
    el('datalist', { id: `${id}-hosts` }, hosts?.map(value => el('option', { value }))),
    input('port', texts.port, texts.portHint, { value: server?.port ?? 11434, inputmode: 'numeric' }),
    input('name', texts.name, texts.nameHint, { value: server?.name }),
    tokenPart(),
    server && el('p', { class: 'hint warn', 'data-key': 'chat', role: 'status' }, (chat = hasChat(server)) && TEXT.chat.endedByForm),
    el('div', { class: 'result', role: 'status' }, result && el('p', { class: result.ok ? 'good' : 'bad' }, icon(result.ok ? 'check' : 'alert'), el('span', {}, result.text)),
      result?.command && commandLine(result.command)),
    el('footer', { class: 'form-foot' },
      button(busy === 'test' ? texts.testing : texts.test, test, { icon: 'plug', busy }),
      button(busy === 'save' ? texts.saving : texts.save, undefined, { icon: 'check', tone: 'primary', busy, type: 'submit' })))

  // A test that is still running was about another input.
  function outdated() {
    attempt++
    busy = result = undefined
  }

  function changed(name) {
    outdated()
    delete errors[name]
    const typed = field('token')
    if (name === 'token') {
      typedFor = typed.value ? destination(field('address').value) : undefined
      emptied = false
    } else if (name === 'address' && typed?.value && destination(field('address').value) !== typedFor) {
      typed.value = ''
      typedFor = undefined
      emptied = true
    }
    if (name === 'address') delete errors.token
    if (name === 'port') delete errors.host // together they can be those of another server
    if (['address', 'host'].includes(name) && !field('name').value.trim()) delete errors.name // the name was made from this
    redraw()
  }

  async function send(job) {
    if (busy) return
    const typed = field('token')?.value
    const form = {
      id: server?.id ?? null, dest: server?.dest ?? null, ...chat && { chat },
      input: { kind, name: field('name').value, ...kind === 'ssh' ? { host: field('host').value, port: field('port').value } : { address: field('address').value } },
      ...kind === 'address' && { ...token === 'removed' && { token: null }, ...token === 'field' && (typed || server?.hasToken) && { token: typed } }
    }
    errors = {}
    if (new Blob([JSON.stringify(form)]).size > MOST_INPUT) {
      result = { ok: false, text: texts.tooLong }
      return redraw()
    }
    const mine = ++attempt
    busy = job
    result = undefined
    redraw()
    const answer = job === 'save' ? await act('server.save', form)
      : await ask('server.test', form).catch(() => ({ ok: false, error: { field: null, message: TEXT.noAnswer } }))
    if (mine !== attempt && job === 'test') return
    busy = undefined
    if (!answer.ok) {
      const { field: name, message, command } = answer.error
      if (shown().includes(name)) errors[name] = message
      else result = { ok: false, text: message, command }
    }
    return answer
  }

  function showErrors() {
    redraw()
    form.querySelector('[aria-invalid], .field:has(.error) button')?.focus()
  }

  async function test() {
    const answer = await send('test')
    if (!answer) return
    if (server && !latest(server)) {
      errors = {}
      result = { ok: false, text: TEXT.changedElsewhere }
    }
    else if (answer.ok) result = { ok: true, text: texts.works(answer.version) }
    showErrors()
  }

  async function save(event) {
    event.preventDefault()
    const answer = await send('save')
    if (!answer) return
    if (!answer.ok && !dialog.open) return toast(answer.error.message, 'bad')
    if (answer.ok) {
      dialog.close()
      return toast(TEXT.saved(field('name').value.trim() || field(kind === 'ssh' ? 'host' : 'address').value.trim()))
    }
    showErrors()
  }

  const form = el('form')
  suggest()
  morph(form, draw())
  const dialog = openDialog({
    title: server ? TEXT.editServer : TEXT.addServer, body: form, holds() { if (server && chat !== hasChat(server)) redraw() },
    again: offer && (() => [...document.querySelectorAll('#app .offer')].find(row => row.dataset.key === offerKey(offer.name))?.querySelector('button'))
  })
  if (focus === 'token') form.querySelector('[data-key="token"] input, [data-key="saved"] button').focus()
  else field(kind === 'ssh' ? 'host' : 'address').focus()
}
