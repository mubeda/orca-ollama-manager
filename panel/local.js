// Starting and stopping Ollama on this computer.

const start = { label: TEXT.here.start, icon: 'power', run: () => run('local.start', {}) }

const localMenu = ({ next, starting, stop, stopHint }) => [
  next === 'start' && !starting && start,
  stop && { label: TEXT.here.stop, icon: 'stop', danger: true, run: confirmStop },
  stopHint && { label: TEXT.here.howToStop, icon: 'info', run: () => showStopHint(stopHint) }
].filter(Boolean)

const localActions = ({ next, starting, stop, command }) => [
  (starting || next === 'start') && button(starting ? TEXT.here.starting : start.label, start.run, { icon: starting ? 'refresh' : start.icon, tone: 'primary', busy: starting, 'aria-busy': starting ? 'true' : undefined, 'data-key': 'start' }),
  next === 'install' && button(TEXT.here.download, () => openPage(command), { icon: 'download', tone: 'primary', 'data-key': 'install' }),
  stop && button(TEXT.here.stop, confirmStop, { icon: 'stop', 'data-key': 'stop' })
].filter(Boolean)

// Orca asks the person first, and does this in its desktop app only.
async function openPage(url) {
  const { opened, reason } = await orca.shell.openExternal(url).catch(() => ({ opened: false }))
  if (!opened && reason !== 'cancelled') toast(TEXT.here.notOpened, 'bad')
}

const here = () => app.items('servers')?.find(isLocal)

function confirmStop() {
  const which = here().stop
  let busy = false
  const ends = () => (app.items('operations') ?? []).filter(op => op.state === 'running' && op.serverId === here()?.id)
  const answer = () => here()?.answering
  const words = () => TEXT.here.stopBody([...ends().map(operationName), ...answer() ? [TEXT.chat.answer(answer().model)] : []])
  const message = document.createTextNode(words())
  const cancel = button(TEXT.cancel, () => dialog.close())
  const stop = button(TEXT.here.stop, async () => {
    if (busy) return
    busy = true
    stop.setAttribute('aria-disabled', 'true')
    stop.querySelector('span').textContent = TEXT.here.stopping
    const done = await act('local.stop', { which, named: [...ends(), answer()].filter(Boolean).map(({ id }) => id) })
    dialog.close()
    toast(done.ok ? TEXT.here.stopped : done.error.message, done.ok ? 'good' : 'bad')
  }, { icon: 'stop', tone: 'danger' })
  const dialog = openDialog({
    title: TEXT.here.stopTitle, message, actions: [cancel, stop],
    holds() {
      if (!busy && message.data !== words()) message.data = words() // an operation can start or end meanwhile
      return busy || here()?.stop === which
    }
  })
  cancel.focus()
}

const showStopHint = ({ text, command }) => openDialog({ title: TEXT.here.howToStop, body: [el('p', {}, text), command && commandLine(command)], holds: () => Boolean(here()?.stopHint) })
