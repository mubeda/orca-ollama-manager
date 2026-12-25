// The built panel in an installed browser, with the plugin's real worker behind it and no network.
//   node tests/page.mjs --show [--light]    opens it in a window, with a few servers to look at
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import { start } from '../worker/main.mjs'
import { fakeOrca } from './fake-orca.mjs'
import { NO_START } from './fake-ollama-command.mjs'
import { NO_SSH } from './fake-ssh.mjs'

const SHOW = process.argv.includes('--show')
const NO_ORCA = async () => { throw new Error('no Orca here') } // so that no test runs the command line of the person's Orca

// Orca's own colors in its two standard themes.
export const THEMES = {
  dark: { background: '#0a0a0a', foreground: '#fafafa' },
  light: { background: '#ffffff', foreground: '#0a0a0a' }
}

function browserPath() {
  const { env, platform } = process
  const tried = {
    darwin: ['Google Chrome', 'Chromium', 'Microsoft Edge'].map(name => `/Applications/${name}.app/Contents/MacOS/${name}`),
    win32: [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean)
      .flatMap(folder => ['Google\\Chrome', 'Chromium', 'Microsoft\\Edge'].map(name => join(folder, name, 'Application', name.endsWith('Edge') ? 'msedge.exe' : 'chrome.exe')))
  }[platform] ?? (env.PATH ?? '').split(delimiter).flatMap(folder => ['google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge'].map(name => join(folder, name)))
  const found = tried.find(existsSync)
  if (!found) throw new Error(`No Chrome, Chromium or Edge was found. Tried:\n${tried.join('\n')}`)
  return found
}

let browser
export async function closeBrowser() {
  if (!browser) return
  const { stdout, stderr } = browser.process()
  await browser.close()
  browser = undefined
  // Chrome starts its updater now and then, which would keep these open for minutes.
  for (const stream of [stdout, stderr]) stream?.destroy()
}

// `speed` divides the page's own time limits, to match short times of the worker. `script` runs in the page before its own scripts.
// `reach` names functions of the page that a test calls as `window.panel.<name>`.
export async function openPage({ width = 320, height = 720, theme = 'dark', orca = fakeOrca(), speed = 1, script, reach = [], ...deps } = {}) {
  browser ??= await puppeteer.launch({
    executablePath: browserPath(), headless: !SHOW, defaultViewport: null,
    args: ['--force-prefers-reduced-motion', ...process.platform === 'linux' ? ['--no-sandbox'] : []]
  })
  const box = { orca, worker: await start(orca, { ssh: NO_SSH, computer: NO_START, runOrca: NO_ORCA, ...deps }), outside: [], errors: [] }
  let life = new AbortController()
  const others = []

  // A browser page with the panel, as the window `panel` of Orca shows it. `view` gets the page, what it asked, and `hold`,
  // which sees each answer before the page does and can keep it back, or lose it.
  async function show(panel, { width, height, theme, script, hold }, view = {}) {
    const page = await browser.newPage()
    Object.assign(view, { page, requests: [], hold })
    await page.setViewport({ width, height })
    await page.emulateTimezone('UTC')
    const session = await page.createCDPSession()
    await session.send('Emulation.setLocaleOverride', { locale: 'en-US' })
    await session.send('Emulation.setFocusEmulationEnabled', { enabled: true }) // two windows of Orca are both seen, two tabs of a browser are not

    page.on('pageerror', error => box.errors.push(error.message))
    page.on('console', message => { if (message.type() === 'error') box.errors.push(message.text()) })
    await page.exposeFunction('askOrca', async (name, input, timeoutMs) => {
      view.requests.push({ name, input })
      try {
        assert.ok(timeoutMs <= 120_000, `${name}: ${timeoutMs} ms`)
        const asked = box.orca.request(name, input, { signal: life.signal, timeoutMs: timeoutMs / speed, panel })
        const value = await asked
        if (await view.hold?.(name, input, value) === 'lost') return { code: 'unavailable' }
        return { value }
      } catch (error) {
        if (error.code === 'ERR_ASSERTION') box.errors.push(error.message)
        return { code: error.code ?? error.message, retryAfterMs: error.retryAfterMs }
      }
    })
    if (script) await page.evaluateOnNewDocument(script)
    await page.evaluateOnNewDocument(themes => {
      window.orca = {
        plugin: {
          async request(name, input, { timeoutMs = 30_000 } = {}) {
            // The way to `askOrca` would leave out or change what Orca refuses.
            const json = value => value === null || ['string', 'boolean'].includes(typeof value) || Number.isFinite(value) ||
              (Array.isArray(value) ? [...value].every(json) : value?.constructor === Object && Object.values(value).every(json))
            const fits = input === undefined || json(input)
            if (!fits) console.error(`${name}: not JSON`)
            const { value, code, retryAfterMs } = fits ? await window.askOrca(name, input, timeoutMs) : { code: 'invalid_params' }
            if (code) throw Object.assign(new Error(code), { code }, retryAfterMs && { retryAfterMs })
            return value
          }
        },
        shell: { openExternal: async url => { (window.opened ??= []).push(url); return window.opens ?? { opened: true } } }
      }
      window.setTheme = name => {
        const { classList, style } = document.documentElement
        classList.remove('light', 'dark')
        classList.add(name)
        for (const [key, value] of Object.entries(themes[name])) style.setProperty(`--orca-${key}`, value)
      }
    }, THEMES)
    // Orca writes the theme into the document, too.
    const colors = Object.entries(THEMES[theme]).map(([key, value]) => `--orca-${key}: ${value}`).join('; ')
    const themed = () => {
      const html = readFileSync(new URL('../panel/ollama.html', import.meta.url), 'utf8').replace('<html ', `<html class="${theme}" style="${colors}" `)
      const end = html.lastIndexOf('</script>')
      return reach.length ? `${html.slice(0, end)}\nwindow.panel = { ${reach.join(', ')} }\n${html.slice(end)}` : html
    }
    await page.setRequestInterception(true)
    page.on('request', request => {
      if (request.url() !== 'http://panel.test/') {
        box.outside.push(request.url())
        return request.abort()
      }
      request.respond({
        contentType: 'text/html; charset=utf-8', body: themed(),
        headers: { 'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'" }
      })
    })
    await page.goto('http://panel.test/')
    return view
  }

  const { page } = await show('panel', { width, height, theme, script }, box)
  return Object.assign(box, {
    // The panel in another window of the same Orca. It is closed with the first one, when the test did not close it.
    async second(options) {
      const view = await show(`window ${others.length + 2}`, { width, height, theme, ...options })
      others.push(view.page)
      return view
    },
    // Orca 1.4.317 ends nothing that a page asked when it is loaded again or closed.
    reload: () => page.reload(),
    // Orca ends the worker and starts another one with the same storage.
    async restart(more = {}, between = async () => {}) {
      const { data } = box.orca
      const old = box.worker
      const ended = life
      box.orca = { request: async () => { throw Object.assign(new Error('unavailable'), { code: 'unavailable' }) } }
      life = new AbortController()
      ended.abort()
      await old.close()
      await between()
      const next = fakeOrca({ data })
      box.worker = await start(next, { ssh: NO_SSH, runOrca: NO_ORCA, ...deps, ...more })
      box.orca = next
    },
    async close() {
      for (const one of [page, ...others]) if (!one.isClosed()) await one.close()
      await box.worker.close()
    }
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { startOllama, model } = await import('./fake-ollama.mjs')
  const ollama = await startOllama({ models: [model('gemma3:4b'), model('qwen3:8b')] })
  const box = await openPage({ width: 360, theme: process.argv.includes('--light') ? 'light' : 'dark', localUrl: ollama.url })
  const save = (name, address) => box.worker.servers.save({ id: null, dest: null, input: { kind: 'address', name, address } })
  await save('GPU box', '127.0.0.1:1')
  await box.reload()
  browser.on('disconnected', () => process.exit())
}
