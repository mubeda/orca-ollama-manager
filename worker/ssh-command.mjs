import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { glob, readFile, stat } from 'node:fs/promises'
import { isIPv6 } from 'node:net'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { OllamaError } from './ollama.mjs'
import { parseHost } from './servers.mjs'

// They hold on the host's and the jump host's process alike, whatever the person's SSH configuration says.
export const STRICT = [
  'ClearAllForwardings=yes', 'StrictHostKeyChecking=yes', 'BatchMode=yes', 'NoHostAuthenticationForLocalhost=no', 'VerifyHostKeyDNS=no',
  'UpdateHostKeys=no', 'CheckHostIP=no', 'ControlMaster=no', 'ControlPath=none', 'PermitLocalCommand=no', 'ForwardAgent=no', 'ForwardX11=no',
  'Tunnel=no', 'RemoteCommand=none', 'AddKeysToAgent=no', 'ConnectionAttempts=1', 'LogLevel=INFO', 'ConnectTimeout=15'
]
// Not every client knows these, and one that does not would refuse to start.
export const WHERE_KNOWN = ['NoHostAuthenticationForProxyCommand=no', 'GSSAPIKeyExchange=no', 'ForkAfterAuthentication=no']

const ASK_MS = 5000 // for all questions about one connection
const ONE_JUMP = 'Only one jump host is supported.'
const refuse = message => { throw new OllamaError('ssh', message) }

export function sshProgram({ platform = process.platform, env = process.env } = {}) {
  const own = platform === 'win32' && env.SystemRoot && `${env.SystemRoot}\\System32\\OpenSSH\\ssh.exe`
  return own && existsSync(own) ? own : 'ssh'
}

// No part of `ssh` or of what it starts may ask a question.
export const sshEnvironment = () => ({ ...process.env, SSH_ASKPASS_REQUIRE: 'never' })

const ask = (program, args, signal) => new Promise((resolve, reject) => {
  execFile(program, args, { signal, windowsHide: true, env: sshEnvironment() }, (error, stdout, stderr) => {
    if (!error) return resolve(stdout)
    reject(new OllamaError('ssh', error.code === 'ENOENT' ? 'No SSH client was found on this computer.'
      : signal.aborted ? 'The SSH client took too long to read its configuration.'
        : `The SSH client could not read its configuration. ${(lines(stderr)[0] ?? '').slice(0, 300)}`.trim()))
  })
})

const lines = text => text.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
const optionName = option => option.slice(0, option.indexOf('='))

// `ssh -G` writes some switches as yes and no, others as true and false, and leaves out what is none.
const WORDS = { true: 'yes', false: 'no' }

function check(options, config, name) {
  for (const option of options) {
    const value = config.get(optionName(option).toLowerCase()) ?? 'none'
    if (`${optionName(option)}=${WORDS[value] ?? value}` !== option) refuse(`The SSH client does not keep to ${optionName(option)} for ${name}, so no connection was started.`)
  }
}

// For the shell that `ssh` gives a proxy command to, or nothing where a shell would read something in it. `ssh` itself reads the %.
function quoted(value, platform) {
  const text = value.replaceAll('%', '%%')
  if (platform === 'win32') {
    // After a quote within the text cmd.exe reads what follows as if it stood outside.
    if (!(value.includes('"') ? /[&|<>^\0-\x1f]|\\$/ : /[\0-\x1f]|\\$/).test(value)) return `"${text.replace(/(\\*)"/g, '$1$1\\"')}"`
  } else if (!/["$`\\!\0-\x1f]/.test(value)) return `"${text}"`
  else if (!/[\\!\0-\x1f]/.test(value)) return `'${text.replaceAll("'", `'"'"'`)}'`
}

// The arguments of the one connection to the Ollama port of an SSH server. `ssh -G` tells first what they
// amount to together with the person's configuration, so nothing connects under looser rules.
export async function sshArguments({ server, program = sshProgram(), configFile, platform = process.platform, run = ask, signal = new AbortController().signal }) {
  const limit = AbortSignal.any([signal, AbortSignal.timeout(ASK_MS)])
  const host = { host: server.sshHost, user: server.sshUser, port: server.sshPort }
  // There cmd.exe runs a proxy command, and it puts a variable in place of %NAME% within quotes, too. An IPv6 zone has only one %.
  if (platform === 'win32' && (host.user?.includes('%') || host.host.includes('%') && !isIPv6(host.host))) {
    refuse('Windows can read the “%” in the host or user name as a variable, so no connection was started.')
  }
  const ollama = `127.0.0.1:${server.port}`
  const line = ({ host, user, port }, options, target) => [
    ...configFile ? ['-F', configFile] : [], ...options.flatMap(option => ['-o', option]), '-W', target,
    ...user ? ['-l', user] : [], ...port ? ['-p', String(port)] : [], '--', host
  ]
  const effective = async args => new Map(lines(await run(program, ['-G', ...args], limit)).map(text => {
    const [, key, value] = /^(\S+)\s*(.*)$/.exec(text)
    return [key, value]
  }))

  // A condition in the configuration can change between the last look and the start, and bring a jump host in. So the way
  // there is named, too.
  const completes = config => ['yes', 'true'].includes(config.get('canonicalizehostname'))
  async function way(host, options, target, config) {
    if (!config.has('proxycommand')) return ['ProxyJump=none']
    const named = [`ProxyCommand=${config.get('proxycommand')}`]
    if (!completes(config)) return named
    // Next to a proxy command `ssh` completes the host's name only when told to do so always, so naming one can change the rest.
    const rest = async more => JSON.stringify([...await effective(line(host, [...options, ...more], target))].filter(([key]) => key !== 'canonicalizehostname'))
    const before = await rest([])
    for (const more of [named, [...named, 'CanonicalizeHostname=always']]) if (await rest(more) === before) return more
    refuse(`The SSH configuration of ${host.host} changed while it was read, so no connection was started.`)
  }

  const first = await effective(line(host, STRICT, ollama))
  const strict = [...STRICT, ...WHERE_KNOWN.filter(option => first.has(optionName(option).toLowerCase()))]
  const own = [...strict]
  let hop = null
  const where = config => ['hostname', 'user', 'port', 'proxycommand'].map(key => config.get(key) ?? null)
  let through = null
  if (first.has('proxyjump')) {
    if (first.get('proxyjump').includes(',')) refuse(ONE_JUMP)
    try { hop = parseHost(first.get('proxyjump')) } catch (error) { refuse(`The jump host in the SSH configuration of ${host.host} cannot be used. ${error.message}`) }
    const there = `[${first.get('hostname')}]:${first.get('port')}`
    const config = await effective(line(hop, strict, there))
    if (config.has('proxyjump')) refuse(ONE_JUMP)
    through = where(config)
    check(strict, config, hop.host)
    // `ssh` would start the jump host's process without these options, so the plugin writes that command itself.
    const target = '[%h]:%p'
    const known = await way(hop, strict, there, config)
    if (!known.every(option => quoted(option, platform))) refuse(`The proxy command of the jump host ${hop.host} has a character that cannot be passed on, so no connection was started.`)
    const command = [program, ...line(hop, [...strict, ...known], target)]
      .map(part => part === target ? `"${part}"` : quoted(part, platform) ?? refuse(`“${part}” has a character that cannot be used with a jump host.`)).join(' ')
    own.push(`ProxyCommand=${command}`, 'ProxyUseFdpass=no')
    // With a proxy command `ssh` completes the host's name only when it is told to do so always.
    if (completes(first)) own.push('CanonicalizeHostname=always')
  } else own.push(...await way(host, strict, ollama, first))
  const args = line(host, own, ollama)
  const last = await effective(args)
  check(own, last, host.host)
  return { args, host, hop, port: server.port, place: JSON.stringify([where(last), through]) } // where the settings lead
}

const inTerminal = (program, { host, user, port }) => `${program} ${port ? `-p ${port} ` : ''}${user ? `${user}@` : ''}${host}`

// How the host's process ends when the connection through the jump host does. What came before is the jump host's.
const ENDED = /^Connection (?:closed|reset) by UNKNOWN port 65535/

// Why there is no connection, and the command that a person can run in a terminal to see or solve it.
// `refused` says that SSH works and only Ollama's port does not answer.
export function explain(stderr, { host, hop, port }, platform = process.platform) {
  const said = lines(stderr)
  const end = hop ? said.findIndex(line => ENDED.test(line)) : -1
  const text = said.slice(0, end < 0 ? undefined : end).join('\n')
  const who = end < 0 ? host : hop
  const { host: name } = who
  const show = (reason, program = 'ssh') => ({ reason, command: inTerminal(program, who), refused: false })

  if (/^Host key for .* has changed/m.test(text)) return show(`The host key of ${name} has changed. Someone may be posing as it, so ask who runs it before you replace the old key. This command shows where the old key is:`)
  if (/^No .* host key is known for /m.test(text)) return show(`This computer does not know the host key of ${name}. Run this once, compare the fingerprint and accept it:`)
  const denied = /Permission denied \(([^)]*)\)|Too many authentication failures/.exec(text)
  if (denied) {
    const copies = platform !== 'win32' && /password|keyboard-interactive/.test(denied[1])
    return show(`${name} accepted no SSH key of this computer. Make one with ssh-keygen if you have none, or load yours with ssh-add if it has a passphrase. ${copies ? 'This adds your key there:' : `Then add its public part to ~/.ssh/authorized_keys on ${name}:`}`, copies ? 'ssh-copy-id' : 'ssh')
  }
  if (/open failed: administratively prohibited/.test(text)) return show(`${name} does not pass connections on. Its SSH server has to allow it with AllowTcpForwarding.`)
  const unreachable = /^channel \d+: open failed: connect failed: (.*)$/m.exec(text)
  if (unreachable && who === host) return { reason: `SSH works, but nothing listens on port ${port} of ${name}. Start Ollama there.`, command: null, refused: true }
  if (unreachable) return show(`${name} could not reach ${host.host}: ${unreachable[1]}.`)
  const away = /^ssh: (?:connect to host .* port \d+|Could not resolve hostname [^:]*): (.*)$/m.exec(text)
  if (away) return show(`${name} could not be reached: ${away[1]}.`)
  // Behind a jump host the host's process can say this, too, but it names no address.
  if (/^kex_exchange_identification/m.test(text) && (!hop || /^Connection (?:closed|reset) by /m.test(text))) return show(`${name} ended the connection before the login.`)

  // Here the text does not tell which of the two it was, and it can hold a greeting of the jump host.
  const both = `${host.host}${hop ? ` through ${hop.host}` : ''}`
  const reason = /timed out/.test(stderr) ? `The SSH connection to ${both} took too long.` : `The SSH connection to ${both} failed. ${said.slice(-2).join(' ').slice(0, 300)}`.trim()
  return { reason, command: inTerminal('ssh', host), refused: false }
}

const MOST_FILES = 100
const MOST_NAMES = 1000
const MOST_NAME = 255
const MOST_BYTES = 1024 * 1024

// The names that a person gave their hosts. Only files are read, no program is started.
export async function hostSuggestions({ home = homedir() } = {}) {
  const folder = join(home, '.ssh')
  const names = new Set()
  const read = new Set()
  const full = () => read.size >= MOST_FILES || names.size >= MOST_NAMES

  async function add(file) {
    if (read.has(file) || full()) return
    read.add(file)
    const about = await stat(file).catch(() => null)
    if (!about?.isFile() || about.size > MOST_BYTES) return
    for (const line of lines(await readFile(file, 'utf8').catch(() => ''))) {
      const [, word, rest] = /^(host|include)(?:\s+|\s*=\s*)(.*)$/i.exec(line) ?? []
      if (!word) continue
      for (const [, inQuotes, plain] of rest.matchAll(/"([^"]*)"|(\S+)/g)) {
        const value = inQuotes ?? plain
        if (value.startsWith('#')) break
        if (word.toLowerCase() === 'host') {
          if (value.length <= MOST_NAME && names.size < MOST_NAMES && valid(value)) names.add(value) // a pattern is no valid name
        } else if (!full()) {
          // `**` is one `*` for ssh, and goes through all folders here.
          const pattern = resolve(folder, value.replace(/^~(?=[/\\])/, () => home).replace(/\*{2,}/g, '*'))
          for await (const path of glob(process.platform === 'win32' ? pattern.replaceAll('\\', '/') : pattern)) {
            await add(resolve(path))
            if (full()) break
          }
        }
      }
    }
  }

  await add(join(folder, 'config'))
  return [...names]
}

function valid(host) {
  try { return Boolean(parseHost(host)) } catch { return false }
}
