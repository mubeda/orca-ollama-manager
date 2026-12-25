import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import manifest from '../orca-plugin.json' with { type: 'json' }
import { unless } from './state.mjs'

const PANEL = 'ollama'
const STATES = {
  running: 'Running', 'not-running': 'Not running', 'not-installed': 'Not installed', 'not-answering': 'Not answering',
  'not-connected': 'Not connected', 'sign-in': 'Sign-in needed', 'not-ollama': 'Not Ollama', 'too-old': 'Too old', 'not-checked': 'Not checked'
}
const ENDS = { done: 'Downloaded', failed: 'Failed', interrupted: 'Interrupted' }
const RESULTS = { current: 'Already up to date', updated: 'Updated', unknown: 'Download complete, change could not be verified' }

// The command line that came with the Orca that runs, because it talks to that one. Then the one that Orca
// names, then the one on the path. On Linux a plain `orca` is often the screen reader of the desktop.
export function orcaProgram({ platform = process.platform, env = process.env, app = process.execPath, exists = existsSync } = {}) {
  const name = platform === 'linux' ? 'orca-ide' : 'orca'
  const bundle = /^.*?\.app(?=\/Contents\/)/.exec(app)?.[0]
  const own = join(bundle ? join(bundle, 'Contents', 'Resources') : join(dirname(app), 'resources'), 'bin', platform === 'win32' ? `${name}.exe` : name)
  if (exists(own)) return own
  const named = env.ORCA_CLI_COMMAND
  return named && exists(named) && !/\.(cmd|bat)$/i.test(named) ? named : name // Windows runs those two only in a shell
}

// What a program printed before it failed is no answer, and neither is what it printed when the limit is reached
// or when `signal` says that nobody wants it any more. Then the request fails first and the program is ended: with
// a signal it cannot ignore, and without waiting for its output to close, which a helper of it can keep open.
// (The `timeout` and `signal` of execFile do neither.)
export const orcaRunner = (program = orcaProgram(), limitMs = 15_000) => (args, { signal } = {}) => new Promise((resolve, reject) => {
  const fail = (why, code) => reject(Object.assign(new Error(`Orca’s command line did not answer: ${why}`), { code }))
  if (signal?.aborted) return fail('it is no longer wanted')
  const start = performance.now()
  const child = execFile(program, args, { windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (error, stdout) => {
    clearTimeout(late)
    signal?.removeEventListener('abort', unwanted)
    if (performance.now() - start > limitMs) return fail('it took too long') // the timer is late when the worker was busy
    let answer
    try { answer = JSON.parse(stdout) } catch {}
    if (!error && answer?.ok === true) return resolve(answer.result)
    if (answer?.error?.message) return reject(Object.assign(new Error(answer.error.message), { code: answer.error.code }))
    fail(error?.message ?? 'this is no answer', answer?.error?.code)
  })
  const end = why => {
    fail(why)
    child.kill('SIGKILL')
    child.stdout?.destroy()
    child.stderr?.destroy()
  }
  const unwanted = () => end('it is no longer wanted')
  const late = setTimeout(end, limitMs, 'it took too long')
  signal?.addEventListener('abort', unwanted, { once: true })
})

// What Orca shows of the plugin outside its panel: the item in the status bar and notifications.
export function createStatus({ orca, state, operations, running = operations.running, timings, runOrca = orcaRunner(), onError = () => {} }) {
  let hint = null
  let sent // the item as Orca got it last
  let sending = false
  let renew = false // Orca can show something else than what it got last
  let closed = false
  let key
  const ended = new AbortController()
  // Nothing is asked of Orca once the worker ends, and what was asked ends with it.
  const ask = async args => {
    if (closed) throw new Error('The plugin is ending.')
    return runOrca(args, { signal: ended.signal })
  }

  function item() {
    const count = running()
    const { name, state: is, checkedAt } = state.selected()
    const seen = checkedAt === null ? '' : `, as of ${new Date(checkedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`
    return {
      id: 'ollama', text: count ? String(count) : '', tone: count ? 'accent' : 'neutral',
      tooltip: [`${name.slice(0, 100)}: ${STATES[is]}${seen}.`, hint].filter(Boolean).join(' ').slice(0, 256)
    }
  }

  const again = () => {
    renew = true
    show()
  }

  // One after another, so that an older one never comes last. One that failed is sent again with the next change, or after a while.
  async function show() {
    if (sending) return
    sending = true
    while (!closed && orca.host.has('statusBar.update')) {
      const next = item()
      const text = JSON.stringify(next)
      if (text === sent && !renew) break
      renew = false
      try {
        const call = orca.host.call('statusBar.update', next)
        await unless(AbortSignal.timeout(timings.barMs), call, () => {
          call.then(again, () => {}) // when it is done after all, it can have replaced a newer one
          return new Error('Orca did not take the status bar item in time.')
        })
        sent = text
      } catch (error) {
        sent = undefined
        if (!closed) onError(error)
        if (JSON.stringify(item()) === text) break
      }
    }
    sending = false
  }

  // For what no panel shows. `text` gives the title and the body, or nothing when it is out of date by then.
  // Gives whether there is nothing left to tell.
  async function notify(text) {
    try {
      if (await state.stillOpen(0) || closed) return false // asked anew, because nobody tells it again
      const wanted = await orca.settings.get('notifyWhenPullEnds') !== false
      if (closed || state.pages()) return false
      const [title, body] = text() ?? []
      if (wanted && title) await orca.host.call('notifications.show', { title, body: body.slice(0, 500) })
      return true
    } catch (error) {
      onError(error)
      return false
    }
  }

  // The plugin can be installed twice, and Orca does not tell it which one it is. Each has a log of its own.
  async function findKey() {
    const mark = `opening the panel ${randomUUID()}`
    orca.log(mark)
    const own = []
    for (const { pluginKey } of (await ask(['plugin', 'list', '--json'])).plugins) {
      if (!pluginKey.endsWith(`.${manifest.id}`)) continue
      const { lines } = await ask(['plugin', 'logs', pluginKey, '--json'])
      if (lines.some(({ line }) => line.includes(mark))) own.push(pluginKey)
    }
    if (own.length !== 1) throw new Error('The plugin could not tell which of its installations this is. Open Ollama from the sidebar.')
    return own[0]
  }

  orca.commands.register('openPanel', async () => {
    try {
      key ??= findKey().catch(error => {
        key = undefined
        throw error
      })
      await ask(['plugin', 'open', await key, '--panel', PANEL, '--json'])
      hint = null
    } catch (error) {
      hint = error.code === 'no_workspace' ? 'Open a project first, then press this again.' : error.message
      throw error
    } finally { show() }
  })

  // Orca can lose the item when its window is loaded again.
  const repeat = setInterval(again, timings.barMs)

  // Orca draws a panel that was open only after the worker runs.
  const telling = setTimeout(async () => {
    if (!operations.untold().length) return
    const told = await notify(() => {
      const lost = operations.untold()
      if (!lost.length) return
      const [{ model, serverName }] = lost
      return [manifest.name, lost.length > 1
        ? `${lost.length} downloads were interrupted. Open the panel to resume them.`
        : `${model.slice(0, 150)} on ${serverName.slice(0, 100)} was interrupted. Open the panel to resume it.`]
    })
    if (told) operations.told()
  }, timings.startMs)

  operations.onEnded(({ model, serverName, state: end, result, reason }) => {
    if (end !== 'cancelled') notify(() => [`${model.slice(0, 150)}: ${RESULTS[result] ?? ENDS[end]}`, `On ${serverName.slice(0, 100)}. ${reason ?? ''}`.trim()])
  })
  state.onChange(show)
  state.onPages(() => {
    if (!state.pages()) return
    clearTimeout(telling)
    operations.told()
    hint = null
    show()
  })
  show()

  return {
    close() {
      closed = true
      ended.abort()
      clearInterval(repeat)
      clearTimeout(telling)
    }
  }
}
