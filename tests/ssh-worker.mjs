// A worker in a process of its own, so that a test can look at what it starts and end it by force.
import { start } from '../worker/main.mjs'
import { fakeOrca } from './fake-orca.mjs'
import { NO_SSH } from './fake-ssh.mjs'
import { FAST, add, openPage } from './plugin.mjs'

const { ssh, host, port, pull, idle } = JSON.parse(process.argv[2])
process.on('disconnect', () => process.exit()) // the test is gone
const orca = fakeOrca()
await start(orca, { ssh: { home: NO_SSH.home, ...ssh }, timings: FAST, localUrl: 'http://127.0.0.1:1', tlsAgent: () => { throw new Error('no https here') }, runOrca: async () => { throw new Error('no Orca here') } })
const page = openPage(orca)
const at = await add(page, { kind: 'ssh', host, port: String(port) })
await page.ask('select', { serverId: at.id, dest: at.dest })
if (pull) await page.ask('model.pull', { serverId: at.id, dest: at.dest, model: pull })
if (idle) {
  await page.server(({ state, loaded }) => state === 'running' && loaded !== null, at.id)
  page.close()
  process.send('idle')
}
