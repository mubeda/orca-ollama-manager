// What runs on the servers and what has ended there, for all servers, and the form that starts a pull.
const MARKS = { running: ['download', ''], interrupted: ['alert', 'warn'], done: ['check', 'good'], failed: ['alert', 'bad'], cancelled: ['close', ''] }
const FEW = 4
let showAll = false
let started = [] // what was asked for and is not in the list yet. Resume keeps the id, so the time tells the runs apart.
const lastStates = new Map()

const operationName = ({ kind, model, serverName }) => TEXT.operation[kind](model, serverName)
const operationState = ({ kind, state, result }) => state === 'running' ? TEXT.runs[kind] : TEXT.results[result] ?? TEXT.ends[state]

function operationRow(op) {
  const { id, model, serverName, state, reason, resumable, endedAt } = op
  const { status, completed, total, percent } = app.items('running')?.find(one => one.id === id) ?? {}
  const running = state === 'running'
  const [mark, tone] = MARKS[state]
  const name = operationName(op)
  const does = (request, label, how) => ({ 'data-key': label, 'aria-label': `${label} ${name}`, onclick: () => run(`operation.${request}`, { id }, how) })
  return el('li', { class: 'operation', 'data-key': id },
    el('span', { class: `mark ${tone}` }, icon(mark)),
    el('div', { class: 'operation-main' },
      el('div', { class: 'operation-head' },
        el('span', { class: 'model-name' }, model),
        running && button(TEXT.cancel, undefined, { tone: 'small', ...does('cancel', TEXT.cancel) }),
        resumable && button(TEXT.resume, undefined, { tone: 'small', ...does('resume', TEXT.resume, begin) }),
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

// After every redraw: says what started and ended, and brings what was asked for into view.
function followOperations() {
  const all = app.items('operations') ?? []
  const asked = all.filter(op => started.some(({ id, startedAt }) => id === op.id && startedAt === op.startedAt))
  started = started.filter(({ id }) => !asked.some(op => op.id === id))
  const news = all.filter(op => asked.includes(op) || (op.state !== 'running' && lastStates.get(op.id) === 'running'))
  if (news.length) say(news.map(op => op.state === 'running' ? TEXT.started(operationName(op)) : TEXT.ended(operationName(op), operationState(op))).join(' '))
  for (const { id, state } of all) lastStates.set(id, state)
  if (asked.length) document.querySelector(`[data-key="${asked[0].id}"]`)?.scrollIntoView({ block: 'nearest' })
}

function openPull() {
  const server = selectedServer()
  const texts = TEXT.pullForm
  const id = `pull-${++ids}`
  let busy = false
  let error

  const draw = () => el('form', { class: 'form', novalidate: true, onsubmit: send },
    el('div', { class: 'field' },
      el('label', { for: id }, texts.model),
      el('input', {
        id, name: 'model', type: 'text', maxlength: 1000, required: true, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', readonly: busy,
        'aria-describedby': `${id}-hint`, 'aria-invalid': error ? 'true' : undefined, oninput() { error = undefined; morph(form, draw()) }
      }),
      el('p', { id: `${id}-hint`, class: error ? 'hint error' : 'hint', 'aria-live': 'polite' }, error ?? texts.hint)),
    el('footer', { class: 'form-foot' }, button(busy ? texts.starting : texts.start, undefined, { icon: 'download', tone: 'primary', busy, type: 'submit' })))

  async function send(event) {
    event.preventDefault()
    if (busy) return
    busy = true
    morph(form, draw())
    const answer = await begin('model.pull', { ...at(server), model: form.elements.model.value })
    busy = false
    if (answer.ok) return dialog.close()
    if (!dialog.open) return toast(answer.error.message, 'bad')
    error = answer.error.message
    morph(form, draw())
    form.elements.model.focus()
  }

  const form = draw()
  const dialog = openDialog({ title: texts.title(server.name), body: form, holds: () => !app.items('servers') || Boolean(latest(server)) })
  form.elements.model.focus()
}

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
    const { ok, changed, error } = await act('model.delete', { serverId, dest, model: name, digest })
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
  const dialog = openDialog({ title: texts.title(name), message, body: note, actions: [cancel, confirm] })
  cancel.focus()
}

const runningOn = name => app.items('operations')?.find(({ state, model, serverId }) => state === 'running' && model === name && serverId === app.state.selected)

function askDelete(model) {
  const running = runningOn(model.name)
  if (running) toast(TEXT.deleteForm.waits(operationName(running)), 'bad')
  else openDelete(model)
}

modelActions.add(model => [
  { label: TEXT.update, icon: 'refresh', run: () => run('model.update', { ...at(selectedServer()), model: model.name }, begin) },
  { label: TEXT.delete, icon: 'trash', danger: true, run: () => askDelete(model) }
])
