// The installed models of the selected server, those in its memory, and the details of one.
let filter = ''
let sort = 'name'
const SORTS = {
  name: (a, b) => a.name.localeCompare(b.name),
  size: (a, b) => (b.size ?? 0) - (a.size ?? 0),
  modified: (a, b) => (Date.parse(b.modified) || 0) - (Date.parse(a.modified) || 0)
}

// What the menu of a model offers. Each function gives the items for one model.
const modelActions = Object.assign(model => modelActions.from.flatMap(fn => fn(model)), {
  from: [model => [{ label: TEXT.details, icon: 'info', run: () => openDetails(model) }]],
  add(fn) { modelActions.from.push(fn) }
})

// As Ollama writes them: 1 GB is 1,000,000,000 bytes.
function bytes(value) {
  const at = Math.min(4, Math.floor(Math.log10(Math.max(1, value)) / 3))
  return `${(value / 1000 ** at).toLocaleString(undefined, { maximumSignificantDigits: 3 })} ${['B', 'kB', 'MB', 'GB', 'TB'][at]}`
}

const meta = facts => el('span', { class: 'meta' }, facts.filter(Boolean).map(fact => el('span', {}, fact)))

function modelRow(model) {
  const { name, size, parameters, quantization, family, modified, remote } = model
  const date = Date.parse(modified) // the year 1 when the server does not know
  const loading = loadingOn(model)
  const labels = () => {
    const now = app.items('models')?.find(({ is }) => is === model.is)
    return now && modelActions(now).map(({ label }) => label).join()
  }
  const open = ({ currentTarget }) => {
    const offered = labels()
    openMenu(currentTarget, modelActions(model), () => labels() === offered)
  }
  return el('li', { class: 'model', 'data-key': name },
    el('button', { type: 'button', class: 'model-main', onclick: () => openDetails(model) },
      el('span', { class: 'model-name' }, name, remote && el('span', { class: 'badge' }, TEXT.remote)),
      meta([loading && TEXT.loading, size && !remote && bytes(size), parameters, quantization, family, date >= 0 && new Date(date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })])),
    loading && cancelLoading(loading),
    iconButton('more', TEXT.actionsOf(name), open, { 'aria-haspopup': 'menu', 'aria-expanded': 'false' }))
}

function untilUnload(expires) {
  if (expires === null) return TEXT.untilUnloaded
  if (!expires) return
  const minutes = (Date.parse(expires) - Date.now()) / 60_000
  return minutes < 1 ? TEXT.unloadsSoon : TEXT.unloadsIn(Math.ceil(minutes))
}

function memoryRow(model) {
  const { name, size, vram, context, expires } = model
  const loading = loadingOn(model)
  return el('li', { class: 'model', 'data-key': name },
    el('div', { class: 'model-main' },
      el('span', { class: 'model-name' }, name),
      meta([loading && TEXT.loading, size && bytes(size), vram !== undefined && TEXT.onGpu(bytes(vram), size > 0 ? Math.round(vram / size * 100) : undefined), context && TEXT.context(context), !loading && untilUnload(expires)])),
    loading ? cancelLoading(loading) : selectedServer().state === 'running' && button(TEXT.unload, () => unload(name), { tone: 'small', 'data-key': 'unload', 'aria-label': `${TEXT.unload} ${name}` }))
}

// When a list was read, if that is no longer now, and what is wrong with it.
function listNote({ stale, readAt, note }) {
  const text = [stale && readAt && TEXT.outOfDate(time(readAt)), note].filter(Boolean).join(' ')
  return text && el('p', { class: stale && note ? 'hint warn' : 'hint' }, text)
}

function memorySection() {
  const head = app.head('memory')
  const items = app.items('memory')
  if (!items || head.readAt === null) return head.note && el('section', { class: 'section', 'data-key': 'memory' }, sectionHead(TEXT.inMemory), listNote({ ...head, stale: true }))
  return el('section', { class: 'section', 'data-key': 'memory' },
    sectionHead(TEXT.inMemory, head.total), listNote(head),
    head.total ? el('ul', { class: 'rows' }, items.map(memoryRow)) : el('p', { class: 'hint' }, TEXT.noneInMemory))
}

let made = {} // what the rows on the page were made from, because 2,000 of them take a while

function modelRows(items) {
  const loads = app.items('operations')?.filter(({ kind, state }) => kind === 'load' && state === 'running').map(({ id }) => id).join()
  const same = made.items === items && made.filter === filter && made.sort === sort && made.loads === loads && document.querySelector(`[data-made="${made.id}"]`)
  if (same) return el('div', { 'data-key': 'rows', 'data-made': made.id })
  made = { items, filter, sort, loads, id: ++ids }
  const wanted = filter.trim().toLowerCase()
  const shown = items.filter(({ name }) => name.toLowerCase().includes(wanted)).sort(SORTS[sort])
  return el('div', { 'data-key': 'rows', 'data-made': made.id },
    shown.length ? el('ul', { class: 'rows' }, shown.map(modelRow)) : el('p', { class: 'hint pad' }, TEXT.noMatch(filter.trim())),
    el('p', { class: 'unseen', role: 'status', 'data-key': 'found' }, wanted && TEXT.models(shown.length)))
}

function modelSection(server) {
  const head = app.head('models')
  const items = app.items('models')
  const failed = head.note && (head.readAt === null || (head.stale && !head.total))
  const pull = () => button(TEXT.pull, () => openPull(), { icon: 'download', tone: 'primary' })
  if (failed) {
    return emptyState({
      icon: 'alert', tone: 'bad', title: TEXT.modelsFailed, text: head.note,
      actions: [button(TEXT.tryAgain, () => refresh(server), { icon: 'refresh', busy: refreshing }), chatButton(server)]
    })
  }
  if (!items || head.readAt === null) return [skeleton(3, TEXT.loading), chatButton(server)]
  if (!head.total) return [listNote(head), emptyState({ icon: 'box', title: TEXT.noModels, text: TEXT.noModelsText(server.name), actions: [pull(), chatButton(server)] })]
  return [
    sectionHead(TEXT.modelsTitle, head.total, el('span', { class: 'total' }, head.size !== null && bytes(head.size)),
      button(TEXT.pullForm.start, () => openPull(), { icon: 'download', tone: 'small', 'aria-label': TEXT.pull }), chatButton(server)),
    listNote(head),
    items.length > 0 && el('div', { class: 'tools', 'data-key': 'tools' },
      el('label', { class: 'search' }, icon('search'),
        el('input', { type: 'search', name: 'filter', placeholder: TEXT.filter, 'aria-label': TEXT.filter, autocomplete: 'off', spellcheck: 'false', value: filter, oninput(event) { filter = event.target.value; app.changed() } })),
      el('label', { class: 'select' }, icon('sort'),
        el('select', { name: 'sort', 'aria-label': TEXT.sortBy, onchange(event) { sort = event.target.value; app.changed() } },
          Object.keys(SORTS).map(name => el('option', { value: name, selected: name === sort }, TEXT.sorts[name]))))),
    items.length > 0 && modelRows(items)
  ]
}

const runningContent = server => [memorySection(), el('section', { class: 'section', 'data-key': 'models' }, modelSection(server))]

async function openDetails({ name }) {
  const server = selectedServer()
  const said = el('p', { class: 'unseen', role: 'status' })
  const body = el('div', { class: 'details' }, skeleton(4, TEXT.loading))
  const sheet = openSheet({ title: name, body: [said, body], holds: () => server.id === app.state.selected && server.dest === app.state.lists.models.dest })
  said.textContent = TEXT.loading
  let answer
  for (let tries = 0; sheet.open && !answer;) {
    try { answer = await ask('model.show', { ...at(server), model: name }) } catch (error) { await rest(tries++, error) }
  }
  if (!sheet.open) return
  const { ok, error } = answer
  const gone = error?.kind === 'missing'
  body.replaceChildren(...ok ? details(answer) : [emptyState(gone ? { icon: 'box', title: TEXT.modelGone } : { icon: 'alert', tone: 'bad', title: TEXT.detailsFailed, text: error.message })])
  said.textContent = ok ? TEXT.detailsShown : gone ? TEXT.modelGone : `${TEXT.detailsFailed}. ${error.message}`
  if (gone) run('refresh', at(server))
}

function details({ details, cut }) {
  const names = TEXT.detail
  const { capabilities, context, parameters, template, license, ...facts } = { ...details }
  const short = { ...facts, context: context && TEXT.context(context) }
  const left = name => cut.includes(name) && el('p', { class: 'hint warn' }, TEXT.cut)
  return [
    el('dl', {}, ['family', 'parameterSize', 'quantization', 'format', 'context'].filter(name => short[name]).map(name => el('div', {}, el('dt', {}, names[name]), el('dd', {}, short[name], left(name)))),
      capabilities?.length > 0 && el('div', {}, el('dt', {}, names.capabilities), el('dd', { class: 'badges' }, capabilities.map(text => el('span', { class: 'badge' }, text)), left('capabilities')))),
    ...Object.entries({ parameters, template, license }).filter(([, text]) => text).map(([name, text]) => el('section', {},
      el('h3', {}, names[name]), el('pre', { tabindex: '0', role: 'region', 'aria-label': names[name] }, text), left(name)))
  ]
}
