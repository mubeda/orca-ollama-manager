import { spawn as spawnProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, open, rm } from 'node:fs/promises'
import { homedir, tmpdir, userInfo } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { powershell } from './powershell.mjs'
import { InputError } from './servers.mjs'
import { endTree } from './ssh.mjs'

export const TIMES = { upMs: 30_000, askMs: 1000, shellMs: 5000, stopMs: 5000 }
const DOWNLOAD = 'https://ollama.com/download'
const SETTING = /^(?:OLLAMA_.*|HTTPS?_PROXY|NO_PROXY)$/i
const MARK = 'ollama-manager-settings' // a login shell can print a greeting before
const ending = (code, signal) => `It ended with ${signal ? `signal ${signal}` : `code ${code}`}.`
const SILENT = ['unreachable', 'timeout', 'lost', 'cancelled']
const MOST_READ = 1024 * 1024
// The values of OLLAMA_HOST that mean the address on which the plugin starts it. With `http://` the port would be 80.
const USUAL_HOST = /^(?:(?:127\.0\.0\.1|localhost)?(?::11434)?|http:\/\/(?:127\.0\.0\.1|localhost):11434\/?)$/

// Runs a program to its end and gives what it printed. What it started may go on, unless it took too long.
export function runProgram(program, args, { env, ms, signal }) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted()
    const start = Date.now()
    const child = spawnProcess(program, args, { env, detached: process.platform !== 'win32', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
    let output = ''
    const stop = () => {
      endTree(child, start, 'SIGKILL')
      over(new Error('It took too long.'))
    }
    const timer = setTimeout(stop, ms)
    signal?.addEventListener('abort', stop, { once: true })
    function over(error) {
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
      child.stdout.destroy()
      if (error) reject(error)
      else resolve(output)
    }
    child.stdout.setEncoding('utf8').on('data', text => { output = (output + text).slice(-MOST_READ) })
    child.on('error', over)
    child.on('exit', (code, killed) => {
      const end = () => over(code || killed ? new Error(ending(code, killed)) : undefined)
      child.stdout.once('close', end)
      setTimeout(end, 300) // something it started can hold the pipe open
    })
  })
}

// The last lines of what Ollama printed. With its settings it prints a proxy and its password, also one without `http://`,
// so nothing that stands before an at sign is shown.
async function lastLines(file) {
  let text = ''
  try {
    const { size } = await file.stat()
    const { buffer, bytesRead } = await file.read({ buffer: Buffer.alloc(Math.min(size, MOST_READ)), position: Math.max(0, size - MOST_READ) })
    text = buffer.toString('utf8', 0, bytesRead)
  } catch {}
  return text.replace(/\x1b\[[\d;]*m/g, '').replace(/\S+/g, word => word.includes('@') ? `…${word.slice(word.lastIndexOf('@'))}` : word).split(/\r?\n/).filter(line => line.trim())
    .slice(-10).map(line => line.slice(0, 300)).join('\n').slice(-2000)
}

// Ollama on this computer: what is installed, and starting and stopping it. `answers` asks its address once and gives
// the kind of the error, or nothing when it answered. `watched` gives a signal that lasts while a panel is open, or nothing
// when none is. `onChange` hears `true` when Ollama ended. The functions are options
// so that no test starts a real Ollama.
export function createLocal({
  platform = process.platform, env = process.env, home = homedir(), exists = existsSync, run = runProgram, spawn = spawnProcess,
  answers, watched = () => new AbortController().signal, timings = TIMES, localUrl, onChange = () => {}
}) {
  const windows = platform === 'win32'
  const { join, isAbsolute } = windows ? path.win32 : path.posix
  const closing = new AbortController()
  let running // the `ollama serve` of this run, { child, start, note, answered, ended, stopped }
  let starting
  let failed // why the last start did not work, { reason, output }

  // It answers, so what went wrong before is over.
  function runs() {
    failed = undefined
    if (!running || running.answered) return
    running.answered = true
    running.forget()
  }

  function detect() {
    const own = windows && env.LOCALAPPDATA ? join(env.LOCALAPPDATA, 'Programs', 'Ollama') : undefined
    const apps = platform === 'darwin' ? ['/Applications', join(home, 'Applications')].map(folder => join(folder, 'Ollama.app')) : own ? [join(own, 'ollama app.exe')] : []
    const onPath = (env.PATH ?? env.Path ?? '').split(windows ? ';' : ':').filter(isAbsolute)
    const folders = [...onPath, ...windows ? own ? [own] : [] : ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', join(home, '.local', 'bin')]]
    const units = platform === 'linux' ? ['/etc/systemd/system', '/usr/lib/systemd/system', '/lib/systemd/system'].map(folder => join(folder, 'ollama.service')) : []
    return { app: apps.find(exists), command: folders.map(folder => join(folder, windows ? 'ollama.exe' : 'ollama')).find(exists), service: units.find(exists) }
  }

  // What a terminal of the person would give `ollama serve`. Orca knows only a part of it, and can have a proxy of its own.
  async function settings(env) {
    const limits = { env, ms: timings.shellMs, signal: closing.signal }
    if (windows) {
      const own = powershell(env)
      const script = "[Console]::OutputEncoding=[Text.Encoding]::UTF8;ConvertTo-Json -Compress @('Machine','User'|%{[Environment]::GetEnvironmentVariables($_)})"
      const text = await run(own.program, ['-NoProfile', '-NonInteractive', '-Command', script], { ...limits, env: own.env })
      // Names differ in nothing but their case there, and the person's own value counts.
      return JSON.parse(text).flatMap(all => Object.entries(all)).map(([name, value]) => [name.toUpperCase(), value])
    }
    const text = await run(env.SHELL || userInfo().shell || '/bin/sh', ['-ilc', `echo ${MARK}; /usr/bin/env`], limits)
    const at = text.indexOf(`${MARK}\n`) // the first one, because dash tells its last word again as the setting `_`
    if (at < 0) throw new Error('The shell did not tell its settings.')
    return text.slice(at).split('\n').slice(1).filter(line => line.includes('=')).map(line => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)])
  }

  async function serve(command) {
    const notes = []
    let all = { ...env }
    try {
      const rest = Object.fromEntries(Object.entries(env).filter(([name]) => !SETTING.test(name)))
      all = { ...rest, ...Object.fromEntries((await settings(rest)).filter(([name]) => SETTING.test(name))) }
    } catch { notes.push('The settings of your account could not be read, so Ollama was started without them.') }
    const { host } = new URL(localUrl)
    for (const name of Object.keys(all).filter(name => name.toUpperCase() === 'OLLAMA_HOST')) {
      if (!USUAL_HOST.test(all[name].trim())) notes.push(`Your setting OLLAMA_HOST is not used. The panel starts Ollama on ${host} only.`)
      delete all[name]
    }
    all.OLLAMA_HOST = host

    // Only for the reason why it does not start. Ollama prints its settings, too, so the file is deleted at once and read
    // through `printed`. On Windows that can fail while it is open, so `forget` deletes it again.
    // shortcut: a deleted file still takes space until the server ends. Cap it when that is too much.
    const folder = await mkdtemp(path.join(tmpdir(), 'ollama-manager-output-'))
    const file = path.join(folder, 'output.txt')
    const output = await open(file, 'w', 0o600)
    const printed = await open(file, 'r')
    const remove = () => rm(folder, { recursive: true, force: true }).catch(() => {})
    const mine = { note: notes.join(' ') || null, start: Date.now(), forget: () => printed.close().then(remove, remove) }
    try {
      closing.signal.throwIfAborted()
      // It leads a session of its own and writes to a file, so it does not end with Orca.
      mine.child = spawn(command, ['serve'], { cwd: home, env: all, detached: true, windowsHide: true, stdio: ['ignore', output.fd, output.fd] })
      mine.gone = new Promise(resolve => {
        const over = async reason => {
          if (mine.ended) return
          mine.ended = reason
          if (running === mine) running = undefined
          if (mine.stopped) endTree(mine.child, mine.start, 'SIGKILL') // what it left
          else if (!mine.answered) {
            const why = failed = { reason: `Ollama did not start. ${reason}` } // at once, because the one before can say that it still runs
            why.output = await lastLines(printed)
          }
          await mine.forget()
          resolve()
          onChange(true)
        }
        mine.child.on('error', error => over(error.message))
        mine.child.on('exit', (code, signal) => over(ending(code, signal)))
      })
      mine.read = () => lastLines(printed)
      running = mine
      await remove()
    } catch (error) {
      await mine.forget()
      throw error
    } finally { await output.close() }
    mine.child.unref()
    onChange()
    return mine
  }

  // What `answers` gives, or nothing without an open panel.
  function asks() {
    const open = watched()
    return open && answers(AbortSignal.any([closing.signal, open]))
  }

  async function begin() {
    failed = undefined
    let mine, open
    const waits = () => !failed && !mine?.stopped && !closing.signal.aborted && (open = watched())
    if (await asks() !== 'unreachable' || closing.signal.aborted) return
    const { app, command } = detect()
    try {
      if (!app) mine = await serve(command)
      else if (windows) {
        const child = spawn(app, [], { cwd: home, env, detached: true, stdio: 'ignore' })
        child.on('error', error => { failed = { reason: `The Ollama app could not be opened. ${error.message}` } })
        child.unref()
      } else await run('/usr/bin/open', [app], { env, ms: timings.upMs, signal: closing.signal })
    } catch (error) {
      failed = { reason: `Ollama could not be started. ${error.message}` }
      return
    }
    const end = Date.now() + timings.upMs
    for (let left; (left = end - Date.now()) > 0 && waits();) {
      if (!SILENT.includes(await answers(AbortSignal.any([closing.signal, open, AbortSignal.timeout(left)])))) return runs()
      await delay(timings.askMs, undefined, { signal: closing.signal }).catch(() => {})
    }
    if (!waits()) return
    const output = await mine?.read()
    if (waits()) failed = { reason: `Ollama did not answer within ${Math.round(timings.upMs / 1000)} seconds. ${mine ? 'It still runs, so it can answer later.' : 'Look at the Ollama app for the reason.'}`, output }
  }

  // Where to stop a server that is not `running`.
  function hint() {
    const { app, command, service } = detect()
    if (service) return { text: 'Ollama runs as a service of this system. This command stops it:', command: 'sudo systemctl stop ollama' }
    if (app) return { text: `Choose Quit at the Ollama icon in the ${windows ? 'taskbar' : 'menu bar'}. If it was started in another way, stop it where it was started.`, command: null }
    const text = 'Stop it where it was started, for example in its terminal or container.'
    if (!command) return { text, command: null }
    const { port } = new URL(localUrl)
    // Each ends a program of this name only, because something else can use the port, for example the program that runs containers.
    const stop = windows ? `powershell -Command "taskkill /f /t /pid (Get-Process ollama | Where-Object Id -in (Get-NetTCPConnection -LocalPort ${port} -State Listen).OwningProcess).Id"`
      : platform === 'darwin' ? `kill $(lsof -t -a -c '/^ollama$/' -iTCP:${port} -sTCP:LISTEN)`
        : `kill $(ss -Hltnp 'sport = :${port}' | sed -n 's/.*"ollama",pid=\\([0-9]*\\).*/\\1/p')`
    return { text: `${text} If this panel started it before Orca was started again, this command stops it:`, command: stop }
  }

  return {
    detect,
    runs,
    async start() {
      const { app, command, service } = detect()
      if (service) throw new InputError(null, 'Ollama is a service of this system, so it is started with its command.')
      if (running) return
      if (!app && !command && await asks() === 'unreachable') throw new InputError(null, 'Neither the Ollama app nor its command was found on this computer.')
      starting ??= begin().finally(() => {
        starting = undefined
        onChange()
      })
      onChange()
      await starting
    },
    async stop(which) {
      const mine = running
      if (!mine) throw new InputError(null, 'This Ollama was not started by the panel, so it cannot be stopped here.')
      if (mine.start !== which) throw new InputError(null, 'Ollama was started again meanwhile, so it was not stopped.')
      mine.stopped = true
      const ended = ms => Promise.race([mine.gone, delay(ms, undefined, { ref: false })])
      endTree(mine.child, mine.start, 'SIGTERM')
      await ended(timings.stopMs)
      if (!mine.ended) {
        endTree(mine.child, mine.start, 'SIGKILL')
        await ended(timings.stopMs)
      }
      if (!mine.ended) throw new InputError(null, 'Ollama did not end. Try again, or end it with the tools of your system.')
      failed = undefined
    },
    // The state of this computer when nothing answers.
    away(reason) {
      const { app, command, service } = detect()
      if (service) return { state: 'not-running', reason: 'Ollama is a service of this system, and it is stopped. This command starts it:', command: 'sudo systemctl start ollama', next: 'service' }
      if (!app && !command) return { state: 'not-installed', reason: 'Neither the Ollama app nor its command was found on this computer.', command: DOWNLOAD, next: 'install' }
      return { state: 'not-running', reason: failed?.reason ?? reason, next: running ? 'retry' : 'start' }
    },
    // What the panel shows of it besides its state. `stop` says which server Stop would end.
    about: answered => ({
      starting: Boolean(starting), stop: running?.start ?? null, stopHint: answered && !running ? hint() : null,
      note: running?.note ?? null, output: answered ? null : failed?.output || null
    }),
    close() {
      closing.abort()
      return running?.forget()
    }
  }
}
