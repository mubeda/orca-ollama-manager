// Plays the `ollama` command as a program of its own: `serve` prints its settings, starts a process as Ollama does for a
// model, and answers on the address in OLLAMA_HOST. FAKE_OLLAMA=exit makes it end at once, `mute` never answer,
// `stubborn` ignore that it is asked to end, `leaves` do so only in the process that it starts.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { model, says, startOllama } from './fake-ollama.mjs'

const OWN = fileURLToPath(import.meta.url)
const COMMAND = '/usr/local/bin/ollama'

// A computer for `createLocal`, of which only these files exist. No test may start the person's own Ollama or shell.
export function computer({ platform = 'darwin', found = [COMMAND], home = process.cwd(), env = {}, acts, settings = {}, machine = {}, ...more } = {}) {
  const started = [], ran = []
  return {
    started, ran, platform, home, env: { ...process.env, SHELL: '/bin/zsh', ...env },
    exists: path => found.includes(path),
    spawn(program, args, options) {
      const child = spawn(process.execPath, [OWN, ...args], { ...options, env: { ...options.env, FAKE_OLLAMA: acts } })
      started.push({ program, args, options, child })
      return child
    },
    async run(program, args) {
      ran.push([program, ...args])
      if (platform === 'win32') return JSON.stringify([machine, settings])
      return `Welcome back!\nollama-manager-settings\n${Object.entries(settings).map(([name, value]) => `${name}=${value}\n`).join('')}`
    },
    ...more
  }
}

const refuse = () => { throw new Error('A test must not start a program.') }
export const NO_START = computer({ spawn: refuse, run: refuse })

let folder
export const UP = { upMs: 15_000, askMs: 20, shellMs: 5000, stopMs: 5000 }

// Such a computer whose Ollama does not run yet: what the worker is started with, and what was started there.
export async function stopped(t, about) {
  // What the servers print goes to the system's folder for temporary files. It is one of the test's own here, so that nothing is left.
  if (!folder) {
    folder = process.env.TMPDIR = process.env.TEMP = mkdtempSync(join(tmpdir(), 'ollama here '))
    process.on('exit', () => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }))
  }
  const server = createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise(resolve => server.close(resolve))
  const pc = computer(about)
  t.after(() => { for (const { child } of pc.started) for (const pid of [-child.pid, child.pid]) try { process.kill(pid, 'SIGKILL') } catch {} })
  return { ...pc, port, options: { computer: { timings: UP, ...pc }, localUrl: `http://127.0.0.1:${port}` } }
}

if (process.argv[1] === OWN) {
  const { OLLAMA_HOST, FAKE_OLLAMA, FAKE_SECONDS } = process.env
  const settings = Object.entries(process.env).filter(([name]) => /^(OLLAMA_|https?_proxy|no_proxy)/i.test(name))
  console.log(`settings ${JSON.stringify(FAKE_SECONDS ? settings.map(([name]) => name) : Object.fromEntries(settings))}`) // in the check copy they are the person's own
  console.error('proxy http://me:se@cr/et@proxy.example:8080 HTTPS_PROXY:me:se@cret@proxy.example:8081')
  if (FAKE_OLLAMA === 'exit') {
    console.error('x'.repeat(300_000)) // is read in no time
    console.error('Error: listen tcp 127.0.0.1:11434: bind: address already in use')
    process.exit(1)
  }
  const most = 1000 * (FAKE_SECONDS ?? 60) // when no test ends it
  setTimeout(process.exit, most)
  const ignore = ['stubborn', 'leaves'].includes(FAKE_OLLAMA) ? 'process.on("SIGTERM", () => {});' : ''
  if (FAKE_OLLAMA === 'stubborn') process.on('SIGTERM', () => {})
  const { pid } = spawn(process.execPath, ['-e', `${ignore}setTimeout(() => {}, ${most})`], { stdio: 'ignore', windowsHide: true }) // as Ollama starts it
  console.log(`runner ${pid}`)
  if (FAKE_OLLAMA !== 'mute') await startOllama({
    port: Number(OLLAMA_HOST.split(':')[1]), models: process.env.FAKE_CHAT ? [model('gemma3:4b')] : [],
    behavior: { ...process.env.FAKE_PULL && { pull: [{ status: 'pulling' }, 60_000] }, ...process.env.FAKE_CHAT && { chat: [says('Some'), 60_000] } }
  })
}
