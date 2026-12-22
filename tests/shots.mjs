// Draws the panel beside Git Control's sidebar, whose look it follows, in five states, two widths and both themes.
//   node tests/shots.mjs [folder of Git Control]    writes 20 pictures to tests/out/beside/
// Git Control is only read. It runs on a repository made for this, without the person's accounts and Git settings.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, delimiter, join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { model, startOllama } from './fake-ollama.mjs'
import { THEMES, closeBrowser, openPage } from './page.mjs'

const own = fileURLToPath(new URL('../', import.meta.url))
const git = resolve(process.argv[2] ?? join(own, '..', 'orca-git-extension'))
if (!existsSync(join(git, 'panel', 'sidebar.html'))) {
  console.error(`Git Control was not found in ${git}.`)
  process.exit(1)
}
const out = join(own, 'tests', 'out', 'beside')
mkdirSync(out, { recursive: true })
const root = mkdtempSync(join(tmpdir(), 'beside-'))

// An outer repository, whose place Git can also learn from here, stays out of it. So do the programs that know the person's accounts.
for (const name of Object.keys(process.env)) if (name.startsWith('GIT_')) delete process.env[name]
const none = join(root, 'none')
mkdirSync(none)
for (const name of ['gh', 'glab']) writeFileSync(join(none, name), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
Object.assign(process.env, {
  GIT_CONFIG_GLOBAL: join(root, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1', GITX_NO_BROWSER: '1',
  GIT_CONTROL_ORCA_BIN: join(git, 'tests', 'fake-orca.mjs'),
  PATH: none + delimiter + process.env.PATH
})
writeFileSync(process.env.GIT_CONFIG_GLOBAL, '[user]\n\tname = Ada\n\temail = ada@example.test\n')

function repository(name, commits, changed) {
  const folder = join(root, name)
  const run = (...args) => execFileSync('git', args, { cwd: folder, stdio: 'ignore' })
  mkdirSync(folder)
  run('init', '-q', '-b', 'main')
  for (const text of commits) {
    writeFileSync(join(folder, 'notes.md'), text)
    run('add', '.')
    run('commit', '-qm', text)
  }
  for (const file of changed) writeFileSync(join(folder, file), 'changed\n')
  return folder
}
const full = repository('app', ['Add the first page', 'Fix the header on small screens', 'Show dates in local time'], ['notes.md', 'header.css', 'dates.mjs'])
const clean = repository('clean', ['Add the first page'], [])

let focused = full
let held // the answers of Git wait for this
let broken = false // Git fails
const handlers = {}
const { default: activate } = await import(pathToFileURL(join(git, 'worker', 'main.mjs')))
activate({
  api: { major: 1, minor: 3 }, log() {},
  panels: { handle: (name, handler) => { handlers[name] = handler }, post() {} },
  commands: { register: () => ({}) }, events: { on: () => ({}) },
  host: {
    has: name => ['settings.get', 'workspace.list', 'workspace.readContext'].includes(name),
    async call(name) {
      if (name === 'workspace.list') return { workspaces: [{ id: focused, name: 'main', branch: 'main', path: focused }] }
      return name === 'workspace.readContext' ? { displayName: 'main', branch: 'main', terminals: [] } : { settings: {} }
    }
  }
})

// Git Control's page in the same browser, with the same theme.
async function sidebar(browser, { state, width, height, theme }) {
  focused = state === 'empty' ? clean : full
  broken = state === 'error'
  held = state === 'loading' ? Promise.withResolvers() : undefined
  const page = await browser.newPage()
  await page.setViewport({ width, height })
  await page.exposeFunction('askGit', async (name, input) => {
    if (name === 'reviews.list') return { value: { items: [], providers: [], errors: [], repoPath: null, repoHost: null } }
    await held?.promise
    if (broken && name === 'git') return { error: 'fatal: unable to read the index of this repository' }
    try { return { value: await handlers[name](input) } } catch (error) { return { error: error.message } }
  })
  await page.evaluateOnNewDocument((theme, colors) => {
    document.addEventListener('DOMContentLoaded', () => {
      const { classList, style } = document.documentElement
      classList.add(theme)
      for (const [name, value] of Object.entries(colors)) style.setProperty(`--orca-${name}`, value)
    })
    window.orca = {
      api: { major: 1, minor: 3 }, locale: 'en', on: () => ({ dispose() {} }), host: { has: () => false, call: async () => ({}) },
      plugin: {
        on() {},
        async request(name, input) {
          const { value, error } = await window.askGit(name, input ?? null)
          if (error) throw new Error(error)
          return value
        }
      }
    }
  }, theme, THEMES[theme])
  await page.setRequestInterception(true)
  page.on('request', request => request.url() === 'http://git.test/'
    ? request.respond({ contentType: 'text/html; charset=utf-8', body: readFileSync(join(git, 'panel', 'sidebar.html'), 'utf8') }) : request.abort())
  await page.goto('http://git.test/')
  if (state === 'confirmation') {
    await page.waitForSelector('.commit-box textarea')
    await page.type('.commit-box textarea', 'Show dates in local time')
    await page.click('.commit-box .split .btn')
    await page.waitForSelector('.dialog button[type=submit]')
  }
  return page
}

// This plugin's page.
async function panel({ state, ...look }) {
  const GB = 1e9
  const models = state === 'empty' ? [] : [model('gemma3:4b', { size: 3.3 * GB }), model('qwen3:8b', { size: 5.2 * GB }), model('nomic-embed-text:latest', { size: 0.27 * GB })]
  const here = await startOllama({ models })
  const studio = await startOllama({ models: [model('mistral-small:24b')] })
  const box = await openPage({ ...look, localUrl: here.url })
  if (state === 'loading') box.hold = () => new Promise(() => {})
  const save = (name, address) => box.worker.servers.save({ id: null, dest: null, input: { kind: 'address', name, address } })
  const far = await save('GPU box', 'http://127.0.0.1:1')
  await save('Studio', studio.url)
  if (state === 'error') await box.worker.servers.select(far.id, far.dest)
  await box.reload()
  const { page } = box
  if (state !== 'loading') await page.waitForFunction(state => (state === 'error' ? /GPU box: Not answering/ : /Running[^]*(?:gemma3:4b|No models)/).test(document.body.innerText), {}, state)
  if (state === 'confirmation') {
    await page.click('[aria-label="Actions for gemma3:4b"]')
    await page.evaluate(() => [...document.querySelectorAll('.menu button')].find(node => node.innerText.trim() === 'Delete').click())
    await page.waitForSelector('dialog')
  }
  return { page, close: async () => { await box.close(); await here.close(); await studio.close() } }
}

try {
  for (const state of ['filled', 'empty', 'loading', 'error', 'confirmation']) {
    for (const width of [280, 400]) {
      for (const theme of ['light', 'dark']) {
        const look = { state, width, height: 720, theme }
        const mine = await panel(look)
        const other = await sidebar(mine.page.browser(), look)
        if (!held && !broken) await other.waitForFunction(name => document.querySelector('#repoName')?.textContent === name, { timeout: 15_000 }, basename(focused))
        await wait(1000)
        const pictures = []
        for (const page of [mine.page, other]) {
          await page.bringToFront()
          await page.mouse.move(0, 0)
          pictures.push(await page.screenshot({ encoding: 'base64' }))
        }
        held?.resolve()
        await other.close()
        const both = await mine.page.browser().newPage()
        await both.setViewport({ width: 2 * width + 48, height: 760 })
        await both.setContent(`<style>body{margin:0;padding:8px 16px;display:flex;gap:16px;background:#888;font:12px system-ui}figure{margin:0}img{display:block}</style>
          ${pictures.map((data, i) => `<figure><figcaption>${['Ollama Manager', 'Git Control'][i]}, ${state}</figcaption><img src="data:image/png;base64,${data}"></figure>`).join('')}`)
        await both.screenshot({ path: join(out, `${state}-${width}-${theme}.png`) })
        await both.close()
        await mine.close()
        console.log(`${state}-${width}-${theme}.png`)
      }
    }
  }
} finally {
  await closeBrowser()
  rmSync(root, { recursive: true, force: true })
}
process.exit()
