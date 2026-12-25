// Every text the panel shows, except those that come from the worker.
const TEXT = {
  title: 'Ollama', close: 'Close', cancel: 'Cancel', tryAgain: 'Try again', refresh: 'Refresh',
  servers: 'Servers', addServer: 'Add server', editServer: 'Edit server', removeServer: 'Remove server',
  actionsOf: name => `Actions for ${name}`,
  offers: 'Connected in Orca', inSshSettings: 'In your SSH settings', add: 'Add', addHost: name => `Add ${name}`,
  moreHosts: count => `${number(count)} more ${count === 1 ? 'is not shown. It' : 'are not shown. They'} can be added with ${TEXT.addServer}.`,
  checkAgain: 'Check again', edit: 'Edit', remove: 'Remove', replace: 'Replace', keep: 'Keep it',
  offline: 'The plugin does not answer. Trying again…',
  lost: 'The plugin did not answer. This may have been carried out, so look at the list before you try again.',
  noAnswer: 'The plugin did not answer. Try again.',
  changedElsewhere: 'This server was changed or removed in the meantime.',
  states: {
    running: 'Running', 'not-running': 'Not running', 'not-installed': 'Not installed', 'not-answering': 'Not answering',
    'not-connected': 'Not connected', 'sign-in': 'Sign-in needed', 'not-ollama': 'Not Ollama', 'too-old': 'Too old', 'not-checked': 'Not checked'
  },
  checking: name => `Checking ${name}…`, connect: 'Connect', connecting: 'Connecting…', copy: 'Copy', copied: 'Copied',
  copyByHand: 'The text is selected. Copy it with the keyboard.',
  asOf: time => `as of ${time}`,
  models: count => `${number(count)} ${count === 1 ? 'model' : 'models'}`,
  loaded: count => `${number(count)} in memory`,
  next: {
    token: 'Enter the access token of this server.',
    address: 'Check the address of this server.',
    update: 'Update Ollama on that computer, then try again.',
    certificate: 'The server needs a certificate that this computer trusts. A private authority has to be added to the trusted certificates of this computer.',
    retry: 'Check that the server is switched on and can be reached from this computer.',
    install: 'Install Ollama, then try again.'
  },
  nextHere: { address: 'Another program may be using the address of Ollama. End it, start Ollama and try again.', retry: 'Wait a moment, then try again.' },
  nextOverSsh: { address: 'Check the Ollama port of this server.', retry: 'Check that Ollama runs on that computer and uses this port, then try again.' },
  enterToken: 'Enter token',
  here: {
    start: 'Start Ollama', starting: 'Starting…', stop: 'Stop Ollama', stopping: 'Stopping…', howToStop: 'How to stop Ollama',
    download: 'Open download page', notOpened: 'The page could not be opened. Copy its address instead.', output: 'What Ollama printed last',
    stopTitle: 'Stop Ollama on this computer?',
    stopBody: running => `Programs that use it lose their connection, and the models leave the memory.${running.length ? ` This also ends ${running.join(', ')}.` : ''}`,
    stopped: 'Ollama is stopped.'
  },
  modelsTitle: 'Models', inMemory: 'In memory', noneInMemory: 'No model is in memory.',
  remote: 'Remote', details: 'Details', pull: 'Pull a model',
  filter: 'Filter models', sortBy: 'Sort by', sorts: { name: 'Name', size: 'Size', modified: 'Modified' },
  noMatch: text => `No model has “${text}” in its name.`,
  noModels: 'No models are installed', noModelsText: name => `Pull a model to use it on ${name}.`,
  modelsFailed: 'The models cannot be read', detailsFailed: 'The details cannot be read', modelGone: 'This model is no longer installed',
  detailsShown: 'The details are shown.',
  operations: 'Operations', clearEnded: 'Clear ended', resume: 'Resume', dismiss: 'Dismiss',
  update: 'Update', delete: 'Delete', load: 'Load', unload: 'Unload', loading: 'Loading…',
  operation: { pull: (model, server) => `the pull of ${model} on ${server}`, update: (model, server) => `the update of ${model} on ${server}`, load: (model, server) => `the loading of ${model} on ${server}` },
  runs: { pull: 'Pulling', update: 'Updating', load: 'Loading' },
  ends: { done: 'Done', failed: 'Failed', cancelled: 'Cancelled', interrupted: 'Interrupted' },
  results: { current: 'Already up to date', updated: 'Updated', unknown: 'Download complete, change could not be verified', loaded: 'Loaded' },
  started: name => `Started: ${name}.`, ended: (name, state) => `${state}: ${name}.`,
  bytesOf: (completed, total) => `${completed} of ${total}`,
  showMore: count => `Show ${number(count)} more`, showFewer: 'Show fewer',
  pullForm: { title: server => `Pull a model to ${server}`, model: 'Model', hint: 'A name from ollama.com/library, for example gemma3:4b.', start: 'Pull', starting: 'Starting…' },
  loadForm: {
    title: (name, server) => `Load ${name} on ${server}`, legend: 'Keep it in memory', start: 'Load', starting: 'Starting…', hint: 'The time starts again each time the model is used.',
    times: [[null, 'For the server’s own time'], ['5m', 'For 5 minutes'], ['30m', 'For 30 minutes'], ['1h', 'For 1 hour'], [-1, 'Until it is unloaded']]
  },
  unloading: name => `${name} is being unloaded.`,
  deleteForm: {
    title: name => `Delete ${name}?`,
    body: (name, size, server) => `${name}${size ? ` (${size})` : ''} is deleted from ${server}. To use it again, it has to be pulled again.`,
    changed: 'This is no longer the model you were asked about, so nothing was deleted.',
    moved: 'The name or the address of this server was changed, so nothing was deleted.',
    waits: running => `This has to wait for ${running}.`,
    deleted: (name, server) => `${name} is deleted from ${server}.`
  },
  outOfDate: time => `Out of date, read at ${time}.`,
  onGpu: (size, percent) => `${size} in GPU memory${percent === undefined ? '' : ` (${percent}%)`}`,
  context: count => `${number(count)} tokens`,
  untilUnloaded: 'Until unloaded', unloadsSoon: 'Unloads in under a minute', unloadsIn: minutes => `Unloads in ${number(minutes)} min`,
  cut: 'This is only the first part. The rest was left out, because it is too long.',
  detail: {
    family: 'Family', parameterSize: 'Parameters', quantization: 'Quantization', format: 'Format', context: 'Context length', capabilities: 'Capabilities',
    parameters: 'Settings', template: 'Template', license: 'License'
  },
  form: {
    kind: 'Connection', kinds: { address: 'Address', ssh: 'SSH' },
    host: 'SSH host', hostHint: 'A name from your SSH settings, or for example alice@gpu-box:2222. It has to accept your key without a question.',
    offered: 'Orca gave only this name. The SSH settings of this computer decide which machine it is.',
    port: 'Ollama port', portHint: 'The port that Ollama uses on that computer.',
    address: 'Address', addressHint: 'For example 192.0.2.7:11434 or https://ollama.example.com',
    name: 'Name', nameHint: 'Shown in the list. Without a name, the host is shown.', optional: 'optional',
    token: 'Access token', tokenHint: 'Only for a server behind a sign-in, at an address that starts with https://.',
    keepSaved: 'Keep the saved token', removeSaved: 'Remove the saved token',
    tokenSaved: 'A token is saved.', tokenRemoved: 'The token is removed when you save.',
    tokenBreak: 'What you pasted has a line break in it, so it is not one token.', tooLong: 'This is too long to be sent. Shorten what you entered.',
    tokenEmptied: 'The address changed, so the token was cleared. Enter it again if this address needs one.',
    test: 'Test connection', testing: 'Testing…', save: 'Save server', saving: 'Saving…',
    works: version => `Connected. Ollama ${version} answers.`
  },
  chat: {
    open: 'Chat', title: name => `Chat with ${name}`, back: 'Back to the lists', new: 'New chat', model: 'Model', choose: 'Choose a model', early: 'The conversation is still being read. Try again in a moment.',
    conversation: 'Conversation', message: 'Message', you: 'You', send: 'Send', stop: 'Stop', stopping: 'Stopping…', again: 'Regenerate', code: 'Code',
    empty: 'Nothing was written yet. The conversation is kept only as long as the plugin runs.',
    sending: 'Sending…', thinking: 'Thinking…', loading: 'The model has not answered yet. One that is not in memory is loaded first.',
    nothing: 'The model gave no answer.', begins: model => `${model} answers.`,
    ends: { complete: 'The answer is complete.', stopped: 'Stopped', failed: 'The answer failed.' }, ended: 'The answer ended.', discarded: 'The chat was discarded.',
    tokens: count => `${number(count)} ${count === 1 ? 'token' : 'tokens'}`, perSecond: value => `${fixed(value)} tokens/s`, seconds: value => `${fixed(value)} s`,
    unencrypted: 'Messages to this server are not encrypted.', remote: 'Messages to this model leave the server, with the conversation so far.',
    noModel: 'This server has no model that can chat.', gone: model => `${model} is no longer in the list. Choose another model.`, mute: model => `${model} cannot chat. Choose another model.`,
    away: name => `${name} is not running, so nothing was sent.`, tooLong: 'This is too long to be sent. Shorten it.', busy: 'Orca takes no more messages at the moment. Try again.',
    restarted: 'The chat ended, because the plugin was started again.', notTaken: 'The plugin did not take this message, so it was not sent.',
    unsure: 'The plugin was started again, so it cannot say whether this message was sent.',
    newTitle: 'Start a new chat?', newBody: name => `The conversation with ${name} is discarded, and an answer that is being written ends.`, discarding: 'The conversation is being discarded…',
    notCopied: 'The answer could not be copied.', answering: 'Answering', answer: model => `the answer of ${model}`,
    endedByForm: 'Another address, SSH host, port or token ends the chat with this server.', endedByRemoval: 'The chat with it ends, too.'
  },
  saved: name => `${name} is saved.`,
  removed: name => `${name} is removed.`,
  removeTitle: name => `Remove ${name}?`,
  removeBody: 'The server is removed from this list, and its saved token if it has one. Nothing changes on the server itself.'
}

const number = value => value.toLocaleString()
const fixed = value => value.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })

function time(ms) {
  const date = new Date(ms)
  const today = date.toDateString() === new Date().toDateString()
  return date.toLocaleString(undefined, { ...!today && { month: 'short', day: 'numeric' }, hour: '2-digit', minute: '2-digit' })
}

// Elements. Text only ever becomes a text node, so nothing a server sends is read as markup.

const HANDLERS = ['onclick', 'oninput', 'onchange', 'onsubmit', 'onkeydown', 'onpaste', 'onscroll', 'onbeforeinput']

function fill(node, props, children) {
  for (const [name, value] of Object.entries(props ?? {})) {
    if (HANDLERS.includes(name)) node[name] = value
    else if (value !== undefined && value !== null && value !== false) node.setAttribute(name, value === true ? '' : value)
  }
  // One by one: an answer can have more parts than a call takes arguments.
  for (const child of children.flat(Infinity)) if (child !== undefined && child !== null && child !== false) node.append(child)
  return node
}
const el = (tag, props, ...children) => fill(document.createElement(tag), props, children)

const ICONS = {
  logo: ['M4 4h16v7H4z', 'M4 13h16v7H4z', 'M8 7.500h.01', 'M8 16.500h.01', 'M12 7.500h4', 'M12 16.500h4'],
  plus: ['M12 5v14', 'M5 12h14'],
  refresh: ['M20 11a8 8 0 0 0-14.3-4L4 9', 'M4 4v5h5', 'M4 13a8 8 0 0 0 14.3 4L20 15', 'M20 20v-5h-5'],
  more: ['M5 12h.01', 'M12 12h.01', 'M19 12h.01'],
  close: ['M6 6l12 12', 'M18 6 6 18'],
  check: ['m5 12.5 4.5 4.5L19 7.5'],
  alert: ['M12 4 2.8 20h18.4z', 'M12 10v4', 'M12 17h.01'],
  edit: ['M4 20h4L19 9l-4-4L4 16z', 'm13 7 4 4'],
  trash: ['M4 7h16', 'M9 7V4h6v3', 'm6 7 1 13h10l1-13', 'M10 11v5', 'M14 11v5'],
  key: ['M14.5 14a5 5 0 1 0-4.6-3L3 18v3h4v-2h2v-2h2l1.500-3', 'M16 8h.01'],
  plug: ['M9 3v5', 'M15 3v5', 'M6 8h12v3a6 6 0 0 1-12 0z', 'M12 17v4'],
  info: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 11v5', 'M12 8h.01'],
  search: ['M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z', 'm20 20-4-4'],
  sort: ['M7 5v14', 'm4 16 3 3 3-3', 'M13 6h7', 'M13 11h5', 'M13 16h3'],
  box: ['m12 3 8 4.500v9L12 21l-8-4.500v-9z', 'm4 7.500 8 4.500 8-4.500', 'M12 12v9'],
  download: ['M12 4v11', 'm7 11 5 5 5-5', 'M5 20h14'],
  memory: ['M7 7h10v10H7z', 'M10 3v4', 'M14 3v4', 'M10 17v4', 'M14 17v4', 'M3 10h4', 'M3 14h4', 'M17 10h4', 'M17 14h4'],
  copy: ['M9 9h11v11H9z', 'M5 15H4V4h11v1'],
  power: ['M12 3v9', 'M6.500 7a8 8 0 1 0 11 0'],
  stop: ['M7 7h10v10H7z'],
  chat: ['M4 5h16v11H11l-5 4v-4H4z'],
  back: ['M19 12H5', 'm11 6-6 6 6 6'],
  send: ['M12 19V5', 'm6 11 6-6 6 6']
}

function icon(name) {
  const make = (tag, props) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag)
    for (const [key, value] of Object.entries(props)) node.setAttribute(key, value)
    return node
  }
  const svg = make('svg', { viewBox: '0 0 24 24', class: `icon icon-${name}`, 'aria-hidden': 'true' })
  svg.append(...ICONS[name].map(d => make('path', { d })))
  return svg
}

const button = (label, onclick, { icon: name, tone = '', busy, ...props } = {}) =>
  el('button', { type: 'button', class: `button ${tone}`, 'aria-disabled': busy ? 'true' : undefined, onclick: busy ? undefined : onclick, ...props }, name && icon(name), el('span', {}, label))

let copied // what was copied a moment ago
let copiedTimer

// Orca refuses `navigator.clipboard` in a panel. With `from`, which finds the element to copy, what cannot be copied stays
// selected, to be copied by hand. `text` is copied without an element of its own. `key` names it.
function copyButton(key, { from, text }) {
  const look = done => [done ? 'check' : 'copy', done ? TEXT.copied : TEXT.copy]
  const [symbol, label] = look(copied === key)
  return button(label, ({ currentTarget }) => {
    const mark = value => {
      copied = value
      for (const node of document.querySelectorAll('[data-copy]')) {
        const [symbol, label] = look(node.dataset.copy === copied)
        node.querySelector('.icon').replaceWith(icon(symbol))
        node.querySelector('span').textContent = label
      }
    }
    if (!(from ? copyFrom(from(currentTarget)) : copyText(text, currentTarget))) {
      return currentTarget.closest('.command') ? say(TEXT.copyByHand) : toast(from ? TEXT.copyByHand : TEXT.chat.notCopied, 'bad')
    }
    clearTimeout(copiedTimer)
    copiedTimer = setTimeout(mark, 2000)
    mark(key)
    say(TEXT.copied)
  }, { icon: symbol, tone: 'small', 'data-copy': key })
}

function copyFrom(node) {
  getSelection().selectAllChildren(node)
  return document.execCommand('copy')
}

function copyText(text, focused) {
  const field = el('textarea', { class: 'unseen', readonly: true, 'aria-hidden': 'true' })
  field.value = text
  document.body.append(field)
  field.select()
  const done = document.execCommand('copy')
  field.remove()
  focused.focus({ preventScroll: true })
  return done
}

const commandLine = command => el('div', { class: 'command', 'data-key': command },
  el('code', {}, command), copyButton(command, { from: node => node.closest('.command').querySelector('code') }))

const iconButton = (name, label, onclick, props) =>
  el('button', { type: 'button', class: 'icon-button', 'aria-label': label, title: label, onclick, ...props }, icon(name))

let menuOf // the button whose menu is open
let menuHolds // whether what the menu is about is still there

// Makes `old` look like `next` but keeps its elements, so that the focus, a selection and a click
// that has begun survive a redraw. Children with a `data-key` are found again by it, and an element
// with the same `data-made` is left as it is.
function morph(old, next) {
  if (old.nodeType === Node.TEXT_NODE) {
    if (old.data !== next.data) old.data = next.data
    return
  }
  if (old.dataset?.made && old.dataset.made === next.dataset.made) return
  const kept = name => old === menuOf && ['aria-expanded', 'popovertarget'].includes(name) // these belong to the open menu
  for (const { name } of [...old.attributes]) if (!next.hasAttribute(name) && !kept(name)) old.removeAttribute(name)
  for (const { name, value } of next.attributes) if (old.getAttribute(name) !== value && !kept(name)) old.setAttribute(name, value)
  for (const name of HANDLERS) if (old[name] !== next[name]) old[name] = next[name]

  const key = node => node.dataset?.key
  const wanted = new Set([...next.childNodes].map(key))
  for (const child of [...old.childNodes]) if (key(child) && !wanted.has(key(child))) child.remove()
  const known = new Map([...old.childNodes].filter(key).map(child => [key(child), child]))
  let at = old.firstChild
  for (const child of [...next.childNodes]) {
    let same = known.get(key(child))
    if (!key(child) && at && !key(at) && at.nodeName === child.nodeName && at.getAttribute?.('href') === child.getAttribute?.('href')) same = at // a link stays one to its address
    if (!same) old.insertBefore(child, at)
    else {
      if (same === at) at = at.nextSibling
      else if (old.moveBefore) old.moveBefore(same, at)
      else old.insertBefore(same, at)
      morph(same, child)
    }
  }
  while (at) {
    const rest = at.nextSibling
    at.remove()
    at = rest
  }
}

// What lies over the page

let ids = 0

// The focus stays inside, also at the ends, where the browser would hand it to Orca.
function keepFocus(event) {
  if (event.key !== 'Tab') return
  const all = [...event.currentTarget.querySelectorAll('button, input, select, textarea, [tabindex="0"]')].filter(node => node.checkVisibility())
  const [from, to] = event.shiftKey ? [all[0], all.at(-1)] : [all.at(-1), all[0]]
  if (document.activeElement !== from) return
  event.preventDefault()
  to.focus()
}

// It closes when what it is about is gone, see `holds`. `again` finds what opened it as it is now, when that was drawn anew.
function openDialog({ title, body, actions, kind = 'dialog', message, holds, again }) {
  const part = document.activeElement.closest('#app section')?.dataset.key
  const id = `dialog-${++ids}`
  const dialog = el('dialog', { class: kind, 'aria-labelledby': `${id}-title`, role: message && 'alertdialog', 'aria-describedby': message && `${id}-text`, onkeydown: keepFocus },
    el('header', { class: 'dialog-head' }, el('h2', { id: `${id}-title` }, title), iconButton('close', TEXT.close, () => dialog.close())),
    el('div', { class: 'dialog-body' }, message && el('p', { id: `${id}-text`, 'aria-live': 'polite' }, message), body),
    actions && el('footer', { class: 'dialog-foot' }, actions), el('p', { class: 'unseen', role: 'status' }))
  const settle = () => {
    if (!dialog.isConnected) return
    dialog.remove()
    const words = dialog.lastChild.textContent
    if (words && Date.now() - saidAt < 1000) say(words) // nobody may have heard them before it closed
    // The browser gives the focus back to what had it, if that is still there.
    if (document.activeElement === document.body) (again?.() ?? document.querySelector(`#app section[data-key="${part}"] button`) ?? document.querySelector('#app button')).focus()
  }
  // The browser tells that it closed in a later turn. Until then the focus would be on nothing, so it is settled in this one.
  const close = dialog.close.bind(dialog)
  dialog.close = () => {
    close()
    settle()
  }
  dialog.addEventListener('cancel', event => {
    event.preventDefault()
    dialog.close()
  })
  dialog.addEventListener('close', settle) // however else it closed
  dialog.holds = holds
  document.body.append(dialog)
  dialog.showModal()
  return dialog
}
const openSheet = options => openDialog({ ...options, kind: 'sheet' })

// After every redraw.
function updateOverlays() {
  for (const dialog of document.querySelectorAll('dialog')) if (dialog.holds?.() === false) dialog.close()
  if (!menuOf) return
  const menu = document.querySelector('.menu:popover-open')
  if (menuOf.isConnected && menuHolds()) menu.setAttribute('aria-label', menuOf.getAttribute('aria-label'))
  else menu.hidePopover()
}

// `items`: { label, icon, danger, run }
function openMenu(anchor, items, holds = () => true) {
  if (menuOf === anchor || !holds()) return // the browser closes an open one, see popoverTargetElement
  const menu = el('div', {
    class: 'menu', role: 'menu', popover: 'auto', 'aria-label': anchor.getAttribute('aria-label'),
    onkeydown(event) {
      const all = [...menu.children]
      const at = all.indexOf(document.activeElement)
      const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 }[event.key]
      if (to === undefined) {
        if (event.key === 'Tab') menu.hidePopover()
        return
      }
      event.preventDefault()
      all.at(to % all.length).focus()
    }
  }, items.map(({ label, icon: name, danger, run }) => el('button', {
    type: 'button', role: 'menuitem', tabindex: '-1', class: danger ? 'menu-item danger' : 'menu-item',
    onclick() {
      menu.hidePopover()
      run()
    }
  }, icon(name), label)))
  menu.addEventListener('beforetoggle', event => {
    if (event.newState !== 'closed') return
    menuOf = undefined
    anchor.popoverTargetElement = null
    anchor.setAttribute('aria-expanded', 'false')
    window.removeEventListener('scroll', close, true)
    window.removeEventListener('resize', close)
    setTimeout(() => menu.remove())
  })
  const close = () => menu.hidePopover()
  document.body.append(menu)
  menu.showPopover() // closes one that is still open
  menuOf = anchor
  menuHolds = holds
  anchor.setAttribute('aria-expanded', 'true')
  setTimeout(() => { if (menuOf === anchor) anchor.popoverTargetElement = menu }) // not in this click, which would close it again
  const { right, bottom, top } = anchor.getBoundingClientRect()
  const { width, height } = menu.getBoundingClientRect()
  menu.style.left = `${Math.max(8, right - width)}px`
  menu.style.top = `${bottom + 4 + height < innerHeight ? bottom + 4 : Math.max(8, top - 4 - height)}px`
  menu.firstChild.focus()
  window.addEventListener('scroll', close, true)
  window.addEventListener('resize', close)
}

function toast(text, tone = 'good') {
  const node = el('div', { class: `toast ${tone}` }, icon(tone === 'good' ? 'check' : 'alert'), el('span', {}, text))
  document.querySelector('#toasts').append(node)
  setTimeout(() => node.remove(), tone === 'good' ? 4000 : 10_000)
}

let saidAt = 0

// For screen readers, when something changes elsewhere on the page. Behind a dialog they hear nothing.
function say(text) {
  saidAt = Date.now()
  const said = [...document.querySelectorAll('p.unseen')].at(-1)
  said.textContent = said.textContent === text ? `${text}\u00a0` : text // the same text again would not be read out
}

const emptyState = ({ icon: name, tone = '', title, text, command, hint, output, actions }) => el('div', { class: `empty ${tone}` },
  el('span', { class: 'empty-icon' }, icon(name)), el('h3', {}, title),
  text && el('p', { class: 'reason' }, text), command && commandLine(command), hint && el('p', { class: 'hint' }, hint),
  output && [el('h4', {}, TEXT.here.output), el('pre', { tabindex: '0', role: 'region', 'aria-label': TEXT.here.output }, output)],
  actions && el('div', { class: 'empty-actions' }, actions))

// The worker

const TIME_LIMITS = { present: 120_000, state: 45_000 } // Orca's own 30 s would end them early
const ask = (name, input = {}) => orca.plugin.request(name, input, { timeoutMs: TIME_LIMITS[name] ?? 60_000 })

// Waits before the next try, but not when the page is shown again or runs again after a pause.
// Orca says how long when it refuses a message because there were too many.
const rest = (tries, error) => new Promise(resolve => {
  const stop = new AbortController()
  const done = () => { stop.abort(); clearTimeout(timer); resolve() }
  const timer = setTimeout(done, error?.retryAfterMs ?? [500, 1000, 2000][Math.min(tries, 2)])
  const back = () => document.hidden || error?.retryAfterMs || done()
  for (const name of ['visibilitychange', 'resume']) document.addEventListener(name, back, { signal: stop.signal })
})

const page = `${Date.now()} ${Math.random()}` // crypto.randomUUID is missing where Orca is served over plain http

const app = {
  state: null, // the last answer to `state`, and the number of the request it came for
  turn: 0,
  lists: {}, // per kind the last complete list: { at, items, head }
  offline: false,
  listeners: [],
  on(fn) { app.listeners.push(fn) },
  changed() { for (const fn of app.listeners) fn() },
  // The items of a list, or null while it was never read for what is selected now.
  items(kind) {
    const list = app.lists[kind]
    return list && list.at === place(kind) ? list.items : null
  },
  // What is known about the items on the page. The state can already be about newer ones.
  head: kind => app.items(kind) ? app.lists[kind].head : app.state.lists[kind]
}

// What a list belongs to: a worker and, for the lists of one server, that server.
const place = kind => {
  const { worker, lists: { [kind]: { serverId, dest } } } = app.state
  return `${worker} ${serverId} ${dest}`
}

const reading = {}

// Gives a list when it is complete, and never one of an earlier worker, server or destination.
async function readList(kind, onDone) {
  const { serverId, dest, version: wanted } = app.state.lists[kind]
  const at = place(kind)
  const mine = reading[kind] = { at }
  let version = wanted
  let items = []
  for (let from = 0, tries = 0; from !== null;) {
    let part
    try { part = await ask('list', { kind, serverId, dest, version, from }) } catch (error) { await rest(tries++, error) }
    if (reading[kind] !== mine) return
    if (!part) continue
    tries = 0
    if (!part.ok || part.serverId !== serverId || part.dest !== dest) break // the next state says what holds now
    if (part.version !== version) items = []
    version = part.version
    items.push(...part.items)
    from = part.next
    if (from === null) onDone({ at, items, head: part })
  }
  reading[kind] = undefined
}

// A list with what the state says now. When the state knows a newer one, this one is out of date if that one is, or if a window opened since.
function asKnown(kind, list) {
  const last = app.state.lists[kind]
  if (last.version === list.head.version) return { ...list, head: last }
  if (!last.stale && last.opening === list.head.opening) return list
  return { ...list, items: kind === 'servers' ? list.items.map(server => ({ ...server, stale: true })) : list.items, head: { ...list.head, stale: true } }
}

function update(kind) {
  if (kind === 'running' && chatting()) return // the chat view shows nothing of it
  const at = place(kind)
  const { version, count } = app.state.lists[kind]
  const has = app.lists[kind]
  if (reading[kind]?.at === at || (has?.at === at && has.head.version === version)) return
  // Hosts are offered to a page that the worker counts. An empty list needs no reading.
  if (kind === 'offers' && !(app.state.known && count)) return
  readList(kind, list => {
    // Offers that the state does not name were read for another state of things. The state that names them brings them.
    if (kind === 'offers' && list.head.version !== app.state.lists.offers.version) return
    app.lists[kind] = asKnown(kind, list)
    app.changed()
  }).then(() => {
    // Again only when the state went on meanwhile. Whatever else came is right until the next state.
    if (!reading[kind] && (place(kind) !== at || app.state.lists[kind].version !== version)) update(kind)
  })
}

let turns = 0

// Requests for the state can overtake each other. What an earlier worker said last must not come after its successor.
async function readState(input) {
  const turn = ++turns
  const answer = await ask('state', { ...input, page })
  if (!answer.ok) throw new Error(answer.error.message)
  const { state } = app
  if (state && (state.worker === answer.worker ? answer.revision < state.revision : turn < app.turn)) return
  app.state = answer
  app.turn = turn
  app.offline = false
  // The worker empties the offers for every page that begins to count, because what it had can be what a closed panel was offered.
  // So nothing from before that is shown, also not by a page that missed the empty list, and nothing that was read before
  // the worker knew this page. Whether they are read again is decided in `update`.
  const { offers } = answer.lists
  if (!answer.known || !offers.count || offers.opening !== state?.lists.offers.opening) app.lists.offers = reading.offers = undefined
  for (const kind of Object.keys(answer.lists)) {
    if (app.lists[kind]) app.lists[kind] = asKnown(kind, app.lists[kind])
    update(kind)
  }
  app.changed()
}

async function followState() {
  for (let tries = 0; ;) {
    try {
      await readState({ worker: app.state?.worker ?? null, since: app.state?.revision ?? 0 })
      tries = 0
    } catch (error) {
      if (tries === 2) {
        app.offline = true
        app.changed()
      }
      await rest(tries++, error)
    }
  }
}

// One of these is always pending. The worker answers it to ask whether the page is still there, and the next one says so.
async function stayPresent(page) {
  for (let tries = 0; ;) {
    const { again, error } = await ask('present', { page }).catch(error => ({ error }))
    if (again) tries = 0
    else await rest(tries++, error)
  }
}

let hostsTurn = 0

// Has the worker read Orca's hosts again. The offers come with the state, and when the read fails there are none, so nothing
// is shown here. What Orca did not take is sent again, until Refresh is used again.
async function readHosts() {
  const mine = ++hostsTurn
  for (let tries = 0; mine === hostsTurn; tries++) {
    try { return await ask('hosts.read') } catch (error) { await rest(tries, error) }
  }
}

// An action is never sent twice. Without an answer nobody knows whether it was carried out, so the state is read.
async function act(name, input) {
  try { return await ask(name, input) } catch {
    readState({ worker: null, since: 0 }).catch(() => {})
    return { ok: false, error: { field: null, kind: 'lost', message: TEXT.lost } }
  }
}
