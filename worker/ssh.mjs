import { execFile, spawn } from 'node:child_process'
import http from 'node:http'
import { Duplex } from 'node:stream'
import { IDLE_MS, OllamaError, cancelled } from './ollama.mjs'
import { powershell } from './powershell.mjs'
import { explain, sshArguments, sshEnvironment, sshProgram } from './ssh-command.mjs'
import { unless } from './state.mjs'

const WINDOWS = process.platform === 'win32'
const MOST_SAID = 16 * 1024
const GRACE_MS = 500 // for the last words of a process, whose pipes a jump host's process can hold open

// Ends a process, which runs since `start`, and what it started.
export function endTree(child, start, signal) {
  const { pid, exitCode, signalCode } = child
  if (!pid) return
  if (!WINDOWS) try { process.kill(-pid, signal) } catch {} // nothing is left of the group
  else if (exitCode === null && signalCode === null) {
    execFile(`${process.env.SystemRoot}\\System32\\taskkill.exe`, ['/pid', String(pid), '/t', '/f'], { windowsHide: true }, error => { if (error) endLeft(child, start) }) // it ended in this moment
  }
}

// Windows finds nothing by a process that is gone, only by the number and the time that it had.
function endLeft({ pid }, start) {
  const time = ms => `[DateTimeOffset]::FromUnixTimeMilliseconds(${ms}).LocalDateTime`
  const { program, env } = powershell()
  execFile(program, ['-NoProfile', '-NonInteractive', '-Command',
    `Get-CimInstance Win32_Process -Filter 'ParentProcessId=${pid}' | Where-Object { $_.CreationDate -ge ${time(start)} -and $_.CreationDate -le ${time(Date.now() + 1)} } | ForEach-Object { taskkill.exe /pid $_.ProcessId /t /f }`
  ], { env, windowsHide: true }, () => {})
}

// The input and output of an SSH process as the one connection of a Node agent. `onEnd` hears first how it ended:
//   closed   by the other side, while no answer was on its way
//   refused  SSH works, and nothing listens on the port
//   failed   there was no SSH connection
//   lost     there was one
//   ended    by the plugin
function createLink({ program, args, about, onAnswer, onEnd }) {
  const start = Date.now()
  // On macOS and Linux it leads a session of its own: it has no terminal, and a jump host's process ends with it.
  const child = spawn(program, args, { detached: !WINDOWS, windowsHide: true, env: sshEnvironment() })
  let said = ''
  let answered = false
  let begun = false // an answer has begun, and the agent does not have the connection back
  let timer

  const link = new Duplex({
    read() { child.stdout.resume() },
    write(chunk, encoding, done) {
      timer?.refresh()
      child.stdin.write(chunk, () => done()) // when this fails, the end of the process says why
    },
    final(done) { child.stdin.end(() => done()) },
    destroy(error, done) {
      clearTimeout(timer)
      endTree(child, start)
      onEnd('ended')
      done(error)
    }
  })
  link.on('error', () => {}) // no request has to be there to hear it
  link.on('free', () => { begun = false }) // Node's client says so after each complete answer
  // What Node's agent and client expect of a socket.
  for (const name of ['setKeepAlive', 'setNoDelay', 'ref', 'unref']) link[name] = () => link
  link.setTimeout = ms => {
    clearTimeout(timer)
    link.timeout = ms
    timer = ms ? setTimeout(() => link.emit('timeout'), ms).unref() : undefined
    return link
  }
  link.destroySoon = () => { // the answer said that the other side closes the connection after it
    onEnd('closed')
    link.destroy()
  }

  function over(code) {
    if (link.destroyed) return
    if (code === 0 && !begun) {
      onEnd('closed')
      return link.destroy(Object.assign(new Error('The connection was closed.'), { code: 'ECONNRESET' })) // a request that met it can be sent again
    }
    const { reason, command, refused } = explain(said, about)
    const { host: { host }, hop } = about
    // While a model is loaded nothing comes back, so what `ssh` says has to tell, too.
    const lost = answered || !said.trim() || /^Connection to .* closed by remote host/m.test(said)
    const how = code === 0 ? `Ollama on ${host} closed the connection before its answer was complete.` : `The SSH connection to ${host}${hop ? ` through ${hop.host}` : ''} was lost.`
    const error = lost ? new OllamaError('ssh', how) : Object.assign(new OllamaError(refused ? 'unreachable' : 'ssh', reason), command && { command })
    onEnd(lost ? 'lost' : refused ? 'refused' : 'failed', error)
    link.destroy(error)
  }

  child.stdin.on('error', () => {})
  child.stderr.setEncoding('utf8').on('data', text => { said = (said + text).slice(0, MOST_SAID) })
  child.stdout.on('data', chunk => {
    if (link.destroyed) return // it was still in the pipe
    begun = true
    timer?.refresh()
    if (!answered) {
      answered = true
      onAnswer()
    }
    if (!link.push(chunk)) child.stdout.pause()
  })
  child.on('error', error => { // it did not start
    said ||= error.message
    over(-1)
  })
  child.on('exit', code => {
    if (!WINDOWS) endTree(child, start)
    else if (!link.destroyed) endLeft(child, start)
    const late = setTimeout(over, GRACE_MS, code)
    child.once('close', () => {
      clearTimeout(late)
      over(code)
    })
  })
  return link
}

// The way to the Ollama port of an SSH server. Each connection is one `ssh -W`, so nothing listens on this
// computer. `held` gives an error while no process may start.
export function createSshConnection({ server, program = sshProgram(), configFile, idleMs = IDLE_MS, held = () => {}, onAnswer = () => {}, onEnd = () => {} }) {
  const links = new Set()

  async function open(role, cancel) {
    const may = () => {
      const error = held()
      if (error) throw error
    }
    may()
    const mine = { answered: false }
    links.add(mine)
    const ends = (how, error) => { if (links.delete(mine)) onEnd({ how, role, left: links.size, error }) }
    let about
    try {
      about = await unless(cancel, sshArguments({ server, program, configFile, signal: cancel }))
      if (cancel.aborted) throw cancelled()
    } catch (error) {
      ends(cancel.aborted ? 'ended' : 'failed', error)
      throw error
    }
    try { may() } catch (error) { // the last connection can have been lost meanwhile
      ends('ended')
      throw error
    }
    return createLink({
      program, args: about.args, about, onEnd: ends,
      onAnswer() {
        mine.answered = true
        onAnswer(role)
      }
    })
  }

  return {
    agent(role) {
      const agent = new http.Agent({ keepAlive: true, maxSockets: 1, timeout: idleMs })
      agent.createConnection = ({ cancel }, ready) => {
        open(role, cancel).then(link => {
          // The request can have been cancelled in this moment, and then nobody would end the process.
          if (!cancel.aborted) return ready(null, link)
          link.destroy()
          ready(cancelled())
        }, ready)
      }
      return agent
    },
    connected: () => [...links].some(({ answered }) => answered),
    linked: () => links.size > 0 // also by one that is about to start, or by a load, which gets no answer before its end
  }
}
