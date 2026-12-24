// Plays `ssh`. As a module it makes a program of that name; run by that program, it is the program.
import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const OWN = fileURLToPath(import.meta.url)

// For every other test, so that none uses the person's own client and configuration.
export const NO_SSH = { program: join(tmpdir(), 'no ssh here', 'ssh'), home: join(tmpdir(), 'no ssh here') }

// What OpenSSH writes. `@` stands for the host it is about.
export const TEXTS = {
  unknown: ['No ED25519 host key is known for @ and you have requested strict checking.', 'Host key verification failed.'],
  changed: ['@    WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!     @'.replaceAll('@', '@@'), 'Host key for @ has changed and you have requested strict checking.', 'Host key verification failed.'],
  denied: ['someone@@: Permission denied (publickey,password).'],
  unreachable: ['ssh: connect to host @ port 22: Connection refused'],
  forbidden: ['channel 0: open failed: administratively prohibited: open failed', 'stdio forwarding failed'],
  refused: ['channel 0: open failed: connect failed: Connection refused', 'stdio forwarding failed']
}
const THROUGH_JUMP = 'Connection closed by UNKNOWN port 65535'
export const says = (kind, host, jump) => [...TEXTS[kind], ...jump ? [THROUGH_JUMP] : []].join('\r\n').replace(/@@|@/g, sign => sign === '@@' ? '@' : host)

// `settings.hosts[name]` holds what `-G` prints for that host (`config`), what no option can change
// (`fixed`), how long that takes (`slow`), and with which text a connection is refused (`refuse`, and by
// the jump host with `there`, `after` some time). With `helper` it starts a process, as `ssh` does for a jump host
// (it ends after the longest time a test has, because nobody ends it when the test run itself is killed),
// and with `mute` it never comes to the port. `pidAt` gives the process whose connection there comes from a port.
// `settings.ports[asked]` is the port it connects to in place of `asked`. Without that, 11434 is refused: a person's own Ollama is there.
export function fakeSsh(settings = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'ollama fake ssh '))
  const set = next => writeFileSync(join(folder, 'settings.json'), JSON.stringify(next))
  set(settings)
  writeFileSync(join(folder, 'log'), '')
  return {
    folder, set, program: process.platform === 'win32' ? windowsProgram(folder) : shellProgram(folder),
    runs: () => readFileSync(join(folder, 'log'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)),
    pidAt: port => Number(readFileSync(join(folder, `port ${port}`), 'utf8')),
    remove: () => rmSync(folder, { recursive: true, force: true, maxRetries: 20 })
  }
}

function shellProgram(folder) {
  const program = join(folder, 'ssh')
  writeFileSync(program, `#!/bin/sh\nexec "${process.execPath}" "${OWN}" "${folder}" "$@"\n`, { mode: 0o755 })
  return program
}

// Windows starts no script without a shell, so a small program hands its command line on.
function windowsProgram(folder) {
  const program = join(folder, 'ssh.exe')
  const source = `using System; using System.Diagnostics;
    static class Fake { static int Main() {
      var line = Environment.CommandLine;
      var end = line[0] == '"' ? line.IndexOf('"', 1) + 1 : line.IndexOf(' ');
      var start = new ProcessStartInfo(@"${process.execPath}", @"""${OWN}"" ""${folder}"" " + (end < 0 ? "" : line.Substring(end)));
      start.UseShellExecute = false;
      using (var child = Process.Start(start)) { child.WaitForExit(); return child.ExitCode; }
    } }`
  writeFileSync(join(folder, 'fake.cs'), source)
  execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -Path '${join(folder, 'fake.cs')}' -OutputAssembly '${program}' -OutputType ConsoleApplication`], { timeout: 120_000 })
  return program
}

function play([folder, ...args]) {
  const { hosts = {}, ports = {} } = JSON.parse(readFileSync(join(folder, 'settings.json'), 'utf8'))
  const options = new Map()
  let target, user, port, query = false
  for (let i = 0; i < args.length - 1; i++) {
    if (args[i] === '-G') query = true
    if (args[i] === '-o') { const [, key, value] = /^([^=]+)=(.*)$/.exec(args[++i]); options.set(key.toLowerCase(), value) }
    if (args[i] === '-W') target = args[++i]
    if (args[i] === '-l') user = args[++i]
    if (args[i] === '-p') port = args[++i]
    if (args[i] === '-F') i++
  }
  const host = args.at(-1)
  const { config, fixed, slow = 0, refuse, after = 0, there, helper, mute } = hosts[host] ?? {}
  // A process that leads its own group has no controlling terminal: only a new session gives it that here.
  const group = query || process.platform === 'win32' ? undefined : Number(execFileSync('ps', ['-o', 'pgid=', '-p', String(process.pid)], { timeout: 60_000 }))
  const helps = helper && !query ? spawn(process.execPath, ['-e', 'setTimeout(() => {}, 120_000)'], { stdio: ['ignore', 'ignore', 'inherit'] }).pid : undefined
  appendFileSync(join(folder, 'log'), `${JSON.stringify({ args, query, pid: process.pid, helps, ownSession: group === process.pid, askpass: process.env.SSH_ASKPASS_REQUIRE })}\n`)

  if (query) {
    const all = { hostname: host, port: port ?? '22', user: user ?? 'me', ...config, ...Object.fromEntries(options), ...fixed }
    if (options.has('proxycommand')) delete all.proxyjump // the first of the two counts
    setTimeout(() => { for (const [key, value] of Object.entries(all)) if (value !== 'none') console.log(`${key} ${value}`) }, slow)
    return
  }
  const end = kind => process.stderr.write(`${says(kind, there ?? host, Boolean(there))}\r\n`, () => process.exit(255))
  if (refuse) return setTimeout(end, after, refuse)
  if (mute) return process.stdin.resume().on('end', () => process.exit(0))
  const asked = Number(target.slice(target.lastIndexOf(':') + 1))
  if (asked === 11434 && !ports[asked]) return end('refused')
  let stands = false
  const socket = connect(ports[asked] ?? asked, '127.0.0.1', () => {
    stands = true
    writeFileSync(join(folder, `port ${socket.localPort}`), String(process.pid))
  })
  // OpenSSH 10.6 ends with 0 and says nothing when a connection that stood is reset. Only one that never stood is refused.
  socket.on('error', () => stands ? process.exit(0) : end('refused'))
  socket.on('close', () => process.exit(0))
  process.stdin.pipe(socket).pipe(process.stdout)
}

if (process.argv[1] === OWN) play(process.argv.slice(2))
