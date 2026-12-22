import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { chmodSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { createLocal, runProgram } from '../worker/local.mjs'
import { powershell } from '../worker/powershell.mjs'
import { model, startOllama } from './fake-ollama.mjs'
import { UP, computer, stopped } from './fake-ollama-command.mjs'
import { FAST, add, another, setup, until } from './plugin.mjs'

const WINDOWS = process.platform === 'win32'
const APP = '/Applications/Ollama.app'
const COMMAND = '/usr/local/bin/ollama'
const UNIT = '/etc/systemd/system/ollama.service'
const HERE = { serverId: 'local', dest: 'local' }
const DOWNLOAD = 'https://ollama.com/download'

const lives = pid => { try { return process.kill(pid, 0) } catch { return false } }
const soon = async (check, what) => { for (let i = 0; i < 4; i++) try { return await until(check, what) } catch (error) { if (i === 3) throw error } }

function below(pid) {
  const text = WINDOWS ? execFileSync('powershell', ['-NoProfile', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId)" }'], { encoding: 'utf8' })
    : execFileSync('ps', ['-axo', 'pid=,ppid='], { encoding: 'utf8' })
  return text.split('\n').map(line => line.trim().split(/\s+/).map(Number)).filter(([, parent]) => parent === pid).map(([child]) => child)
}

// A worker on such a computer.
async function begin(t, about, more) {
  const { options, ...pc } = await stopped(t, about)
  const made = await setup(t, { ...options, ...more })
  const server = check => soon(() => made.page.server(check, 'local'))
  return { ...made, ...pc, server, act: async (name, which) => made.page.ask(`local.${name}`, name === 'stop' ? { which: which ?? (await server(() => true)).stop, named: made.worker.operations.runsOn('local') } : {}) }
}

// What is there

const detect = (platform, found, env = {}) => createLocal({ platform, env, home: platform === 'win32' ? 'C:\\Users\\Me' : '/home/me', exists: path => found.includes(path) }).detect()
const NOTHING = { app: undefined, command: undefined, service: undefined }

test('the app, the command and the service are found where each system has them', () => {
  assert.deepEqual(detect('darwin', []), NOTHING)
  for (const path of [APP, '/home/me/Applications/Ollama.app']) assert.deepEqual(detect('darwin', [path]), { ...NOTHING, app: path })
  for (const path of ['/opt/homebrew/bin/ollama', COMMAND]) assert.deepEqual(detect('darwin', [path]), { ...NOTHING, command: path })
  assert.deepEqual(detect('darwin', ['/tools/ollama'], { PATH: '/usr/bin:/tools' }), { ...NOTHING, command: '/tools/ollama' })
  assert.deepEqual(detect('darwin', ['ollama', 'bin/ollama'], { PATH: ':bin' }), NOTHING, 'only whole paths count')
  for (const folder of ['/etc/systemd/system', '/usr/lib/systemd/system', '/lib/systemd/system']) {
    assert.deepEqual(detect('linux', [`${folder}/ollama.service`, COMMAND]), { ...NOTHING, command: COMMAND, service: `${folder}/ollama.service` })
  }
  assert.deepEqual(detect('linux', [APP]), NOTHING)
  assert.deepEqual(detect('darwin', [UNIT]), NOTHING)

  const folder = 'C:\\Users\\Me\\AppData\\Local\\Programs\\Ollama'
  const env = { LOCALAPPDATA: 'C:\\Users\\Me\\AppData\\Local', Path: 'C:\\Windows;D:\\tools' }
  assert.deepEqual(detect('win32', [`${folder}\\ollama app.exe`, `${folder}\\ollama.exe`], env), { ...NOTHING, app: `${folder}\\ollama app.exe`, command: `${folder}\\ollama.exe` })
  assert.deepEqual(detect('win32', ['D:\\tools\\ollama.exe'], env), { ...NOTHING, command: 'D:\\tools\\ollama.exe' })
})

test('without app and command it is Not installed with the address of the download page, and nothing starts it', async t => {
  const { server, act, started, ran } = await begin(t, { found: [] })
  const { command, next, starting } = await server(({ state }) => state === 'not-installed')
  assert.deepEqual([command, next, starting], [DOWNLOAD, 'install', false])
  const { ok, error } = await act('start')
  assert.equal(ok, false)
  assert.match(error.message, /found/)
  assert.deepEqual([started, ran], [[], []])
})

test('an Ollama that answers is Running, also without a known installation, and Start leaves it alone', async t => {
  for (const found of [[], [COMMAND], [APP]]) {
    const pc = computer({ found })
    const { page } = await setup(t, { computer: pc, local: { models: [model('one')] } })
    const { installed, stop } = await page.server(({ state, installed }) => state === 'running' && installed === 1, 'local')
    assert.deepEqual([installed, stop], [1, null])
    assert.ok((await page.ask('local.start', {})).ok)
    assert.deepEqual([pc.started, pc.ran], [[], []])
  }
})

test('a service that is stopped gives its command and no Start', async t => {
  const { server, act, started } = await begin(t, { platform: 'linux', found: [UNIT, COMMAND] })
  const { command, next } = await server(({ state }) => state === 'not-running')
  assert.deepEqual([command, next], ['sudo systemctl start ollama', 'service'])
  assert.equal((await act('start')).ok, false)
  assert.deepEqual(started, [])
})

// Start

test('Start opens the app, and shows Running once its server answers', async t => {
  for (const [platform, app, program, args] of [
    ['darwin', APP, '/usr/bin/open', [APP]],
    ['win32', 'C:\\Me\\Programs\\Ollama\\ollama app.exe', 'C:\\Me\\Programs\\Ollama\\ollama app.exe', []]
  ]) {
    const opened = []
    const open = (...call) => {
      opened.push(call.slice(0, 2))
      return Object.assign(new EventEmitter(), { unref() {} })
    }
    const { server, act, port } = await begin(t, { platform, found: [app, app.replace(' app', '')], env: { LOCALAPPDATA: 'C:\\Me' }, run: open, spawn: open })
    await server(({ next }) => next === 'start')
    const start = act('start')
    await server(({ starting }) => starting)
    await until(() => opened.length)
    assert.deepEqual(opened, [[program, args]])
    const app11434 = await startOllama({ port })
    t.after(app11434.close)
    assert.ok((await start).ok)
    const { stop, stopHint, starting } = await server(({ state }) => state === 'running')
    assert.deepEqual([stop, starting], [null, false])
    assert.match(stopHint.text, /Quit/)
    assert.equal((await act('stop')).ok, false)
  }
})

test('with the command only, Start runs `ollama serve`, once, and it goes on when the worker ends', async t => {
  const { page, worker, server, act, started, home } = await begin(t)
  await server(({ next }) => next === 'start')
  const both = await Promise.all([act('start'), act('start')])
  assert.ok(both.every(({ ok }) => ok))
  const { stop, note } = await server(({ state }) => state === 'running')
  assert.deepEqual([typeof stop, note], ['number', null])
  assert.ok((await act('start')).ok)
  assert.equal(started.length, 1)
  const [{ program, args, options, child }] = started
  assert.deepEqual([program, args, options.detached, options.windowsHide, options.cwd], [COMMAND, ['serve'], true, true, home])
  page.close()
  await worker.close()
  await wait(300)
  assert.ok(lives(child.pid))
})

const outputs = () => readdirSync(tmpdir()).filter(name => name.startsWith('ollama-manager-output-'))

test('an Ollama that ends at once did not start, and its last lines are shown', async t => {
  const before = outputs()
  const { server, act } = await begin(t, { acts: 'exit' })
  await server(({ next }) => next === 'start')
  const asked = Date.now()
  assert.ok((await act('start')).ok)
  assert.ok(Date.now() - asked < UP.upMs / 2, 'nobody waits for it any more')
  const { state, reason, next, output, stop } = await server(({ output }) => output)
  assert.deepEqual([state, reason, next, stop], ['not-running', 'Ollama did not start. It ended with code 1.', 'start', null])
  assert.match(output, /\nError: listen tcp 127\.0\.0\.1:11434: bind: address already in use$/)
  assert.match(output, /^proxy …@proxy\.example:8080 …@proxy\.example:8081$/m, 'without the password')
  await soon(() => outputs().every(name => before.includes(name)))
})

test('an Ollama that does not answer in time is left running, and can be stopped', async t => {
  const seconds = WINDOWS ? 10 : 2 // a program needs some to start on a busy Windows, and has to print something
  const { server, act, started } = await begin(t, { acts: 'mute', timings: { ...UP, upMs: seconds * 1000 } })
  await server(({ next }) => next === 'start')
  assert.ok((await act('start')).ok)
  const { state, reason, next, output, stop } = await server(({ output }) => output)
  assert.deepEqual([state, next, typeof stop], ['not-running', 'retry', 'number'])
  assert.ok(reason.startsWith(`Ollama did not answer within ${seconds} seconds. It still runs`), reason)
  assert.match(output, /^settings/)
  assert.ok((await act('stop')).ok)
  await soon(() => !lives(started[0].child.pid))
  const after = await server(({ stop }) => !stop)
  assert.deepEqual([after.next, after.output], ['start', null])
})

test('an Ollama that ends after its time was over is not said to run any more', async t => {
  const { server, act, started } = await begin(t, { acts: 'mute', timings: { ...UP, upMs: 1000 } })
  await server(({ next }) => next === 'start')
  await act('start')
  await server(({ reason }) => /It still runs/.test(reason))
  started[0].child.kill('SIGKILL')
  const { reason, stop } = await server(({ next }) => next === 'start')
  assert.match(reason, /^Ollama did not start\. It ended with signal SIGKILL\.$/)
  assert.equal(stop, null)
})

test('what is shown of an Ollama that ended is current, also when another server is selected and nothing is checked again soon', async t => {
  const { page, server, act, started } = await begin(t, { acts: 'mute', timings: { ...UP, upMs: 1000 } }, { timings: { ...FAST, checkMs: 60_000, memoryMs: 60_000 } })
  const other = await another(t)
  await server(({ next }) => next === 'start')
  await act('start')
  await server(({ reason }) => /It still runs/.test(reason))
  const { id: serverId, dest } = await add(page, { kind: 'address', address: other.url })
  assert.ok((await page.ask('select', { serverId, dest })).ok)
  started[0].child.kill('SIGKILL')
  assert.match((await server(({ next }) => next === 'start')).reason, /^Ollama did not start\. It ended with/)
})

test('an Ollama that ended after it had answered is not said to have failed to start', async t => {
  const { server, act, started } = await begin(t)
  await server(({ next }) => next === 'start')
  await act('start')
  await server(({ state }) => state === 'running')
  started[0].child.kill('SIGKILL')
  const { reason, output } = await server(({ next }) => next === 'start')
  assert.doesNotMatch(reason, /did not start/)
  assert.equal(output, null)
})

test('nobody asks whether it is up any more once the panel is closed', async t => {
  let asked = 0
  const door = createServer(socket => { asked++; socket.destroy() })
  t.after(() => door.close())
  const { page, worker, server, act, port } = await begin(t, {
    spawn: () => {
      door.listen(port, '127.0.0.1')
      return Object.assign(new EventEmitter(), { unref() {}, pid: undefined, exitCode: null, signalCode: null })
    }
  })
  await server(({ next }) => next === 'start')
  act('start').catch(() => {})
  await soon(() => asked > 3)
  page.close()
  await soon(() => !worker.state.pages())
  await wait(100)
  const before = asked
  await wait(300)
  assert.equal(asked, before)
})

test('a question whether it is up that still waits for its turn is not sent after the panel closed', async () => {
  const opened = new AbortController()
  const asked = []
  const answers = signal => {
    asked.push(signal)
    if (asked.length < 2) return 'unreachable'
    return new Promise(resolve => signal.addEventListener('abort', () => resolve('cancelled')))
  }
  const pc = computer({ spawn: () => Object.assign(new EventEmitter(), { unref() {}, pid: undefined, exitCode: null, signalCode: null }) })
  const local = createLocal({ ...pc, localUrl: 'http://127.0.0.1:1', answers, watched: () => opened.signal.aborted ? undefined : opened.signal, timings: UP })
  let over
  local.start().then(() => { over = true })
  await until(() => asked.length === 2)
  opened.abort()
  await until(() => over)
  assert.equal(asked.length, 2)
  await local.close()
})

for (const [what, about] of [['', {}], [' where Ollama is not installed', { found: [] }]]) test(`nor is the first one${what}, and then nothing is started`, async () => {
  const opened = new AbortController()
  const pc = computer(about)
  const answers = signal => new Promise(resolve => signal.addEventListener('abort', () => resolve('cancelled')))
  const local = createLocal({ ...pc, localUrl: 'http://127.0.0.1:1', answers, watched: () => opened.signal.aborted ? undefined : opened.signal, timings: UP })
  let over
  local.start().then(() => { over = true })
  opened.abort()
  await until(() => over)
  assert.deepEqual(pc.started, [])
  await local.close()
})

test('what went wrong at a start is over once Ollama answers', async t => {
  const { server, act, port } = await begin(t, { acts: 'exit' })
  await server(({ next }) => next === 'start')
  await act('start')
  await server(({ output }) => output)
  const later = await startOllama({ port })
  await server(({ state }) => state === 'running')
  await later.close()
  const { reason, output } = await server(({ state }) => state === 'not-running')
  assert.equal(output, null)
  assert.doesNotMatch(reason, /did not start/)
})

test('a command that cannot be run says why', async t => {
  const { server, act } = await begin(t, { spawn: (program, args, options) => spawn(join(tmpdir(), 'there is no such program'), args, options) })
  await server(({ next }) => next === 'start')
  assert.ok((await act('start')).ok)
  assert.match((await server(({ reason }) => /did not start/.test(reason))).reason, /ENOENT/)
})

test('only the person can read what Ollama prints, and it is not left in a file while it runs', async t => {
  const before = outputs()
  const left = () => outputs().filter(name => !before.includes(name)).map(name => join(tmpdir(), name))
  const modes = []
  const pc = computer({ acts: 'mute' })
  t.after(() => { for (const { child } of pc.started) child.kill('SIGKILL') })
  const { server, act } = await begin(t, {
    spawn(...how) {
      const [folder] = left()
      modes.push(...[folder, join(folder, readdirSync(folder)[0])].map(path => statSync(path).mode & 0o777))
      return pc.spawn(...how)
    }
  })
  await server(({ next }) => next === 'start')
  act('start').catch(() => {})
  await server(({ stop }) => stop)
  await soon(() => !left().length)
  assert.ok(lives(pc.started[0].child.pid))
  if (!WINDOWS) assert.deepEqual(modes, [0o700, 0o600])
})

test('a worker that ends while Ollama is about to be started starts nothing', async () => {
  const before = outputs()
  for (const [platform, found] of [['darwin', COMMAND], ['darwin', APP], ['win32', 'C:\\Me\\Programs\\Ollama\\ollama app.exe']]) {
    const answer = Promise.withResolvers()
    const pc = computer({ platform, found: [found], env: { LOCALAPPDATA: 'C:\\Me' } })
    const local = createLocal({ ...pc, localUrl: 'http://127.0.0.1:1', answers: () => answer.promise, timings: UP })
    const start = local.start()
    await local.close()
    answer.resolve('unreachable') // in the moment in which the worker ended
    await start
    assert.deepEqual([pc.started, pc.ran], [[], []])
  }
  for (const found of [COMMAND, APP]) {
    const asked = Promise.withResolvers()
    let given
    const pc = computer({ found: [found], run: (program, args, options) => { given = options; return asked.promise } })
    const local = createLocal({ ...pc, localUrl: 'http://127.0.0.1:1', answers: async () => 'unreachable', timings: UP })
    const start = local.start()
    await until(() => given)
    await local.close()
    assert.ok(given.signal.aborted)
    asked.resolve('ollama-manager-settings\n')
    await start
    assert.deepEqual([pc.started, outputs().filter(name => !before.includes(name))], [[], []])
  }
})

test('a program that was ended did not succeed, and it is ended when nobody waits for it', async () => {
  const run = (script, more) => runProgram(process.execPath, ['-e', script], { env: process.env, ms: 20_000, ...more })
  assert.equal(await run('console.log(1)'), '1\n')
  await assert.rejects(run('console.log(1); process.exitCode = 3'), /ended with code 3/)
  await assert.rejects(run('process.kill(process.pid, "SIGKILL")'), /ended with/)
  await assert.rejects(run('', { signal: AbortSignal.abort() }), { name: 'AbortError' })
  const controller = new AbortController()
  const asked = Date.now()
  setTimeout(() => controller.abort(), 100)
  await assert.rejects(run('setTimeout(() => {}, 20_000)', { signal: controller.signal }))
  assert.ok(Date.now() - asked < 10_000)
})

// Settings

const settingsOf = async ({ started }) => started[0].options.env

test('the settings of the account reach the command, and those of Orca do not', async t => {
  for (const [platform, found, program] of [['darwin', COMMAND, '/bin/zsh'], ['win32', 'C:\\Me\\Programs\\Ollama\\ollama.exe', /powershell\.exe$/]]) {
    const made = await begin(t, {
      platform, found: [found], env: { LOCALAPPDATA: 'C:\\Me', OLLAMA_DEBUG: 'old', https_proxy: 'http://old', KEPT: 'yes' },
      settings: { OLLAMA_MODELS: '/big/models', HTTPS_PROXY: 'http://proxy:1', no_proxy: 'a,b', SECRET: 'x' }
    })
    await made.server(({ next }) => next === 'start')
    assert.ok((await made.act('start')).ok)
    const env = await settingsOf(made)
    const none = platform === 'win32' ? 'NO_PROXY' : 'no_proxy'
    assert.deepEqual([env.OLLAMA_MODELS, env.HTTPS_PROXY, env[none], env.KEPT, env.SECRET, env.OLLAMA_DEBUG], ['/big/models', 'http://proxy:1', 'a,b', 'yes', undefined, undefined])
    assert.equal(env.OLLAMA_HOST, `127.0.0.1:${made.port}`)
    if (platform === 'darwin') assert.deepEqual([env.https_proxy, made.ran[0][0], made.ran[0][1]], [undefined, program, '-ilc'])
    else assert.match(made.ran[0][0], program)
    assert.equal((await made.server(({ state }) => state === 'running')).note, null)
  }
})

test('on Windows the settings of the person come before those of the computer, however they are written', async t => {
  const { server, act, started } = await begin(t, {
    platform: 'win32', found: ['C:\\Me\\Programs\\Ollama\\ollama.exe'], env: { LOCALAPPDATA: 'C:\\Me' },
    machine: { OLLAMA_MODELS: 'C:\\all', OLLAMA_HOST: '0.0.0.0' }, settings: { Ollama_Models: 'D:\\mine', ollama_host: '127.0.0.1' }
  })
  await server(({ next }) => next === 'start')
  await act('start')
  const { env } = started[0].options
  assert.deepEqual(Object.entries(env).filter(([name]) => /^ollama_models$/i.test(name)), [['OLLAMA_MODELS', 'D:\\mine']])
  assert.equal((await server(({ state }) => state === 'running')).note, null)
})

test('an address of its own in the settings is not used, and the panel says so', async t => {
  for (const [value, told] of [['0.0.0.0', true], ['127.0.0.1:11500', true], [':8080', true], ['http://127.0.0.1', true], ['https://127.0.0.1:11434', true], ['127.0.0.1', false], ['localhost:11434', false], ['http://127.0.0.1:11434/', false], ['', false], ['http://example.invalid/?key=secret', true]]) {
    const { note } = await noteFor(value)
    assert.equal(note, told ? 'Your setting OLLAMA_HOST is not used. The panel starts Ollama on 127.0.0.1:11434 only.' : null, value)
  }
  const windows = await begin(t, { platform: 'win32', found: ['C:\\Me\\Programs\\Ollama\\ollama.exe'], env: { LOCALAPPDATA: 'C:\\Me' }, settings: { Ollama_Host: '0.0.0.0' } })
  await windows.server(({ next }) => next === 'start')
  await windows.act('start')
  assert.deepEqual(Object.keys(windows.started[0].options.env).filter(name => /^ollama_host$/i.test(name)), ['OLLAMA_HOST'], 'Windows takes both for the same')
  const { server, act, started, port } = await begin(t, { settings: { OLLAMA_HOST: '0.0.0.0' } })
  await server(({ next }) => next === 'start')
  await act('start')
  assert.equal(started[0].options.env.OLLAMA_HOST, `127.0.0.1:${port}`)
  assert.match((await server(({ state }) => state === 'running')).note, new RegExp(`^Your setting OLLAMA_HOST is not used\\. .*127\\.0\\.0\\.1:${port}`))

  async function noteFor(value) {
    const pc = computer({ settings: { OLLAMA_HOST: value }, spawn: () => Object.assign(new EventEmitter(), { unref() {}, pid: undefined, exitCode: null, signalCode: null }) })
    const local = createLocal({ ...pc, localUrl: 'http://127.0.0.1:11434', answers: async () => pc.asked++ ? undefined : 'unreachable', timings: { upMs: 500, askMs: 5, shellMs: 5000, stopMs: 50 } })
    pc.asked = 0
    await local.start()
    return local.about(true)
  }
})

test('a login shell that hangs is ended after its time, and Start goes on without its settings', { skip: WINDOWS && 'the shell is another one there' }, async t => {
  const folder = mkdtempSync(join(tmpdir(), 'ollama shell '))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const shell = join(folder, 'shell'), pids = join(folder, 'pids')
  writeFileSync(shell, `#!/bin/sh\nsleep 30 &\necho $$ $! > '${pids}'\nwait\n`)
  chmodSync(shell, 0o700)
  const { server, act, started } = await begin(t, { env: { SHELL: shell, OLLAMA_MODELS: '/of/orca' }, run: undefined, timings: { ...UP, shellMs: 2000 } })
  await server(({ next }) => next === 'start')
  assert.ok((await act('start')).ok)
  assert.match((await server(({ state }) => state === 'running')).note, /settings .* could not be read/)
  assert.equal(started[0].options.env.OLLAMA_MODELS, '/of/orca')
  const all = readFileSync(pids, 'utf8').trim().split(' ').map(Number)
  assert.equal(all.length, 2)
  await soon(() => !all.some(lives))
})

test('the login shell of this system tells its settings', { skip: WINDOWS && 'the shell is another one there' }, async t => {
  const home = mkdtempSync(join(tmpdir(), 'ollama home '))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  writeFileSync(join(home, '.profile'), 'echo hello\nexport OLLAMA_MODELS="/a folder/with=signs" https_proxy=http://mine:2\n')
  const { server, act, started } = await begin(t, { home, env: { SHELL: '/bin/sh', HOME: home, OLLAMA_DEBUG: 'old', HTTPS_PROXY: 'http://orca:1' }, run: undefined })
  await server(({ next }) => next === 'start')
  assert.ok((await act('start')).ok)
  const { env } = started[0].options
  // On Ubuntu 24.04 of GitHub this was not there once, for a reason that is not known. No values, because they are private.
  if (!env.https_proxy) for (const about of [{}, process.env]) {
    const text = await runProgram('/bin/sh', ['-ilc', '/usr/bin/env'], { env: { ...about, HOME: home, SHELL: '/bin/sh' }, ms: 5000 })
    t.diagnostic(`${realpathSync('/bin/sh')}: ${text.length} characters, https_proxy ${text.includes('\nhttps_proxy=http://mine:2\n')}, ENV ${'ENV' in about}`)
  }
  assert.deepEqual([env.OLLAMA_MODELS, env.https_proxy, env.HTTPS_PROXY, env.OLLAMA_DEBUG], ['/a folder/with=signs', 'http://mine:2', undefined, undefined])
})

test('Windows PowerShell is found, and keeps its own modules, whatever Orca was started from', () => {
  const { program, env } = powershell({ SYSTEMROOT: 'C:\\Windows', PSModulePath: 'C:\\seven', PATH: 'here' })
  assert.match(program, /^[A-Z]:\\Windows\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe$/i)
  assert.deepEqual(env, { SYSTEMROOT: 'C:\\Windows', PATH: 'here' })
})

test('PowerShell tells the settings of the account', { skip: !WINDOWS && 'only on Windows' }, async t => {
  const { server, act, started } = await begin(t, { platform: 'win32', found: ['C:\\Me\\Programs\\Ollama\\ollama.exe'], env: { LOCALAPPDATA: 'C:\\Me', OLLAMA_OF_ORCA: 'old', SystemRoot: undefined, SYSTEMROOT: process.env.SystemRoot }, run: undefined, timings: { ...UP, shellMs: 30_000 } })
  await server(({ next }) => next === 'start')
  assert.ok((await act('start')).ok)
  assert.equal((await server(({ state }) => state === 'running')).note, null)
  assert.equal(started[0].options.env.OLLAMA_OF_ORCA, undefined, 'only what PowerShell told counts')
})

// Stop

test('Stop ends the server that this run started, with its children', async t => {
  const { server, act, started, page } = await begin(t)
  await server(({ next }) => next === 'start')
  await act('start')
  await server(({ state }) => state === 'running')
  const { pid } = started[0].child
  const children = below(pid)
  assert.ok(children.length)
  assert.ok((await act('stop')).ok)
  const { stop, stopHint, next, reason } = await page.server(({ state }) => state === 'not-running', 'local')
  assert.deepEqual([stop, stopHint, next], [null, null, 'start'])
  assert.doesNotMatch(reason, /did not start/)
  await soon(() => ![pid, ...children].some(lives))
  assert.equal((await act('stop')).ok, false)
  assert.ok((await act('start')).ok, 'and it can be started again')
  assert.equal(started.length, 2)
})

test('Stop ends only the start that the person saw', async t => {
  const { server, act, started } = await begin(t)
  await server(({ next }) => next === 'start')
  await act('start')
  const { stop: first } = await server(({ state }) => state === 'running')
  await act('stop')
  await server(({ next }) => next === 'start')
  await act('start')
  const { stop: second } = await server(({ state }) => state === 'running')
  assert.notEqual(first, second)
  const { ok, error } = await act('stop', first)
  assert.equal(ok, false)
  assert.match(error.message, /started again meanwhile/)
  assert.ok(lives(started[1].child.pid))
  assert.ok((await act('stop', second)).ok)
})

test('an Ollama that cannot be ended is not said to be stopped', async () => {
  const child = Object.assign(new EventEmitter(), { unref() {}, pid: undefined, exitCode: null, signalCode: null })
  let asked = 0
  const local = createLocal({ ...computer({ spawn: () => child }), localUrl: 'http://127.0.0.1:1', answers: async () => asked++ ? undefined : 'unreachable', timings: { ...UP, stopMs: 20 } })
  await local.start()
  const { stop } = local.about(true)
  await assert.rejects(local.stop(stop), /did not end/)
  assert.equal(local.about(true).stop, stop, 'it can be tried again')
  child.emit('exit', 0, null)
  assert.equal(local.about(false).stop, null)
})

test('what a stopped Ollama leaves behind is ended', { skip: WINDOWS && 'everything is ended at once there' }, async t => {
  const { server, act, started } = await begin(t, { acts: 'leaves' })
  await server(({ next }) => next === 'start')
  await act('start')
  await server(({ state }) => state === 'running')
  const all = [started[0].child.pid, ...below(started[0].child.pid)]
  assert.equal(all.length, 2)
  assert.ok((await act('stop')).ok)
  await soon(() => !all.some(lives))
})

test('one that does not end when it is asked is ended', { skip: WINDOWS && 'nothing is asked there' }, async t => {
  const { server, act, started } = await begin(t, { acts: 'stubborn', timings: { ...UP, stopMs: 300 } })
  await server(({ next }) => next === 'start')
  await act('start')
  await server(({ state }) => state === 'running')
  const { pid } = started[0].child
  const all = [pid, ...below(pid)]
  assert.equal(all.length, 2)
  assert.ok((await act('stop')).ok)
  assert.equal((await server(() => true)).state, 'not-running')
  await soon(() => !all.some(lives))
})

test('a server that something else started has no Stop, and the panel says where to stop it', async t => {
  for (const [platform, found, text, command] of [
    ['darwin', [APP, COMMAND], /menu bar/, null], ['darwin', [COMMAND], /where it was started/, port => `kill $(lsof -t -a -c '/^ollama$/' -iTCP:${port} -sTCP:LISTEN)`], ['darwin', [], /where it was started/, null],
    ['linux', [UNIT, COMMAND], /service/, 'sudo systemctl stop ollama'], ['linux', [COMMAND], /where it was started/, port => `kill $(ss -Hltnp 'sport = :${port}' | sed -n 's/.*"ollama",pid=\\([0-9]*\\).*/\\1/p')`],
    ['win32', ['C:\\Me\\Programs\\Ollama\\ollama app.exe'], /taskbar/, null], ['win32', ['C:\\Me\\Programs\\Ollama\\ollama.exe'], /where it was started/, port => `powershell -Command "taskkill /f /t /pid (Get-Process ollama | Where-Object Id -in (Get-NetTCPConnection -LocalPort ${port} -State Listen).OwningProcess).Id"`]
  ]) {
    const { page, ollama } = await setup(t, { computer: computer({ platform, found, env: { LOCALAPPDATA: 'C:\\Me' } }) })
    const { stop, stopHint } = await page.server(({ state }) => state === 'running', 'local')
    assert.equal(stop, null)
    assert.match(stopHint.text, text)
    assert.equal(stopHint.command, typeof command === 'function' ? command(new URL(ollama.url).port) : command)
    const { ok, error } = await page.ask('local.stop', {})
    assert.equal(ok, false)
    assert.match(error.message, /not started by the panel/)
  }
})

test('a server that an earlier run of the plugin started has no Stop', async t => {
  const first = await begin(t)
  await first.server(({ next }) => next === 'start')
  await first.act('start')
  first.page.close()
  await first.worker.close()
  const { page } = await setup(t, { computer: computer(), localUrl: `http://127.0.0.1:${first.port}` })
  const { stop, stopHint } = await page.server(({ state }) => state === 'running', 'local')
  assert.equal(stop, null)
  assert.match(stopHint.command, new RegExp(`:${first.port} `))
  assert.equal((await page.ask('local.stop', {})).ok, false)
  assert.ok(lives(first.started[0].child.pid))
})

test('Stop while it starts is no failure', async t => {
  const { server, act } = await begin(t, { acts: 'mute', timings: { ...UP, askMs: 300 } })
  await server(({ next }) => next === 'start')
  const start = act('start')
  await server(({ stop }) => stop)
  assert.ok((await act('stop')).ok)
  assert.ok((await start).ok)
  const { reason, output, next, starting } = await server(({ stop }) => !stop)
  assert.deepEqual([output, next, starting], [null, 'start', false])
  assert.doesNotMatch(reason, /did not start/)
})

test('a pull there is interrupted by Stop', async t => {
  const { server, act, page } = await begin(t, { env: { FAKE_PULL: 'slow' } })
  await server(({ next }) => next === 'start')
  await act('start')
  await server(({ state }) => state === 'running')
  assert.ok((await page.ask('model.pull', { ...HERE, model: 'new' })).ok)
  await soon(async () => (await page.list('operations')).some(({ state }) => state === 'running'))
  await act('stop')
  assert.equal((await soon(async () => (await page.list('operations')).find(({ state }) => state !== 'running'))).state, 'interrupted')
})

test('the command that the panel gives finds such a server on this system, and no program of another name', async t => {
  const [platform, command] = WINDOWS ? ['win32', 'C:\\Me\\Programs\\Ollama\\ollama.exe'] : [process.platform, COMMAND]
  const { server, act, started, port } = await begin(t, { platform, found: [command], env: { LOCALAPPDATA: 'C:\\Me' }, ...WINDOWS && { run: async () => '[{},{}]' } })
  await server(({ next }) => next === 'start')
  await act('start')
  const [{ child: { pid } }] = started
  const pc = computer({ platform, found: [command], env: { LOCALAPPDATA: 'C:\\Me' } })
  const text = createLocal({ ...pc, localUrl: `http://127.0.0.1:${port}` }).about(true).stopHint.command
  // The part that finds the process. No test ends a process that it finds by a port.
  const find = WINDOWS ? text.replace('taskkill /f /t /pid ', '') : /^kill \$\((.*)\)$/.exec(text)[1]
  assert.notEqual(find, text)
  const found = name => spawnSync(find.replaceAll('ollama', name), { shell: true, encoding: 'utf8' })
  const own = platform === 'linux' ? readFileSync(`/proc/${pid}/comm`, 'utf8').trim() : 'node'
  const { stdout, stderr } = found(own)
  assert.equal(stdout.trim(), String(pid), stderr)
  for (const name of ['ollama', own.slice(0, 3)]) assert.equal(found(name).stdout.trim(), '')
})
