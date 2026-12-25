import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { parseHost, parseServer } from '../worker/servers.mjs'
import { explain, hostSuggestions, sshArguments, sshEnvironment, sshProgram } from '../worker/ssh-command.mjs'
import { startOllama } from './fake-ollama.mjs'
import { fakeSsh, says } from './fake-ssh.mjs'
import { at, configuration, startSshd } from './sshd.mjs'

// Decision P8, written down here once more, so that an option that gets lost is missed.
const STRICT = [
  'ClearAllForwardings=yes', 'StrictHostKeyChecking=yes', 'BatchMode=yes', 'NoHostAuthenticationForLocalhost=no', 'VerifyHostKeyDNS=no',
  'UpdateHostKeys=no', 'CheckHostIP=no', 'ControlMaster=no', 'ControlPath=none', 'PermitLocalCommand=no', 'ForwardAgent=no', 'ForwardX11=no',
  'Tunnel=no', 'RemoteCommand=none', 'AddKeysToAgent=no', 'ConnectionAttempts=1', 'LogLevel=INFO', 'ConnectTimeout=15'
]
const WHERE_KNOWN = ['NoHostAuthenticationForProxyCommand=no', 'GSSAPIKeyExchange=no', 'ForkAfterAuthentication=no']
const NO_JUMP = 'ProxyJump=none'

const server = (host, port = 11434) => parseServer({ kind: 'ssh', host, port })
const nameOf = option => option.slice(0, option.indexOf('='))
const options = args => args.flatMap((arg, i) => args[i - 1] === '-o' ? [arg] : [])
const option = (args, name) => options(args).find(text => nameOf(text) === name)?.slice(name.length + 1)

// `ssh -G` as a function: a configuration per host, where the options on the command line win except over `fixed`.
function client(hosts = {}, known = WHERE_KNOWN) {
  const runs = []
  const run = async (program, args) => {
    runs.push(args)
    const { config, fixed } = typeof hosts === 'function' ? hosts(runs.length) : hosts[args.at(-1)] ?? {}
    const given = Object.fromEntries(options(args).map(text => [nameOf(text).toLowerCase(), text.slice(nameOf(text).length + 1)]))
    const all = { hostname: args.at(-1), port: '22', ...Object.fromEntries(known.map(text => [nameOf(text).toLowerCase(), 'yes'])), ...config, ...given, ...fixed }
    if (given.proxycommand) delete all.proxyjump // the first of the two counts
    return Object.entries(all).filter(([, value]) => value !== 'none').map(([key, value]) => `${key} ${value}\n`).join('')
  }
  return { runs, run }
}

function folder(t) {
  const path = mkdtempSync(join(tmpdir(), 'ollama ssh '))
  t.after(() => rmSync(path, { recursive: true, force: true }))
  return path
}

// Before the first test, because a run can end when all the tests that it knows have ended.
const real = {}
test.after(() => Promise.all(Object.values(real).map(sshd => sshd?.close())))
for (const [name, lines] of Object.entries({ open: [], locked: ['AuthorizedKeysFile none', 'PasswordAuthentication yes'], closed: ['AllowTcpForwarding no'] })) {
  real[name] = await startSshd(lines)
}

// Arguments

test('every fixed option is on the command line, and the connection ends at the loopback address there', async () => {
  const { run, runs } = client()
  const { args, host, hop, port } = await sshArguments({ server: server('alice@gpu-box:2222'), program: 'ssh', run })
  for (const text of [...STRICT, ...WHERE_KNOWN, NO_JUMP]) assert.ok(options(args).includes(text), text)
  assert.deepEqual(args.slice(-8), ['-W', '127.0.0.1:11434', '-l', 'alice', '-p', '2222', '--', 'gpu-box'])
  assert.deepEqual({ host, hop, port }, { host: { host: 'gpu-box', user: 'alice', port: 2222 }, hop: null, port: 11434 })
  assert.equal(option(args, 'ProxyUseFdpass'), undefined)
  // The first question has the fixed options, the target and the destination, the second one is the connection itself.
  const later = [...WHERE_KNOWN, NO_JUMP]
  assert.deepEqual(runs[0], ['-G', ...args.filter((arg, i) => !later.includes(arg) && !later.includes(args[i + 1]))])
  assert.deepEqual(runs[1], ['-G', ...args])
  assert.equal(runs.length, 2)
})

test('what the settings make of a host is taken from the last look at them, which has the arguments of the connection', async () => {
  const place = async (...names) => (await sshArguments({ server: server('gpu-box'), program: 'ssh', run: client(count => ({ config: { hostname: names[count - 1] } })).run })).place
  assert.equal(await place('one', 'one'), await place('two', 'one'))
  assert.notEqual(await place('one', 'one'), await place('one', 'two'))
})

test('an option that this client does not know is left out', async () => {
  const { run } = client({}, ['GSSAPIKeyExchange=no'])
  const { args } = await sshArguments({ server: server('gpu-box'), program: 'ssh', run })
  assert.deepEqual(options(args), [...STRICT, 'GSSAPIKeyExchange=no', NO_JUMP])
})

test('no connection starts when one option does not take effect', async () => {
  for (const text of [...STRICT, ...WHERE_KNOWN]) {
    const fixed = { [nameOf(text).toLowerCase()]: text.endsWith('=no') ? 'yes' : 'other' }
    await assert.rejects(sshArguments({ server: server('gpu-box'), program: 'ssh', run: client({ 'gpu-box': { fixed } }).run }), { kind: 'ssh', message: new RegExp(`${nameOf(text)} for gpu-box`) })
    const hosts = { 'gpu-box': { config: { proxyjump: 'hop' } }, hop: { fixed } }
    await assert.rejects(sshArguments({ server: server('gpu-box'), program: 'ssh', run: client(hosts).run }), { kind: 'ssh', message: new RegExp(`${nameOf(text)} for hop`) })
  }
})

test('yes and true, no and false mean the same', async () => {
  const words = { stricthostkeychecking: 'true', controlmaster: 'false', tunnel: 'false', verifyhostkeydns: 'false', updatehostkeys: 'false', addkeystoagent: 'false' }
  await sshArguments({ server: server('gpu-box'), program: 'ssh', run: client({ 'gpu-box': { fixed: words } }).run })
})

test('a host that looks like an option never reaches a process', async () => {
  assert.throws(() => server('-oProxyCommand=x'), /only contain|start with/)
  const { run, runs } = client({ 'gpu-box': { config: { proxyjump: '-oProxyCommand=x' } } })
  await assert.rejects(sshArguments({ server: server('gpu-box'), program: 'ssh', run }), { kind: 'ssh', message: /jump host in the SSH configuration of gpu-box cannot be used/ })
  assert.equal(runs.length, 1)
})

test('on Windows a host or user with a % starts nothing, because cmd.exe would put a variable in its place, and an IPv6 zone is kept', async () => {
  const start = (sshHost, platform, sshUser) => {
    const { run, runs } = client({ [sshHost]: { config: { proxyjump: 'hop' } } })
    return { runs, done: sshArguments({ server: { ...server('gpu-box'), sshHost, sshUser }, program: 'ssh', platform, run }) }
  }
  for (const [host, user] of [['a%USERNAME%.example'], ['100%'], ['gpu-box', '%USERNAME%']]) {
    const { runs, done } = start(host, 'win32', user)
    await assert.rejects(done, { kind: 'ssh', message: 'Windows can read the “%” in the host or user name as a variable, so no connection was started.' })
    assert.equal(runs.length, 0)
    await start(host, 'linux', user).done
  }
  await start('fe80::1%en0', 'win32').done
})

// Jump hosts

test('a jump host gets a command with the same options, and every part of it in quotes', async () => {
  const hosts = { 'gpu-box': { config: { proxyjump: 'bob@[::1]:2200', hostname: '10.0.0.5', port: '23', proxyusefdpass: 'yes' } } }
  const { run, runs } = client(hosts)
  const { args, hop } = await sshArguments({ server: server('gpu-box'), program: '/opt/my ssh/100%/ssh', configFile: '/home/me/my config', platform: 'linux', run })
  assert.deepEqual(hop, { host: '::1', user: 'bob', port: 2200 })
  const parts = option(args, 'ProxyCommand').split('" "').map(part => part.replace(/^"|"$/g, ''))
  assert.deepEqual(parts, ['/opt/my ssh/100%%/ssh', '-F', '/home/me/my config', ...[...STRICT, ...WHERE_KNOWN, NO_JUMP].flatMap(text => ['-o', text]), '-W', '[%h]:%p', '-l', 'bob', '-p', '2200', '--', '::1'])
  assert.equal(option(args, 'ProxyUseFdpass'), 'no')
  assert.equal(option(args, 'ProxyJump'), undefined)
  // The jump host is asked about with the address that %h and %p stand for.
  assert.deepEqual(runs[1].slice(runs[1].indexOf('-W'), runs[1].indexOf('-W') + 2), ['-W', '[10.0.0.5]:23'])
  assert.deepEqual(runs[2], ['-G', ...args])
})

test('on Windows paths keep their backslashes', async () => {
  const { run } = client({ 'gpu-box': { config: { proxyjump: 'hop' } } })
  const { args } = await sshArguments({ server: server('gpu-box'), program: 'C:\\Program Files\\OpenSSH\\ssh.exe', configFile: 'C:\\Users\\A B\\config', platform: 'win32', run })
  assert.ok(option(args, 'ProxyCommand').startsWith('"C:\\Program Files\\OpenSSH\\ssh.exe" "-F" "C:\\Users\\A B\\config" "-o" '))
})

test('a path that a shell would read differently is refused', async () => {
  const { run } = client({ 'gpu-box': { config: { proxyjump: 'hop' } } })
  const start = (program, platform) => sshArguments({ server: server('gpu-box'), program, platform, run })
  for (const program of ['/a"b', '/a$b', '/a`b']) assert.ok(option((await start(program, 'darwin')).args, 'ProxyCommand').startsWith(`'${program}' `))
  assert.ok(option((await start(`/a$b'c`, 'darwin')).args, 'ProxyCommand').startsWith(`'/a$b'"'"'c' `))
  for (const program of ['/a\\b', '/a!b', '/a\nb']) await assert.rejects(start(program, 'darwin'), { kind: 'ssh', message: /cannot be used with a jump host/ })
  for (const program of ['C:\\a"&b', 'C:\\a\\', 'C:\\a\nb']) await assert.rejects(start(program, 'win32'), { kind: 'ssh', message: /cannot be used with a jump host/ })
  await start('C:\\a$b!', 'win32')
})

test('two jump hosts are refused, also when one is behind the other', async () => {
  for (const hosts of [
    { 'gpu-box': { config: { proxyjump: 'one,two' } } },
    { 'gpu-box': { config: { proxyjump: 'one' } }, one: { config: { proxyjump: 'two' } } }
  ]) await assert.rejects(sshArguments({ server: server('gpu-box'), program: 'ssh', run: client(hosts).run }), { kind: 'ssh', message: 'Only one jump host is supported.' })
})

test("a person's own proxy command stays, and no jump host can take its place", async () => {
  const { run } = client({ 'gpu-box': { config: { proxycommand: 'nc %h %p', proxyusefdpass: 'yes' } } })
  const { args } = await sshArguments({ server: server('gpu-box'), program: 'ssh', run })
  assert.equal(option(args, 'ProxyCommand'), 'nc %h %p')
  assert.equal(option(args, 'ProxyUseFdpass'), undefined)
  assert.equal(option(args, 'ProxyJump'), undefined, 'it would replace the command')
  const behind = client({ 'gpu-box': { config: { proxyjump: 'hop' } }, hop: { config: { proxycommand: 'nc %h %p' } } })
  const { args: jump } = await sshArguments({ server: server('gpu-box'), program: 'ssh', run: behind.run })
  assert.match(option(jump, 'ProxyCommand'), / "-o" "ProxyCommand=nc %%h %%p" /)
  assert.doesNotMatch(option(jump, 'ProxyCommand'), /ProxyJump/)
})

test('a proxy command of the jump host is named with its quotes, or nothing starts', async () => {
  const jump = async (proxycommand, platform) => {
    const { run } = client({ 'gpu-box': { config: { proxyjump: 'hop' } }, hop: { config: { proxycommand } } })
    return option((await sshArguments({ server: server('gpu-box'), program: 'ssh', platform, run })).args, 'ProxyCommand')
  }
  assert.match(await jump('sh -c "nc $X %h %p"', 'linux'), / "-o" 'ProxyCommand=sh -c "nc \$X %%h %%p"' /)
  assert.match(await jump("sh -c 'nc %h %p'", 'linux'), / "-o" "ProxyCommand=sh -c 'nc %%h %%p'" /)
  const both = `sh -c "nc '%h' $X %p"`
  const command = await jump(both, 'linux')
  if (process.platform !== 'win32') assert.ok(execFileSync('/bin/sh', ['-c', command.replace(/^"ssh"/, '/bin/echo').replaceAll('%%', '%')], { encoding: 'utf8', timeout: 60_000 }).includes(` ProxyCommand=${both} `))
  assert.ok((await jump('"C:\\my tools\\nc.exe" %h %p', 'win32')).includes(' "ProxyCommand=\\"C:\\my tools\\nc.exe\\" %%h %%p" '))
  for (const [command, platform] of [['nc %h %p \\', 'linux'], ['"C:\\nc.exe" %h %p & more', 'win32']]) await assert.rejects(jump(command, platform), /proxy command of the jump host hop .*no connection was started/)
})

test('a configuration that changes while the way there is found out starts nothing', async () => {
  const { run } = client(look => ({ config: { canonicalizehostname: 'yes', proxycommand: 'nc %h %p' }, fixed: { user: `user${look}` } }))
  await assert.rejects(sshArguments({ server: server('gpu-box'), program: 'ssh', run }), { kind: 'ssh', message: 'The SSH configuration of gpu-box changed while it was read, so no connection was started.' })
})

test('a jump host that a condition brings in between two looks is not used', async () => {
  const { run } = client(look => ({ fixed: look === 1 ? {} : { proxyjump: 'loose' } }))
  await assert.rejects(sshArguments({ server: server('gpu-box'), program: 'ssh', run }), { kind: 'ssh', message: 'The SSH client does not keep to ProxyJump for gpu-box, so no connection was started.' })
})

test('a host whose name the configuration completes keeps that behind a jump host', async () => {
  const named = value => sshArguments({ server: server('gpu-box'), program: 'ssh', run: client({ 'gpu-box': { config: { proxyjump: 'hop', canonicalizehostname: value } } }).run })
  assert.equal(option((await named('true')).args, 'CanonicalizeHostname'), 'always')
  for (const value of ['false', 'always']) assert.equal(option((await named(value)).args, 'CanonicalizeHostname'), undefined)
})

test('all questions about one connection have one time limit', async t => {
  const ssh = fakeSsh({ hosts: { 'gpu-box': { slow: 700, config: { proxyjump: 'hop' } }, hop: { slow: 700 } } })
  t.after(ssh.remove)
  await assert.rejects(sshArguments({ server: server('gpu-box'), program: ssh.program, signal: AbortSignal.timeout(1300) }), { kind: 'ssh', message: 'The SSH client took too long to read its configuration.' })
  assert.ok(ssh.runs().length < 3)
})

// The SSH client of this system

// A program that ran out of its time has said nothing, so that is never taken for its "no".
const late = error => { if (error.code === 'ETIMEDOUT') throw error }
const found = (() => { try { execFileSync(sshProgram(), ['-V'], { stdio: 'ignore', timeout: 60_000 }); return true } catch (error) { late(error); return false } })()
const withClient = found || process.env.GITHUB_ACTIONS ? test : name => test(`${name} (not executed: no ssh on this system)`, { skip: true })

const OPPOSITE = {
  ClearAllForwardings: 'no', StrictHostKeyChecking: 'accept-new', BatchMode: 'no', NoHostAuthenticationForLocalhost: 'yes', VerifyHostKeyDNS: 'yes',
  UpdateHostKeys: 'yes', CheckHostIP: 'yes', ControlMaster: 'auto', ControlPath: '/tmp/x-%h', PermitLocalCommand: 'yes', ForwardAgent: 'yes', ForwardX11: 'yes',
  Tunnel: 'yes', RemoteCommand: 'echo x', AddKeysToAgent: 'yes', ConnectionAttempts: '5', LogLevel: 'QUIET', ConnectTimeout: '99',
  NoHostAuthenticationForProxyCommand: 'yes', GSSAPIKeyExchange: 'yes', ForkAfterAuthentication: 'yes'
}

withClient('on Windows the client that is used is the one of the system', t => {
  const { error, stderr } = spawnSync(sshProgram(), ['-V'], { encoding: 'utf8', timeout: 60_000 })
  assert.ifError(error)
  t.diagnostic(`${sshProgram()}: ${stderr.trim()}`)
  // Git brings another one, which comes first in the shell of a workflow.
  if (process.platform === 'win32') assert.match(sshProgram(), /\\System32\\OpenSSH\\ssh\.exe$/)
})

withClient('the real client keeps to every option against a configuration that says the opposite', async t => {
  const plain = configuration(join(folder(t), 'my config'), { 'Host nothing': {} })
  const { args: used } = await sshArguments({ server: server('gpu-box'), configFile: plain })
  const known = WHERE_KNOWN.filter(text => { try { return execFileSync(sshProgram(), ['-G', '-F', plain, '-o', text, '--', 'x'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 60_000 }).includes(`${nameOf(text).toLowerCase()} `) } catch (error) { late(error); return false } })
  assert.deepEqual(options(used).filter(text => WHERE_KNOWN.includes(text)), known)
  const all = Object.fromEntries([...STRICT, ...known].map(text => [nameOf(text), OPPOSITE[nameOf(text)]]))
  const keeps = (text, where) => {
    const now = new Map(text.split(/\r?\n/).map(line => [line.split(' ')[0], line.slice(line.indexOf(' ') + 1)]))
    for (const name of Object.keys(all)) {
      const wanted = [...STRICT, ...WHERE_KNOWN].find(text => nameOf(text) === name).slice(name.length + 1)
      const value = now.get(name.toLowerCase()) ?? 'none'
      assert.equal({ true: 'yes', false: 'no' }[value] ?? value, wanted, `${name} ${where}`)
    }
  }
  const configFile = configuration(join(folder(t), 'my config'), { 'Host gpu-box': { ProxyJump: 'hop', ProxyUseFdpass: 'yes' }, 'Host *': all })
  // It takes the opposite when nothing stands against it, so the test is about something.
  const loose = execFileSync(sshProgram(), ['-G', '-F', configFile, '--', 'other'], { encoding: 'utf8', timeout: 60_000 })
  assert.match(loose, /^stricthostkeychecking accept-new$/m)
  assert.match(loose, /^batchmode no$/m)

  const { args, hop } = await sshArguments({ server: server('gpu-box'), configFile })
  assert.equal(hop.host, 'hop')
  const effective = execFileSync(sshProgram(), ['-G', ...args], { encoding: 'utf8', timeout: 60_000 })
  assert.match(effective, /^proxyusefdpass no$/m)
  assert.doesNotMatch(effective, /^proxyjump/m)
  keeps(effective, 'on the host')
  // The command for the jump host, run by the shell that ssh gives it to, only that it tells what it would do.
  const command = option(args, 'ProxyCommand').replace('" ', '" -G ').replaceAll('%h', '10.0.0.5').replaceAll('%p', '22').replaceAll('%%', '%')
  keeps(execFileSync(command, { shell: true, encoding: 'utf8', timeout: 60_000 }), 'on the jump host')
})

withClient("a proxy command is named, and the host's name is still completed as the configuration says", async t => {
  const file = configuration(join(folder(t), 'config'), {
    'Host *': { CanonicalizeHostname: 'yes', CanonicalDomains: 'localhost' },
    'Match canonical host late.localhost': { ProxyCommand: 'nc -x "a b" %h %p', User: 'late' },
    'Host early': { ProxyCommand: 'nc %h %p' },
    'Match canonical host early.localhost': { User: 'late' }
  })
  const look = args => execFileSync(sshProgram(), ['-G', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 60_000 })
  for (const name of ['late', 'early']) {
    const before = look(['-F', file, '--', name])
    if (name === 'late' && !/^user late/m.test(before)) return t.diagnostic('not executed: this system does not know late.localhost')
    const { args } = await sshArguments({ server: server(name), configFile: file })
    const after = look(args)
    for (const key of ['hostname', 'user', 'proxycommand']) assert.equal(new RegExp(`^${key} .*$`, 'm').exec(after)[0], new RegExp(`^${key} .*$`, 'm').exec(before)[0], name)
    assert.equal(option(args, 'ProxyCommand'), /^proxycommand (.*?)\r?$/m.exec(before)[1])
  }
})

withClient('a proxy command of the jump host with quotes is started as it is written', async t => {
  const windows = process.platform === 'win32'
  const at = folder(t), show = join(at, 'show it.cjs'), told = join(at, 'told')
  writeFileSync(show, `require('fs').writeFileSync(${JSON.stringify(told)}, JSON.stringify(process.argv.slice(2)))`)
  const own = `"${process.execPath}" "${show}" ${windows ? '"a b"' : `"a 'b' c" '$HOME'`} %h %p`
  const configFile = configuration(join(at, 'config'), { 'Host gpu-box': { ProxyJump: 'hop' }, 'Host hop': { HostName: '10.0.0.5', ProxyCommand: own } })
  const { args } = await sshArguments({ server: server('gpu-box'), configFile })
  const { stderr } = spawnSync(sshProgram(), args, { env: sshEnvironment(), encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'], timeout: 20_000, windowsHide: true })
  assert.ok(existsSync(told), stderr)
  assert.deepEqual(JSON.parse(readFileSync(told, 'utf8')), [...windows ? ['a b'] : ["a 'b' c", '$HOME'], '10.0.0.5', '22'])
})

withClient('several jump hosts are found where the configuration hides them', async t => {
  const file = join(folder(t), 'config')
  const hidden = [
    { 'Match host gpu-box sessiontype none': { ProxyJump: 'one,two' } },
    { 'Host gpu-box': { ProxyJump: 'one' }, 'Match host one sessiontype none': { ProxyJump: 'two' } }
  ]
  // OpenSSH knows this condition since 9.9, and an older one refuses the whole file.
  let knows = true
  try { execFileSync(sshProgram(), ['-G', '-F', configuration(file, hidden[0]), '--', 'gpu-box'], { stdio: 'ignore', timeout: 60_000 }) } catch (error) { late(error); knows = false }
  t.diagnostic(`conditions on the session: ${knows ? 'tried' : 'not executed, unknown to this client'}`)
  for (const blocks of [
    { 'Host gpu-box': { ProxyJump: 'one,two' } },
    { 'Host gpu-box': { ProxyJump: 'one' }, 'Host one': { ProxyJump: 'two' } },
    ...knows ? hidden : []
  ]) await assert.rejects(sshArguments({ server: server('gpu-box'), configFile: configuration(file, blocks) }), { kind: 'ssh', message: 'Only one jump host is supported.' })
})

withClient('a configuration that cannot be read is named as the reason', async t => {
  const configFile = configuration(join(folder(t), 'config'), { 'Host gpu-box': { NoSuchThing: 'yes' } })
  await assert.rejects(sshArguments({ server: server('gpu-box'), configFile }), { kind: 'ssh', message: /could not read its configuration\. .*line 2: Bad configuration option: nosuchthing/i })
})

test('a missing client is named as the reason', async t => {
  await assert.rejects(sshArguments({ server: server('gpu-box'), program: join(folder(t), 'nothing') }), { kind: 'ssh', message: 'No SSH client was found on this computer.' })
})

test('the client is asked without a way to put a question', async t => {
  const ssh = fakeSsh()
  t.after(ssh.remove)
  const { args } = await sshArguments({ server: server('alice@gpu-box'), program: ssh.program })
  assert.equal(ssh.runs().length, 2)
  assert.deepEqual(ssh.runs()[1].args, ['-G', ...args])
  assert.ok(ssh.runs().every(run => run.askpass === 'never'))
})

test('Windows takes its own client where there is one', t => {
  const root = folder(t)
  assert.equal(sshProgram({ platform: 'win32', env: { SystemRoot: root } }), 'ssh')
  const program = `${root}\\System32\\OpenSSH\\ssh.exe`
  if (process.platform === 'win32') mkdirSync(join(root, 'System32', 'OpenSSH'), { recursive: true })
  writeFileSync(program, '')
  t.after(() => rmSync(program, { force: true })) // on other systems this is a file next to the folder
  assert.equal(sshProgram({ platform: 'win32', env: { SystemRoot: root } }), program)
  assert.equal(sshProgram({ platform: 'linux', env: { SystemRoot: root } }), 'ssh')
})

// A real sshd

const withSshd = found && real.open ? test : (name, run) => test(`${name} (not executed: no sshd on this system)`, { skip: true }, run)

// One request over the input and output of the SSH process, as the plugin's agent does it.
async function request(target, { configFile, env } = {}) {
  const { args, host, hop } = await sshArguments({ server: target, configFile })
  const child = spawn(sshProgram(), args, { detached: true, env: { ...sshEnvironment(), ...env } })
  let answer = '', stderr = ''
  child.stdout.on('data', data => { answer += data })
  child.stderr.on('data', data => { stderr += data })
  child.stdin.on('error', () => {})
  child.stdin.write('GET /api/version HTTP/1.1\r\nHost: ollama\r\nConnection: close\r\n\r\n')
  const code = await new Promise(resolve => child.once('close', resolve))
  return { answer, code, stderr, ...stderr && explain(stderr, { host, hop }) }
}

async function ollama(t) {
  const fake = await startOllama({ version: '0.40.25' })
  t.after(fake.close)
  return Number(new URL(fake.url).port)
}

withSshd('a request reaches the port on the host, directly and through a jump host under each shell', async t => {
  const port = await ollama(t)
  const configFile = configuration(join(folder(t), 'my config'), { 'Host box': at(real.open), 'Host far': at(real.open, { ProxyJump: 'box' }) })
  assert.match((await request(server('box', port), { configFile })).answer, /0\.40\.25/)
  for (const SHELL of ['/bin/sh', '/bin/zsh'].filter(existsSync)) assert.match((await request(server('far', port), { configFile, env: { SHELL } })).answer, /0\.40\.25/, SHELL)
})

withSshd('an unknown or a changed key is refused, for the host and for the jump host, and nothing is learned', async t => {
  const port = await ollama(t)
  const path = folder(t)
  const files = { empty: '', wrong: `[127.0.0.1]:${real.open.port} ${readFileSync(`${real.open.key}.pub`)}` }
  for (const [name, text] of Object.entries(files)) writeFileSync(join(path, name), text)
  const known = name => at(real.open, { UserKnownHostsFile: `"${join(path, name)}"` })
  const configFile = configuration(join(path, 'config'), {
    'Host good': at(real.open), 'Host new': known('empty'), 'Host other': known('wrong'),
    'Host via-new': at(real.open, { ProxyJump: 'new' }), 'Host via-other': at(real.open, { ProxyJump: 'other' }),
    'Host new-via': { ...known('empty'), ProxyJump: 'good' }, 'Host other-via': { ...known('wrong'), ProxyJump: 'good' }
  })
  for (const [target, reason, named] of [
    ['new', /does not know the host key of new\./, 'new'], ['other', /host key of other has changed/, 'other'],
    ['via-new', /does not know the host key of new\./, 'new'], ['via-other', /host key of other has changed/, 'other'],
    ['new-via', /does not know the host key of new-via/, 'new-via'], ['other-via', /host key of other-via has changed/, 'other-via']
  ]) {
    const got = await request(server(target, port), { configFile })
    assert.equal(got.answer, '', target)
    assert.match(got.reason, reason)
    assert.equal(got.command, `ssh ${named}`)
  }
  for (const [name, text] of Object.entries(files)) assert.equal(readFileSync(join(path, name), 'utf8'), text)
})

withSshd('a login that needs a password ends without a question', async t => {
  const configFile = configuration(join(folder(t), 'config'), { 'Host locked': at(real.locked), 'Host behind': at(real.open, { ProxyJump: 'locked' }) })
  for (const target of ['locked', 'behind']) {
    const started = Date.now()
    const got = await request(server(target), { configFile })
    assert.ok(Date.now() - started < 20_000)
    assert.match(got.reason, /^locked accepted no SSH key/)
    assert.equal(got.command, 'ssh-copy-id locked')
  }
})

withSshd('a forward and a shared connection in the configuration change nothing', async t => {
  const port = await ollama(t)
  const taken = createServer().listen(0, '127.0.0.1')
  await new Promise(resolve => taken.once('listening', resolve))
  t.after(() => taken.close())
  const path = folder(t)
  const socket = join(path, 'shared')
  const configFile = configuration(join(path, 'config'), {
    'Host box': at(real.open, { ControlMaster: 'auto', ControlPath: `"${socket}"`, LocalForward: `127.0.0.1:${taken.address().port} 127.0.0.1:${port}`, ExitOnForwardFailure: 'yes', ClearAllForwardings: 'no' })
  })
  const got = await request(server('box', port), { configFile })
  assert.match(got.answer, /0\.40\.25/)
  assert.equal(got.stderr, '')
  assert.equal(existsSync(socket), false)

  // The person's own shared connection is there now, and stays theirs.
  const own = spawn(sshProgram(), ['-F', configFile, '-o', 'ClearAllForwardings=yes', '-N', '--', 'box'], { stdio: 'ignore' })
  t.after(() => own.kill())
  for (let i = 0; !existsSync(socket); i++) {
    assert.ok(i < 250 && own.exitCode === null, 'the shared connection did not open')
    await wait(20)
  }
  const logins = () => real.open.log().match(/Accepted publickey/g).length
  const before = logins()
  assert.match((await request(server('box', port), { configFile })).answer, /0\.40\.25/)
  assert.equal(logins(), before + 1)
})

withSshd('a host that forbids forwarding and a jump host that cannot go on are named', async t => {
  const configFile = configuration(join(folder(t), 'config'), {
    'Host closed': at(real.closed), 'Host open': at(real.open), 'Host behind': at(real.open, { ProxyJump: 'closed' }), 'Host gone': at(real.open, { Port: '1', ProxyJump: 'open' })
  })
  for (const [target, reason, command] of [
    ['closed', /^closed does not pass connections on/, 'ssh closed'], ['behind', /^closed does not pass connections on/, 'ssh closed'], ['gone', /^open could not reach gone: Connection refused\.$/, 'ssh open']
  ]) {
    const got = await request(server(target), { configFile })
    assert.match(got.reason, reason)
    assert.equal(got.command, command)
  }
})

// Reasons

test('each failure names its host, or the jump host, and gives a command', () => {
  const box = { host: 'gpu-box', user: 'alice', port: 2222 }
  const hop = { host: 'hop', user: undefined, port: undefined }
  for (const [kind, reason] of [['unknown', /does not know the host key of (\S+)\./], ['changed', /The host key of (\S+) has changed/], ['denied', /^(\S+) accepted no SSH key/], ['unreachable', /^(\S+) could not be reached: Connection refused\.$/], ['forbidden', /^(\S+) does not pass connections on/]]) {
    const program = kind === 'denied' ? 'ssh-copy-id' : 'ssh'
    const direct = explain(says(kind, 'x'), { host: box, hop: null }, 'linux')
    assert.equal(reason.exec(direct.reason)?.[1], 'gpu-box')
    assert.equal(direct.command, `${program} -p 2222 alice@gpu-box`)
    const jump = explain(says(kind, 'x', true), { host: box, hop }, 'linux')
    assert.equal(reason.exec(jump.reason)?.[1], 'hop')
    assert.equal(jump.command, `${program} hop`)
    const behind = explain(says(kind, 'x'), { host: box, hop }, 'linux')
    assert.equal(reason.exec(behind.reason)?.[1], 'gpu-box')
  }
  assert.equal(explain(says('denied', 'x'), { host: box, hop: null }, 'win32').command, 'ssh -p 2222 alice@gpu-box')
  assert.equal(explain('a@b: Permission denied (publickey).', { host: box, hop: null }, 'linux').command, 'ssh -p 2222 alice@gpu-box')
  assert.equal(explain('', { host: box, hop: null }).reason, 'The SSH connection to gpu-box failed.')
})

test('what the real client writes when a connection breaks off is read right', () => {
  const host = { host: 'gpu-box' }, hop = { host: 'hop' }
  const outer = 'Connection closed by UNKNOWN port 65535'
  const greeting = 'Welcome. Authorized use only.'
  const tooMany = from => [`Received disconnect from ${from}:2: Too many authentication failures`, `Disconnected from ${from}`]
  const stalled = place => ['Connection timed out during banner exchange', `Connection to ${place} timed out`]
  for (const [text, about, reason, command] of [
    [['kex_exchange_identification: read: Connection reset by peer', 'Connection reset by 10.0.0.1 port 22', outer], { host, hop }, 'hop ended the connection before the login.', 'ssh hop'],
    [['kex_exchange_identification: read: Connection reset by peer', 'Connection reset by 10.0.0.1 port 22'], { host, hop: null }, 'gpu-box ended the connection before the login.', 'ssh gpu-box'],
    [[outer], { host, hop }, `The SSH connection to gpu-box through hop failed. ${outer}`, 'ssh gpu-box'],
    [['kex_exchange_identification: Connection closed by remote host', outer], { host, hop }, `The SSH connection to gpu-box through hop failed. kex_exchange_identification: Connection closed by remote host ${outer}`, 'ssh gpu-box'], // before 10
    [[greeting, outer], { host, hop }, `The SSH connection to gpu-box through hop failed. ${greeting} ${outer}`, 'ssh gpu-box'],
    [stalled('UNKNOWN port 65535'), { host, hop }, 'The SSH connection to gpu-box through hop took too long.', 'ssh gpu-box'],
    [[greeting, ...stalled('UNKNOWN port 65535')], { host, hop }, 'The SSH connection to gpu-box through hop took too long.', 'ssh gpu-box'],
    [stalled('10.0.0.1 port 22'), { host, hop: null }, 'The SSH connection to gpu-box took too long.', 'ssh gpu-box'],
    [tooMany('UNKNOWN port 65535'), { host, hop }, /^gpu-box accepted no SSH key/, 'ssh gpu-box'],
    [[...tooMany('10.0.0.1 port 22'), outer], { host, hop }, /^hop accepted no SSH key/, 'ssh hop']
  ]) {
    const got = explain(text.join('\r\n'), about, 'linux')
    if (typeof reason === 'string') assert.equal(got.reason, reason)
    else assert.match(got.reason, reason)
    assert.deepEqual([got.command, got.refused], [command, false])
  }
  for (const jump of [null, hop]) {
    assert.deepEqual(explain(says('refused', 'x'), { host, hop: jump, port: 11434 }), { reason: 'SSH works, but nothing listens on port 11434 of gpu-box. Start Ollama there.', command: null, refused: true })
  }
  assert.equal(explain(says('refused', 'x', true), { host, hop, port: 11434 }).refused, false)
})

// Suggestions

test('host names are read from the configuration and the files it includes', async t => {
  const home = folder(t)
  const ssh = join(home, '.ssh')
  mkdirSync(join(ssh, 'more'), { recursive: true })
  writeFileSync(join(ssh, 'config'), 'Include more/*.conf\ninclude ~/extra\n# Host no\nHost gpu-box "second box" third *.lan !not we?ird a;b # Host x\n  HostName 10.0.0.5\nHOST = fourth\nMatch host fifth\nInclude config\n')
  writeFileSync(join(ssh, 'more', 'a.conf'), 'Host inner\n')
  writeFileSync(join(ssh, 'more', 'b.txt'), 'Host unread\n')
  writeFileSync(join(home, 'extra'), 'Host extra\r\n  User me\r\n')
  assert.deepEqual(await hostSuggestions({ home }), ['inner', 'extra', 'gpu-box', 'third', 'fourth'])
  assert.deepEqual(await hostSuggestions({ home: join(home, 'nobody') }), [])
})

test('a configuration of any size gives an answer of a bounded size, and soon', async t => {
  const home = folder(t)
  const ssh = join(home, '.ssh')
  const write = (name, text) => { mkdirSync(join(ssh, name, '..'), { recursive: true }); writeFileSync(join(ssh, name), text) }
  write('config', `Host first ${'x'.repeat(300)}\nInclude many\n`)
  write('many', Array.from({ length: 12_000 }, (_, i) => `Host h${i}\n`).join(''))
  const names = await hostSuggestions({ home })
  assert.deepEqual([names.length, names[0], names[1]], [1000, 'first', 'h0'])

  // Every file counts, also one that is no configuration, and after the last one nothing is looked for any more.
  write('config', 'Include files/*\nInclude late\nHost own\n')
  for (let i = 0; i < 150; i++) write(`files/${i}`, `Host f${i}\n`)
  write('late', 'Host late\n')
  const some = await hostSuggestions({ home })
  assert.ok(some.length === 100 && some.includes('own') && !some.includes('late'), String(some.length))

})

test('two stars are one for ssh, so no folder below is searched', async t => {
  const home = folder(t)
  const deep = join(home, '.ssh', 'deep', 'er')
  mkdirSync(deep, { recursive: true })
  writeFileSync(join(home, '.ssh', 'config'), 'Include **\nHost own\n')
  writeFileSync(join(deep, 'x'), 'Host deeper\n')
  assert.deepEqual(await hostSuggestions({ home }), ['own'])
})

test('a folder that cannot be read is passed over', { skip: process.platform === 'win32' || process.getuid() === 0 }, async t => {
  const home = folder(t)
  const closed = join(home, '.ssh', 'closed')
  mkdirSync(closed, { recursive: true })
  writeFileSync(join(home, '.ssh', 'config'), 'Include closed/*\nHost open\n')
  chmodSync(closed, 0)
  const names = await hostSuggestions({ home }).finally(() => chmodSync(closed, 0o700))
  assert.deepEqual(names, ['open'])
})

test('no command for a terminal has a character that a shell reads', () => {
  for (const host of ['a[b]@gpu-box', 'a]@gpu-box']) assert.throws(() => parseHost(host), { field: 'host' })
  assert.deepEqual(parseHost('me@[fe80::1%en0]:22'), { host: 'fe80::1%en0', user: 'me', port: 22 })
})
