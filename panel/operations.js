// What runs on the servers and what has ended there, for all servers, and the form that starts a pull.
const MARKS = { running: ['download', ''], interrupted: ['alert', 'warn'], done: ['check', 'good'], failed: ['alert', 'bad'], cancelled: ['close', ''] }
const FEW = 4
let showAll = false
let started = [] // what was asked for and is not in the list yet. Resume keeps the id, so the time tells the runs apart.
const lastStates = new Map()
const told = new Set() // the runs whose end was said

// What answers there is no Ollama that can be used, so nothing is offered for its models.
const unusable = id => ['not-ollama', 'too-old'].includes(app.items('servers')?.find(server => server.id === id)?.state)

const operationName = ({ kind, model, serverName }) => TEXT.operation[kind](model, serverName)
const operationState = ({ kind, state, result }) => state === 'running' ? TEXT.runs[kind] : TEXT.results[result] ?? TEXT.ends[state]

function operationRow(op) {
  const { id, kind, model, serverId, serverName, state, reason, resumable, endedAt } = op
  const { status, completed, total, percent } = app.items('running')?.find(one => one.id === id) ?? {}
  const running = state === 'running'
  const [mark, tone] = running && kind === 'load' ? ['memory', ''] : MARKS[state]
  const name = operationName(op)
  const does = (request, label, how) => ({ 'data-key': label, 'aria-label': `${label} ${name}`, onclick: () => run(`operation.${request}`, { id }, how) })
  return el('li', { class: 'operation', 'data-key': id },
    el('span', { class: `mark ${tone}` }, icon(mark)),
    el('div', { class: 'operation-main' },
      el('div', { class: 'operation-head' },
        el('span', { class: 'model-name' }, model),
        running && button(TEXT.cancel, undefined, { tone: 'small', ...does('cancel', TEXT.cancel) }),
        resumable && !unusable(serverId) && button(TEXT.resume, undefined, { tone: 'small', ...does('resume', TEXT.resume, begin) }),
        !running && iconButton('close', TEXT.dismiss, undefined, { ...does('dismiss', TEXT.dismiss), title: TEXT.dismiss })),
      meta([
        el('span', { class: tone }, operationState(op)), serverName, !running && time(endedAt),
        running && percent != null && `${percent}%`, running && total && TEXT.bytesOf(bytes(completed), bytes(total))
      ]),
      running && el('progress', { max: 100, value: percent, 'aria-label': name }),
      el('p', { class: 'hint' }, running ? status : reason)))
}

function operationSection() {
  const all = app.items('operations')
  if (!all?.length) return
  const inState = (...states) => all.filter(({ state }) => states.includes(state))
  const running = inState('running')
  const ended = inState('done', 'failed', 'cancelled')
  const sorted = [...running, ...inState('interrupted'), ...ended]
  const few = Math.max(FEW, running.length)
  return el('section', { class: 'section', 'data-key': 'operations' },
    sectionHead(TEXT.operations, all.length, ended.length > 0 && button(TEXT.clearEnded, () => run('operation.clearEnded'), { tone: 'small' })),
    el('ul', { class: 'rows' }, (showAll ? sorted : sorted.slice(0, few)).map(operationRow)),
    all.length > few && button(showAll ? TEXT.showFewer : TEXT.showMore(all.length - few), () => { showAll = !showAll; app.changed() }, { tone: 'small', 'data-key': 'more', 'aria-expanded': String(showAll) }))
}

// Starts an operation. The answer names the one that runs, which can be an earlier one of the same model.
async function begin(name, input) {
  const answer = await act(name, input)
  if (answer.ok) {
    started.push(answer)
    app.changed()
  }
  return answer
}

// After every redraw: gives what started and ended, and brings what was asked for into view.
function operationNews() {
  const all = app.items('operations') ?? []
  const asked = all.filter(op => started.some(({ id, startedAt }) => id === op.id && startedAt === op.startedAt))
  started = started.filter(({ id, startedAt }) => !all.some(op => op.id === id && op.startedAt >= startedAt))
  const run = ({ id, startedAt }) => `${id} ${startedAt}`
  const news = all.filter(op => op.state === 'running' ? asked.includes(op) : !told.has(run(op)) && (asked.includes(op) || lastStates.get(op.id) === 'running'))
  for (const op of news) if (op.state !== 'running') told.add(run(op))
  const words = news.map(op => op.state === 'running' ? TEXT.started(operationName(op)) : TEXT.ended(operationName(op), operationState(op))).join(' ')
  for (const { id, state } of all) lastStates.set(id, state)
  if (asked.length) document.querySelector(`[data-key="${asked[0].id}"]`)?.scrollIntoView({ block: 'nearest' })
  return words
}

// A form that starts an operation on the selected server. `ask` draws what it asks for, `input` reads it.
function openStart(request, texts, { title, symbol, ask, input }) {
  const server = selectedServer()
  const id = `start-${++ids}`
  let busy = false
  let error

  const draw = () => el('form', { class: 'form', novalidate: true, onsubmit: send, oninput() { error = undefined; morph(form, draw()) } },
    ask(el('p', { id, class: error ? 'hint error' : 'hint', 'aria-live': 'polite' }, error ?? texts.hint),
      { 'aria-describedby': id, 'aria-invalid': error ? 'true' : undefined, readonly: busy }, busy),
    el('footer', { class: 'form-foot' }, button(busy ? texts.starting : texts.start, undefined, { icon: symbol, tone: 'primary', busy, type: 'submit' })))

  async function send(event) {
    event.preventDefault()
    if (busy) return
    busy = true
    error &&= '\u00a0' // the same words again would not be read out
    morph(form, draw())
    const answer = await begin(request, { ...at(server), server: server.name, ...input(form.elements) })
    busy = false
    if (answer.ok) return dialog.close()
    if (!dialog.open) return toast(answer.error.message, 'bad')
    error = answer.error.message
    morph(form, draw())
    focus()
  }

  const form = draw()
  const focus = () => form.querySelector('input:checked, input:not([type="radio"])').focus()
  const dialog = openDialog({ title, body: form, holds: () => !app.items('servers') || (latest(server)?.name === server.name && !unusable(server.id)) }) // another server can have the name by now
  focus()
}

const openPull = (texts = TEXT.pullForm) => openStart('model.pull', texts, {
  title: texts.title(selectedServer().name), symbol: 'download', input: ({ model }) => ({ model: model.value }),
  ask: (hint, props) => el('div', { class: 'field' }, el('label', { for: 'pull-model' }, texts.model),
    el('input', { id: 'pull-model', name: 'model', type: 'text', maxlength: 1000, required: true, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', ...props }), hint)
})

const openLoad = (model, texts = TEXT.loadForm) => openStart('model.load', texts, {
  title: texts.title(model.name, selectedServer().name), symbol: 'memory', input: ({ time }) => ({ model: model.name, keepAlive: texts.times[time.value][0] }),
  ask: (hint, _, busy) => el('fieldset', { class: 'field', 'aria-describedby': hint.id, 'aria-disabled': busy ? 'true' : undefined, onclick: event => { if (busy) event.preventDefault() } }, el('legend', {}, texts.legend),
    texts.times.map(([, label], i) => el('label', { class: 'choice' }, el('input', { type: 'radio', name: 'time', value: i, checked: i === 0 }), label)), hint)
})

// Asks before a model is deleted, and asks again when the model or its server is no longer what it asked about.
function openDelete({ name, size, digest, remote }) {
  const texts = TEXT.deleteForm
  let { id: serverId, dest, name: server } = selectedServer()
  let busy = false
  const words = () => texts.body(name, size && !remote && bytes(size), server)
  const message = document.createTextNode(words())
  const note = el('p', { class: 'hint warn', role: 'status' })

  async function send() {
    if (busy) return
    busy = true
    confirm.setAttribute('aria-disabled', 'true')
    note.textContent = '' // the same words again would not be read out
    const { ok, changed, error } = await act('model.delete', { serverId, dest, server, model: name, digest: digest ?? null })
    busy = false
    if (ok && !changed) {
      dialog.close()
      return toast(texts.deleted(name, server))
    }
    const why = !ok ? error.message : changed.moved ? texts.moved : texts.changed
    if (!dialog.open) return toast(why, 'bad')
    if (ok) {
      ({ dest, server, size, digest, remote } = changed)
      message.data = words()
    }
    note.textContent = why
    const old = confirm
    old.replaceWith(confirm = ask()) // a click that began before this question does not answer it
    cancel.focus()
  }

  const ask = () => button(TEXT.delete, send, { icon: 'trash', tone: 'danger' })
  const cancel = button(TEXT.cancel, () => dialog.close())
  let confirm = ask()
  const dialog = openDialog({ title: texts.title(name), message, body: note, actions: [cancel, confirm], holds: () => !unusable(serverId) })
  cancel.focus()
}

const cancelLoading = op => button(TEXT.cancel, () => run('operation.cancel', { id: op.id }), { tone: 'small', 'data-key': 'cancel', 'aria-label': `${TEXT.cancel} ${operationName(op)}` })

async function unload(name) {
  const { ok, error } = await act('model.unload', { ...at(selectedServer()), model: name })
  toast(ok ? TEXT.unloading(name) : error.message, ok ? 'good' : 'bad')
}

modelActions.add(model => model.remote || loadingOn(model) ? [] : [
  { label: TEXT.load, icon: 'memory', run: () => openLoad(model) },
  ...app.items('memory')?.some(({ is }) => is === model.is) ? [{ label: TEXT.unload, icon: 'close', run: () => unload(model.name) }] : []
])
// `is` is the same for all names of a model.
const runningOn = model => app.items('operations')?.find(({ state, is, serverId }) => state === 'running' && is === model.is && serverId === app.state.selected)

function loadingOn(model) {
  const running = runningOn(model)
  return running?.kind === 'load' ? running : undefined
}

function askDelete(model) {
  const running = runningOn(model)
  const { answering } = selectedServer()
  if (running) toast(TEXT.deleteForm.waits(operationName(running)), 'bad')
  else if (answering?.is === model.is) toast(TEXT.deleteForm.waits(TEXT.chat.answer(answering.model)), 'bad')
  else openDelete(model)
}

modelActions.add(model => [
  { label: TEXT.update, icon: 'refresh', run: () => run('model.update', { ...at(selectedServer()), model: model.name }, begin) },
  { label: TEXT.delete, icon: 'trash', danger: true, run: () => askDelete(model) }
])
