// The chat with a model of the selected server. What was typed stays in the page, the conversation is the worker's.

const MOST_MESSAGE = 64 * 1024 // Orca refuses more
const talks = new Map() // by server: what the page has of its conversation, and what the person typed for it
let chatShown // unknown until the first state says what this window showed last
let following // the reading that goes on, and with its server and destination `where`

const newTalk = to => ({ to, whole: false, worker: null, chat: null, version: null, model: null, modelBy: null, modelAt: 0, modelTurn: 0, waiting: null, awaited: [], turns: [], draft: '', problem: null })

function talkOf(server) {
  if (!talks.has(server.id)) talks.set(server.id, newTalk(server.to))
  const talk = talks.get(server.id)
  renew(talk, server.to)
  return talk
}
// `to` is higher after each change of the address or the token. The list of servers and the conversation arrive on their own,
// so either can tell of it first. Nothing that was typed for one destination is left for another one.
function renew(talk, to) {
  if (to <= talk.to) return
  const { sending, problem } = talk
  Object.assign(talk, newTalk(to), { sending: undefined, lost: undefined, picked: undefined, first: undefined, ending: undefined, stopping: undefined })
  if (sending && sending.version === undefined) tell(talk, TEXT.changedElsewhere)
  else if (problem === TEXT.changedElsewhere) talk.problem = problem // the reply came first
}

const chatting = () => chatShown === true
// The server that the chat view is about. While the list with another one is on its way, the chat that is there stays.
const shownServer = () => chatting() ? selectedServer() ?? (document.querySelector('.chat') ? viewed : undefined) : undefined
const modelsKnown = () => Boolean(app.items('models') && app.head('models').readAt !== null)
const chatModels = () => (app.items('models') ?? []).filter(({ chat }) => chat !== false).sort(SORTS.name)
const missing = ({ view }, model) => view.mute.includes(model) ? TEXT.chat.mute(model) : TEXT.chat.gone(model)
const modelOf = talk => talk.picked?.model ?? talk.model
const answering = ({ turns }) => turns.at(-1)?.answer.state === 'writing' ? turns.at(-1).answer : null
const lastSeen = ({ turns }) => turns.at(-1)?.answer.id ?? null
const about = (server, { to, chat }) => ({ ...at(server), to, chat })

// What ends something is sent again when Orca took no more messages, and only then: a lost reply can mean that it was done.
// `wanted` says whether it is still what the person chose last.
async function insist(name, input, wanted = () => true) {
  for (let tries = 0; ; tries++) {
    const turn = ++turns
    try { return { ...await ask(name, input), turn } } catch (error) {
      if (!error.retryAfterMs) return
      await rest(tries, error)
      if (!wanted()) return
    }
  }
}

function showChat(shown) {
  chatShown = shown
  insist('chat.view', { shown }, () => chatShown === shown)
  if (!shown) for (const kind of ['running', 'operations']) update(kind)
  app.changed()
}

function openChat(model) {
  const server = selectedServer()
  if (model) pick(server, model)
  showChat(true)
  document.querySelector('#app textarea')?.focus()
}

function closeChat() {
  showChat(false)
  ;(document.querySelector('#app [data-key="chat"]') ?? document.querySelector('#app button')).focus()
}

// Reading

function followChat() {
  if (app.state) chatShown ??= app.state.chat
  const server = shownServer()
  const where = server && `${server.id} ${server.dest}`
  if (where === following?.where) return
  following = server && { where }
  if (server) readChat(server, following)
}

async function readChat(server, mine) {
  for (let tries = 0; following === mine;) {
    const talk = talkOf(server)
    const last = talk.turns.at(-1)
    const { lost } = talk
    const turn = ++turns
    let news
    try {
      news = await ask('chat.read', {
        ...at(server), worker: talk.worker, chat: talk.chat, version: lost && !lost.asked ? null : talk.version, turns: talk.turns.length,
        answer: last?.answer.id ?? null, length: last?.answer.text.length ?? 0, sent: lost?.id ?? null
      })
      if (!news.ok) throw new Error(news.error.message)
    } catch (error) {
      await rest(tries++, error)
      continue
    }
    if (following !== mine || talks.get(server.id) !== talk) return
    tries = 0
    take(talk, news, lost, turn)
    app.changed()
  }
}

// Of one start of the plugin the higher version is the newer one. Of two starts it is the one that was asked later.
function selected(talk, { worker, version, model }, turn) {
  if (worker === talk.modelBy ? version >= talk.modelAt : turn > talk.modelTurn) Object.assign(talk, { model, modelBy: worker, modelAt: version, modelTurn: turn })
}

function take(talk, news, lost, turn) {
  const was = answering(talk)
  const known = new Set(talk.turns.map(({ answer }) => answer.id))
  if (news.to < talk.to) return // the list of servers told of a newer one already
  renew(talk, news.to)
  const { whole } = talk
  talk.awaited = whole ? [] : [...talk.awaited, talk.sending?.id, talk.waiting?.id] // shown as on its way before the first reading was whole
  const again = talk.worker !== null && news.worker !== talk.worker
  const another = news.chat !== talk.chat
  if (again || another) {
    if (again && talk.turns.length) tell(talk, TEXT.chat.restarted)
    talk.turns = []
  }
  news.turns.forEach((turn, i) => {
    const old = talk.turns[news.from + i]
    const { offset, ...answer } = turn.answer
    talk.turns[news.from + i] = { ...old, ...turn, answer: { ...answer, text: (offset ? old.answer.text.slice(0, offset) : '') + answer.text } }
  })
  talk.turns.length = news.from + news.turns.length
  const { worker, chat, waiting } = news
  selected(talk, news, turn) // a choice of this window can be newer
  Object.assign(talk, { worker, chat, waiting, version: news.more ? null : news.version, whole: whole || !news.more })
  if (lost && talk.lost === lost) {
    lost.asked = true
    if (news.taken) taken(talk, news)
    else if (waiting?.id !== lost.id) {
      const { stopped } = talk.sending
      talk.sending = talk.lost = undefined
      if (lost.worker !== worker) tell(talk, TEXT.chat.unsure)
      else if (!stopped) tell(talk, TEXT.chat.notTaken)
    }
  }
  shown(talk)
  if (talk.problem === TEXT.chat.early) talk.problem = null
  if (talk.stopping && ![waiting, answering(talk), talk.sending].some(one => talk.stopping.includes(one?.id))) talk.stopping = undefined
  // The beginning and the end of an answer are said, and nothing of its text.
  const words = []
  const now = was && talk.turns.findLast(({ answer }) => answer.id === was.id)?.answer
  if (now) words.push(TEXT.chat.ends[now.state])
  else if (was && !again) words.push(another ? TEXT.chat.discarded : TEXT.chat.ended) // or it was asked for again since
  for (const { answer: { id, model, state } } of talk.turns) {
    if (!known.has(id) && (whole || talk.awaited.includes(id) || state === 'writing')) words.push(TEXT.chat.begins(model), TEXT.chat.ends[state]) // what ended before the first reading is not news
  }
  if (words.some(Boolean)) say(words.filter(Boolean).join(' '))
}

function tell(talk, text) {
  talk.problem = text
  say(text)
}

// Wishes

// The text that was sent leaves the field, unless the person changed it. What was typed behind it stays. It counts as being sent until the page has the
// conversation with it, so that nothing else is offered in between.
function taken(talk, { version }) {
  talk.draft = talk.draft.slice(talk.sending.text?.length)
  Object.assign(talk, { sending: { ...talk.sending, text: undefined, version }, lost: undefined })
  shown(talk)
}
function shown(talk) {
  const { chat, version } = talk.sending ?? {}
  if (version !== undefined && (talk.chat !== chat || (talk.version ?? 0) >= version)) talk.sending = undefined
}

// The text in the field is another one from `at` on.
function edited(talk, at) {
  const { text } = talk.sending ?? {}
  if (text !== undefined && (at < text.length || !talk.draft.startsWith(text))) talk.sending.text = undefined
}

async function pick(server, model, first) {
  const talk = talkOf(server)
  const mine = talk.picked = { model }
  if (!first) talk.problem = null
  app.changed()
  const answer = await insist('chat.model', { ...about(server, talk), model, ...first && { first } }, () => talk.picked === mine)
  if (talk.picked !== mine) return
  if (answer?.ok) selected(talk, answer, answer.turn) // what was read can be newer
  else if (answer) tell(talk, answer.error.message)
  talk.picked = undefined
  app.changed()
}

// The first model by name is selected when none was, once the page knows that.
function pickFirst() {
  const server = chatting() ? selectedServer() : undefined
  const talk = server && talkOf(server)
  const [first] = chatModels()
  if (!first || !talk?.chat || talk.first === talk.chat || modelOf(talk) !== null || server.state !== 'running') return
  talk.first = talk.chat // it is asked for once
  pick(server, first.name, true)
}

async function wish(name, server, text) {
  const talk = talkOf(server)
  const model = modelOf(talk)
  if (talk.sending || talk.waiting || answering(talk)) return
  if (!talk.chat) return tell(talk, TEXT.chat.early), app.changed()
  if (server.state !== 'running') return tell(talk, TEXT.chat.away(server.name)), app.changed()
  const { models, listed } = talk.view
  const found = models.find(({ name }) => name === model)
  if (!model || (!found && listed)) return tell(talk, model ? missing(talk, model) : TEXT.chat.choose), app.changed()
  const id = `${Date.now()} ${Math.random()}`
  const input = { ...about(server, talk), mark: lastSeen(talk), id, model, remote: Boolean(found?.remote), ...text !== undefined && { text } }
  if (new TextEncoder().encode(JSON.stringify(input)).length > MOST_MESSAGE) return tell(talk, TEXT.chat.tooLong), app.changed()
  talk.problem = null
  talk.sending = { id, text, chat: talk.chat, worker: talk.worker }
  app.changed()
  const answer = await ask(name, input).catch(error => ({ lost: !error.retryAfterMs }))
  if (talk.sending?.id !== id) return // it is known already, or the server is another one now
  if (answer.ok) taken(talk, answer)
  else if (answer.lost) {
    talk.lost = { id, worker: talk.sending.worker }
    following = undefined // the reading that waits did not ask for it
  } else {
    const { stopped } = talk.sending
    talk.sending = undefined
    // Without a wish of this window it was ended by another one, or because the page could not be reached.
    if (answer.error?.kind !== 'cancelled') tell(talk, answer.error?.message ?? TEXT.chat.busy)
    else if (!stopped) tell(talk, TEXT.chat.notTaken)
  }
  app.changed()
}

function send(server) {
  const { draft } = talkOf(server)
  if (draft.trim()) wish('chat.send', server, draft)
}

async function stopAnswer(server) {
  const talk = talkOf(server)
  // The message of this window can be on its way after one of another window that it hears of late, or before one.
  const ids = [answering(talk), talk.waiting, talk.sending].filter(Boolean).map(({ id }) => id)
  if (ids.every(id => talk.stopping?.includes(id))) return // also when there is none
  talk.stopping = ids
  if (talk.sending) talk.sending.stopped = true
  app.changed()
  const answer = await insist('chat.stop', { ...at(server), ids })
  if (talk.stopping === ids && !(answer?.ok && answering(talk))) talk.stopping = undefined
  app.changed()
}

function askNewChat(server) {
  const talk = talkOf(server)
  const { chat } = talk
  const dialog = openDialog({
    title: TEXT.chat.newTitle, message: TEXT.chat.newBody(server.name),
    actions: [
      button(TEXT.cancel, () => dialog.close()),
      button(TEXT.chat.new, () => {
        dialog.close()
        discard(server, talk)
        document.querySelector('.chat textarea')?.focus()
      }, { icon: 'trash', tone: 'danger' })
    ],
    holds: () => talk.chat === chat && talks.get(server.id) === talk && selectedServer()?.id === server.id
  })
  dialog.querySelector('footer button').focus()
}

async function discard(server, talk) {
  const { chat } = talk
  // While more of the conversation is on its way, the message of another window can follow one that the person did not see.
  const seen = { mark: lastSeen(talk), waiting: [talk.waiting?.after === lastSeen(talk) && talk.waiting, talk.sending].filter(Boolean).map(({ id }) => id) }
  talk.ending = chat
  if (talk.sending) talk.sending.stopped = true
  talk.problem = null
  app.changed()
  const answer = await insist('chat.new', { ...about(server, talk), ...seen })
  if (talk.ending !== chat) return
  talk.ending = undefined
  if (answer && !answer.ok) tell(talk, answer.error.message)
  app.changed()
}

// The view

const drawn = id => document.getElementById(id)?.dataset.made
// An element that is on the page already is not made again, see `morph`. The length is a part of it, because an ended answer can arrive in parts.
const kept = (tag, props, id, made, inside) => el(tag, { ...props, id, 'data-key': id, 'data-made': made }, drawn(id) !== made && inside())

function turnView(turn, server, talk, last) {
  const { id, text, answer } = turn
  const inside = () => [
    el('div', { class: 'said' }, el('h3', { class: 'unseen' }, TEXT.chat.you), el('p', {}, text)),
    el('div', { class: 'answer' }, el('h3', { class: 'meta-name' }, answer.model), answerView(answer), answerFoot(answer, server, talk, last))
  ]
  if (last) return el('div', { class: 'turn', id: `turn ${id}`, 'data-key': `turn ${id}` }, inside())
  return kept('div', { class: 'turn' }, `turn ${id}`, `past ${answer.id}`, inside)
}

function answerView(answer) {
  const { id, state, text } = answer
  if (!text.trim()) return
  if (state === 'writing') return el('div', { class: 'text', id: `text ${id}`, 'data-key': `text ${id}` }, markdown(text))
  return kept('div', { class: 'text' }, `text ${id}`, `${state} ${id} ${text.length}`, () => markdown(text))
}

function answerFoot(answer, server, talk, last) {
  const { state, text, thinking, reason, stats } = answer
  const empty = !text.trim()
  const lines = []
  if (state === 'writing' && empty) lines.push(el('p', { class: 'hint wait' }, thinking ? TEXT.chat.thinking : TEXT.chat.loading))
  if (state === 'complete' && empty) lines.push(el('p', { class: 'hint' }, TEXT.chat.nothing))
  if (state === 'stopped') lines.push(el('p', { class: 'hint' }, TEXT.chat.ends.stopped))
  if (state === 'failed') lines.push(el('p', { class: 'hint error' }, reason))
  const { tokens, perSecond, seconds } = stats ?? {}
  const facts = [tokens !== undefined && TEXT.chat.tokens(tokens), perSecond !== undefined && TEXT.chat.perSecond(perSecond), seconds !== undefined && TEXT.chat.seconds(seconds)].filter(Boolean)
  if (state === 'complete' && facts.length) lines.push(meta(facts))
  const free = !talk.sending && !talk.waiting
  if (state !== 'writing') lines.push(el('div', { class: 'answer-actions', 'data-key': 'actions' },
    !empty && !(last && talk.version === null) && copyButton( // not while more of it is on its way
      `answer ${answer.id}`, { text }),
    last && button(TEXT.chat.again, () => wish('chat.regenerate', server), { icon: 'refresh', tone: 'small', busy: !free, 'data-key': `again ${answer.id} ${talk.does}`, onkeydown: once })))
  return lines
}

const unencrypted = ({ kind, address }) => {
  if (kind !== 'address' || !address.startsWith('http:')) return false
  const { hostname } = new URL(address)
  return !(hostname === 'localhost' || hostname === '[::1]' || /^127(\.\d+){3}$/.test(hostname))
}

function modelMenu(server, talk) {
  const model = modelOf(talk)
  const { models } = talk.view
  const known = models.some(({ name }) => name === model)
  return el('label', { class: 'select chat-model' }, icon('box'),
    el('select', { name: 'model', 'aria-label': TEXT.chat.model, onchange: ({ target }) => target.value && pick(server, target.value) },
      !known && el('option', { value: '' }, model ?? TEXT.chat.choose),
      models.map(({ name }) => el('option', { value: name }, name))))
}

function chatView(server) {
  const talk = talkOf(server)
  const { turns, problem } = talk
  const model = modelOf(talk)
  const running = server.state === 'running'
  // The lists are those of the selected server. What the person sees is what is sent.
  if (server === selectedServer()) talk.view = { models: chatModels(), listed: modelsKnown(), mute: (app.items('models') ?? []).filter(({ chat }) => chat === false).map(({ name }) => name) }
  const { models, listed: read } = talk.view
  const found = models.find(({ name }) => name === model)
  const busy = answering(talk) ?? talk.waiting ?? talk.sending
  const listed = running && read
  // Another button for each thing that it can do, so that a press that began on one does not end on another.
  talk.does = busy ? `stop ${busy.id}` : `send ${server.id} ${talk.chat} ${found?.remote} ${model}`
  const ending = talk.ending === talk.chat && talk.ending
  const lines = [
    unencrypted(server) && TEXT.chat.unencrypted, found?.remote && TEXT.chat.remote,
    listed && !models.length ? TEXT.chat.noModel : listed && model && !found && missing(talk, model)
  ].filter(Boolean)
  const note = (tone, text) => el('p', { class: `hint ${tone}` }, text)
  const notes = [
    ending && note('', TEXT.chat.discarding), (talk.waiting || talk.sending) && note('wait', TEXT.chat.sending),
    ...lines.map(text => note('warn', text)), problem && !lines.includes(problem) && note('error', problem)
  ].filter(Boolean)
  return el('section', { class: 'chat', 'data-key': 'chat', 'aria-label': TEXT.chat.title(server.name), onkeydown: event => escape(event, server) },
    el('header', { class: 'chat-head' },
      iconButton('back', TEXT.chat.back, closeChat, { 'data-key': 'back' }), el('h1', {}, server.name), modelMenu(server, talk),
      button(TEXT.chat.new, () => askNewChat(server), { icon: 'edit', tone: 'small', 'data-key': 'new', busy: !turns.length || Boolean(ending) })),
    app.offline && notice(TEXT.offline),
    el('div', { class: 'talk', role: 'region', 'aria-label': TEXT.chat.conversation, tabindex: '0', 'data-key': 'talk', onscroll: ({ target }) => follow(target) },
      turns.length ? turns.map((turn, i) => turnView(turn, server, talk, i === turns.length - 1)) : talk.chat && running && el('p', { class: 'hint pad' }, TEXT.chat.empty),
      !running && (server.state === 'not-checked' && !connecting(server) ? skeleton(3, TEXT.checking(server.name)) : serverProblem(server))),
    el('form', { class: 'chat-form', 'data-key': 'form', onsubmit: event => { event.preventDefault(); busy ? stopAnswer(server) : send(server) } },
      notes.length > 0 && el('div', { class: 'chat-notes', 'data-key': 'notes' }, notes),
      el('div', { class: 'chat-field' },
        el('textarea', {
          name: 'message', rows: '1', 'data-key': `message ${server.id} ${talk.to}`, // with its own Undo
          'aria-label': TEXT.chat.message, placeholder: TEXT.chat.message,
          onbeforeinput: ({ target }) => { cursor = target.selectionStart },
          oninput: ({ target, isTrusted, inputType, data }) => {
            talk.draft = target.value
            const { selectionStart: end } = target
            const other = !isTrusted || (inputType === 'insertText' && target.value.slice(cursor, end) !== data) // a program can put in anything
            edited(talk, other ? 0 : Math.min(cursor, end)) // text goes in where the cursor was, and is deleted down to where it is
          },
          onkeydown: event => enter(event, server)
        }),
        button(busy ? talk.stopping?.includes(busy.id) ? TEXT.chat.stopping : TEXT.chat.stop : TEXT.chat.send, undefined, { type: 'submit', icon: busy ? 'stop' : 'send', tone: busy ? '' : 'primary', 'data-key': talk.does, onkeydown: once }))))
}

const held = event => event.repeat && [' ', 'Enter'].includes(event.key)
const once = event => { if (held(event)) event.preventDefault() }
function enter(event, server) {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
  event.preventDefault()
  if (!held(event)) send(server)
}

// The open list of a `select` takes Escape for itself, and so do a menu and a dialog, which are not in the view.
const listOpen = node => node.localName === 'select' && (!CSS.supports('selector(:open)') || node.matches(':open'))
function escape(event, server) {
  if (event.key !== 'Escape' || event.repeat || event.isComposing || listOpen(event.target)) return
  stopAnswer(server)
}

// What `morph` leaves alone: the live value of the field and of the menu, and the place in the conversation.
let atEnd
let stood = {} // where the view was when the page last looked, where the end was, and how wide the view was
let viewed // the server that the view on the page is about
let cursor = 0 // where it was in the field before a change, which a program can make without saying so
const NEAR = 24
const reachesEnd = view => view.scrollHeight - view.scrollTop - view.clientHeight < NEAR
// A longer field and a narrower panel take the end out of view, and nothing scrolls then.
const resized = new ResizeObserver(([{ target }]) => toEnd(target))
const remember = view => { stood = { place: view.scrollTop, end: view.scrollHeight - view.clientHeight, width: view.clientWidth } }
function toEnd(view) {
  atEnd ||= reachesEnd(view) // a higher panel can bring it into view
  if (atEnd) view.scrollTop = view.scrollHeight
  remember(view)
}
// The browser tells of a scroll only at the next frame, and the end can have moved before that. So who was at the end and is no
// further up is still there, and who was not is there when the view has come to where the end was. With another width the browser
// moves the view itself, to keep the lines that are read. That is no scroll of the person.
function follow(view) {
  if (view.clientWidth === stood.width) atEnd = reachesEnd(view) || (atEnd ? view.scrollTop >= stood.place : Math.abs(stood.end - view.scrollTop) < NEAR)
  remember(view)
}
function beforeChat(server) {
  const view = document.querySelector('.talk')
  if (view && viewed.id === server.id) follow(view)
  else atEnd = true
  viewed = server
}
function afterChat(server) {
  const talk = talkOf(server)
  const field = document.querySelector('.chat textarea')
  if (field.value !== talk.draft) field.value = talk.draft
  const menu = document.querySelector('.chat select')
  const model = modelOf(talk)
  menu.value = [...menu.options].some(({ value }) => value === model) ? model : ''
  const view = document.querySelector('.talk')
  toEnd(view)
  resized.disconnect() // the view can be another element
  resized.observe(view)
}

app.on(pickFirst)

// Ways in

const offersChat = server => Boolean(server.chatted || server.answering || (server.state === 'running' && chatModels().length))
const chatButton = server => offersChat(server) && button(TEXT.chat.open, () => openChat(), { icon: 'chat', tone: 'small', 'data-key': 'chat' })

modelActions.from.splice(-1, 0, ({ name, chat }) => chat !== false && selectedServer()?.state === 'running' ? [{ label: TEXT.chat.open, icon: 'chat', run: () => openChat(name) }] : [])
