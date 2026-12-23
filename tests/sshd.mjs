// An sshd of the test's own on 127.0.0.1, with its own keys. It never touches the person's ~/.ssh.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { connect, createServer } from 'node:net'
import { tmpdir, userInfo } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

const PROGRAM = ['/usr/sbin/sshd', '/usr/bin/sshd'].find(existsSync)

const freePort = () => new Promise(resolve => {
  const server = createServer().listen(0, '127.0.0.1', () => {
    const { port } = server.address()
    server.close(() => resolve(port))
  })
})

const answers = port => new Promise(resolve => {
  const socket = connect(port, '127.0.0.1').once('data', () => { socket.destroy(); resolve(true) }).once('error', () => resolve(false))
})

// `lines` are put before the settings below, so they win over them.
export async function startSshd(lines = []) {
  if (!PROGRAM) return null
  const folder = mkdtempSync(join(tmpdir(), 'ollama-sshd-'))
  const at = name => join(folder, name)
  for (const name of ['host', 'key']) execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'test', '-f', at(name)], { timeout: 60_000 })
  const port = await freePort()
  writeFileSync(at('authorized'), readFileSync(at('key.pub')))
  writeFileSync(at('known'), `[127.0.0.1]:${port} ${readFileSync(at('host.pub'))}`)
  writeFileSync(at('config'), [...lines,
    `Port ${port}`, 'ListenAddress 127.0.0.1', `HostKey ${at('host')}`, `AuthorizedKeysFile ${at('authorized')}`, 'PidFile none',
    'StrictModes no', 'UsePAM no', 'PasswordAuthentication no', 'KbdInteractiveAuthentication no', 'AllowUsers *', ''].join('\n'))
  const server = spawn(PROGRAM, ['-D', '-e', '-f', at('config')], { stdio: ['ignore', 'ignore', 'pipe'] })
  const stop = () => server.kill()
  process.on('exit', stop) // also when the tests are ended by force
  let log = ''
  server.stderr.on('data', data => { log += data })
  const ended = new Promise(resolve => server.once('close', resolve))
  const close = async () => {
    stop()
    await ended
    process.off('exit', stop)
    rmSync(folder, { recursive: true, force: true })
  }
  for (let i = 0; !await answers(port); i++) {
    if (i > 100 || server.exitCode !== null) {
      await close()
      throw new Error(`sshd did not start: ${log}`)
    }
    await wait(50)
  }
  return {
    port, user: userInfo().username, key: at('key'), knownHosts: at('known'), folder, log: () => log, close
  }
}

// A configuration of the client, `{ 'Host name': { Key: value } }`.
export const configuration = (path, blocks) => {
  writeFileSync(path, Object.entries(blocks).map(([head, lines]) => `${head}\n${Object.entries(lines).map(([key, value]) => `  ${key} ${value}\n`).join('')}`).join(''))
  return path
}

// The keys to such an sshd, for a person whose configuration is as loose as it can be.
const LOOSE = { StrictHostKeyChecking: 'accept-new', NoHostAuthenticationForLocalhost: 'yes', VerifyHostKeyDNS: 'yes', CheckHostIP: 'yes', BatchMode: 'no' }
export const at = (sshd, more) => ({ HostName: '127.0.0.1', Port: sshd.port, User: sshd.user, IdentityFile: `"${sshd.key}"`, IdentitiesOnly: 'yes', UserKnownHostsFile: `"${sshd.knownHosts}"`, ...LOOSE, ...more })
