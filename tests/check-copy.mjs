// For trying the plugin in a real Orca without touching the person's Ollama, SSH settings or saved servers.
//   node tests/check-copy.mjs           makes a copy in tests/out/check-plugin, with an id and so a storage of its own
//   node tests/check-copy.mjs --serve   makes it, and plays its servers until Ctrl-C
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { startOllama, model } from './fake-ollama.mjs'
import { at, configuration, startSshd } from './sshd.mjs'

const from = name => fileURLToPath(new URL(`../${name}`, import.meta.url))
const out = from('tests/out/check-plugin')
const home = from('tests/out/check-home') // instead of the person's own, for the SSH configuration
const sshConfig = `${home}/.ssh/config`

const server = createServer().listen(0, '127.0.0.1')
await new Promise(resolve => server.once('listening', resolve))
const { port } = server.address()
await new Promise(resolve => server.close(resolve))

for (const folder of [out, home]) rmSync(folder, { recursive: true, force: true })
for (const folder of [out, `${home}/.ssh`]) mkdirSync(folder, { recursive: true })
for (const name of ['assets', 'panel', 'worker', 'LICENSE', 'README.md']) cpSync(from(name), `${out}/${name}`, { recursive: true })
const manifest = JSON.parse(readFileSync(from('orca-plugin.json'), 'utf8'))
Object.assign(manifest, { id: 'ollama-manager-check', name: 'Ollama Manager (check)', main: 'worker/check.mjs' })
manifest.contributes.panels[0].title = 'Ollama (check)'
manifest.contributes.statusBarItems[0].tooltip = 'Open the check copy of Ollama Manager'
writeFileSync(`${out}/orca-plugin.json`, `${JSON.stringify(manifest, null, 2)}\n`)

// The only `ollama` that it finds is the stand-in, which runs with this Node and ends after 15 minutes. The login shell, or on
// Windows the settings of the account, are read as the plugin does it: that this works from within Orca is part of the check.
writeFileSync(`${out}/worker/check.mjs`, `import { spawn } from 'node:child_process'
import { Socket } from 'node:net'
import { start } from './main.mjs'
import { orcaRunner } from './status.mjs'

// The port of the person's Ollama is out of reach, also when it is typed by mistake.
const { connect } = Socket.prototype
Socket.prototype.connect = function (...args) {
  const [options] = [args[0]].flat()
  if (Number(options?.port ?? options) !== 11434) return connect.apply(this, args)
  process.nextTick(() => this.destroy(Object.assign(new Error('The check copy does not use port 11434.'), { code: 'ECONNREFUSED' })))
  return this
}

const computer = {
  exists: path => /[\\\\/]ollama(\\.exe)?$/.test(path),
  spawn: (program, args, options) => spawn(${JSON.stringify(process.execPath)}, [${JSON.stringify(from('tests/fake-ollama-command.mjs'))}, ...args], { ...options, env: { ...options.env, FAKE_SECONDS: '900' } })
}
// The hosts of the person's Orca stay unread: the copy is offered its own one.
const orcaItself = orcaRunner()
const runOrca = (args, options) => args[0] === 'host'
  ? Promise.resolve({ hosts: [{ kind: 'ssh', name: 'check-host', connected: true }] })
  : orcaItself(args, options)
let running
export default async function activate(orca) {
  running = start(orca, { computer, runOrca, localUrl: 'http://127.0.0.1:${port}', ssh: { home: ${JSON.stringify(home)}, configFile: ${JSON.stringify(sshConfig)} } })
  await running
}
export const deactivate = async () => (await running?.catch(() => {}))?.close()
`)
// Every host is asked without the person's keys and list of known hosts. For the test's own one its settings come first and count.
const others = { 'Host *': { UserKnownHostsFile: 'none', IdentityFile: 'none', IdentitiesOnly: 'yes', IdentityAgent: 'none' } }
configuration(sshConfig, others)
console.log(`The copy is in ${out}. Its own Ollama is played at http://127.0.0.1:${port}.`)

if (process.argv.includes('--serve')) {
  const step = completed => ({ status: 'pulling 5f7cb0ee1c84', digest: 'sha256:5f7cb0ee1c84', total: 1_000_000_000, completed })
  const pull = [{ status: 'pulling manifest' }, ...[1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap(part => [step(part * 1e8), 2000]), { status: 'success' }]
  const ollama = await startOllama({ models: [model('gemma3:4b', { size: 3.3e9 })], behavior: { pull } })
  const sshd = await startSshd([`PermitOpen 127.0.0.1:${ollama.port}`]) // nor over SSH
  if (sshd) configuration(sshConfig, { 'Host check-host': at(sshd), ...others })
  console.log(`An Ollama whose pulls take 20 seconds: ${ollama.url}${sshd ? `, and the same one over SSH: host check-host, port ${ollama.port}` : '. There is no sshd here.'}`)
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, async () => {
    await sshd?.close()
    process.exit()
  })
}
