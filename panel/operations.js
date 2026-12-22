// What runs on the servers and what has ended there, for all servers, and the form that starts a pull.
const MARKS = { running: ['download', ''], interrupted: ['alert', 'warn'], done: ['check', 'good'], failed: ['alert', 'bad'], cancelled: ['close', ''] }
const FEW = 4
let showAll = false
let started // the operation that was just asked for, until it is in the list
const lastStates = new Map()

const operationName = ({ kind, model, serverName }) => TEXT.operation[kind](model, serverName)
const operationState = ({ kind, state }) => state === 'running' ? TEXT.runs[kind] : TEXT.ends[state]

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
    started = answer.id
    app.changed()
  }
  return answer
}

// After every redraw: says what started and ended, and brings what was asked for into view.
function followOperations() {
  const all = app.items('operations') ?? []
  const asked = all.find(({ id }) => id === started)
  const news = all.filter(op => op.state === 'running' ? op === asked : op === asked || lastStates.get(op.id) === 'running')
  if (news.length) say(news.map(op => op.state === 'running' ? TEXT.started(operationName(op)) : TEXT.ended(operationName(op), operationState(op))).join(' '))
  for (const { id, state } of all) lastStates.set(id, state)
  if (!asked) return
  started = undefined
  document.querySelector(`[data-key="${asked.id}"]`)?.scrollIntoView({ block: 'nearest' })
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
