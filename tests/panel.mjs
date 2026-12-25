// What the tests of the panel share: the page with a stand-in server, and checks of its look.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { createTlsAgent } from '../worker/trust.mjs'
import { makeAuthority } from './certificates.mjs'
import { startOllama } from './fake-ollama.mjs'
import { closeBrowser, openPage } from './page.mjs'

export const TOKEN = 'Secret-Token-123'
const out = new URL('./out/', import.meta.url)
mkdirSync(out, { recursive: true })
const folder = mkdtempSync(join(tmpdir(), 'ollama-manager-ui-'))
after(async () => {
  await closeBrowser()
  rmSync(folder, { recursive: true, force: true })
})
const authority = makeAuthority()
const bundle = join(folder, 'bundle.crt')
writeFileSync(bundle, authority.cert)
const tlsAgent = () => createTlsAgent({ platform: 'linux', bundles: [bundle] })
export const https = token => ({ tls: authority.issue({ ip: ['127.0.0.1'] }), token })

// A second of the plugin takes 10 ms here, also for the time limits of the page.
export const FAST = { timings: { presentMs: 100, hereMs: 2000, sureMs: 0, stateMs: 250, gapMs: 3, memoryMs: 50, checkMs: 300, startMs: 100, barMs: 600 }, speed: 100 }

export async function another(t, options) {
  const ollama = await startOllama(options)
  t.after(() => ollama.close())
  return ollama
}

export async function open(t, { local, servers = [], ...options } = {}) {
  const ollama = await another(t, local)
  const box = await openPage({ localUrl: ollama.url, tlsAgent, ...options })
  t.after(async () => {
    await box.close()
    assert.deepEqual(box.outside, [], 'the page asked the network')
    assert.deepEqual(box.errors, [])
  })
  const { page } = box
  const at = []
  for (const { token, ...input } of servers) at.push(await box.worker.servers.save({ id: null, dest: null, input: { kind: 'address', name: '', ...input }, token }))
  if (servers.length) await box.reload()
  const driven = await drive(page)
  return {
    ...box, box, ollama, at, ...driven,
    sent: name => box.requests.filter(request => request.name === name).length,
    // The panel in another window, driven like the first.
    async second(options) {
      const view = await box.second(options)
      return { view, ...view, ...await drive(view.page) }
    }
  }
}

// What a test does with a page of the panel, once its servers are listed.
export async function drive(page) {
  const text = selector => page.$eval(selector, node => node.innerText).catch(() => '')
  const until = async (check, what) => {
    for (const end = Date.now() + 15_000; Date.now() < end;) {
      const value = await check()
      if (value) return value
      await wait(10)
    }
    assert.fail(`${what ?? check}\n${await text('body')}`)
  }
  // What a check brings can move a row between the look at its place and the click, so a click that went elsewhere is done again.
  const press = async (find, what, tries = 5) => {
    // A pointer acts on the window in front. Chromium on Linux and Windows draws a tab behind once a second, so the two frames below took 2 s there.
    await page.bringToFront()
    const found = await until(find, `no ${what}`)
    // Scrolling closes a menu, so what has to be scrolled to is there before the click. Puppeteer's own click would scroll in its middle when it
    // finds the button covered, which a model's row does in the first frame after a redraw. What is covered gets no click here, and is tried again.
    await found.evaluate((node, block) => {
      node.scrollIntoView({ block })
      window.hit = false
      window.addEventListener('click', ({ target }) => { window.hit = node.contains(target) }, { capture: true, once: true })
      return new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
    }, tries === 5 ? 'nearest' : 'center') // at the edge the head of a dialog can lie over it
    const at = await found.evaluate(node => {
      const { x, y, width, height } = node.getBoundingClientRect()
      const middle = [x + width / 2, y + height / 2]
      return node.contains(document.elementFromPoint(...middle)) && middle
    })
    if (at) await page.mouse.click(...at)
    if (await page.evaluate(() => window.hit)) return
    assert.ok(tries > 1, `the click never reached ${what}`)
    await press(find, what, tries - 1)
  }
  page.click = selector => press(() => page.$(selector), selector)
  const click = (name, scope = 'body') => press(async () => (await page.evaluateHandle((name, scope) =>
    [...document.querySelectorAll(`:is(${scope}) button`)].find(node => (node.getAttribute('aria-label') ?? node.innerText).trim() === name && node.checkVisibility()), name, scope)).asElement(), `button ${name}`)
  const type = async (name, value) => {
    await page.focus(`[name="${name}"]`)
    await page.$eval(`[name="${name}"]`, node => node.select())
    await page.keyboard.press('Backspace')
    await page.keyboard.type(value)
  }
  const row = name => page.$$eval('.server', (rows, name) => rows.find(row => row.querySelector('.server-name').innerText === name)?.innerText, name)
  await until(() => row('This computer'), 'no servers')
  return {
    text, until, click, type, row,
    dialog: () => text('dialog'),
    value: name => page.$eval(`[name="${name}"]`, node => node.value),
    waitFor: (selector, pattern) => until(async () => pattern.test(await text(selector)), `${selector} never showed ${pattern}`),
    menu: async name => {
      await click(`Actions for ${name}`)
      return page.$$eval('[role="menuitem"]', items => items.map(item => item.innerText))
    },
    async edit(name) {
      await click(`Actions for ${name}`)
      await click('Edit')
      await page.waitForSelector('dialog')
    }
  }
}

// Look

// The contrast of every visible text against what is painted behind it.
const contrasts = page => page.evaluate(() => {
  const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })
  const light = ([r, g, b]) => [r, g, b].map(v => v / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0)
  const found = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  const top = document.querySelector('dialog') ?? document.body
  for (let node; (node = walker.nextNode());) {
    const parent = node.parentElement
    if (!node.data.trim() || ['SCRIPT', 'STYLE'].includes(parent.tagName) || !parent.checkVisibility() || !top.contains(parent)) continue
    const layers = []
    for (let up = parent; up; up = up.parentElement) layers.unshift(getComputedStyle(up).backgroundColor)
    context.fillStyle = '#fff'
    context.fillRect(0, 0, 1, 1)
    for (const layer of layers) { context.fillStyle = layer; context.fillRect(0, 0, 1, 1) }
    const behind = light(context.getImageData(0, 0, 1, 1).data)
    context.fillStyle = getComputedStyle(parent).color
    context.fillRect(0, 0, 1, 1)
    const text = light(context.getImageData(0, 0, 1, 1).data)
    found.push({ text: node.data.trim().slice(0, 40), ratio: (Math.max(behind, text) + 0.05) / (Math.min(behind, text) + 0.05) })
  }
  return found
})

export async function readable(page, where) {
  for (const theme of ['light', 'dark']) {
    await page.evaluate(name => window.setTheme(name), theme)
    const all = await contrasts(page)
    assert.ok(all.length > 3)
    assert.deepEqual(all.filter(({ ratio }) => ratio < 4.5), [], `${where}, ${theme}`)
  }
}

const roles = ['button', 'textbox', 'searchbox', 'link', 'menuitem', 'combobox', 'checkbox', 'radio']
export async function named(page, where) {
  const session = await page.createCDPSession()
  const { nodes } = await session.send('Accessibility.getFullAXTree')
  await session.detach()
  const controls = nodes.filter(({ ignored, role }) => !ignored && roles.includes(role?.value))
  assert.ok(controls.length > 1, where)
  assert.deepEqual(controls.filter(({ name }) => !name?.value).map(({ role }) => role.value), [], where)
}

// Goes through the page with Tab and gives the name of each control, once around.
export async function tabThrough(page) {
  const seen = []
  await page.evaluate(() => { // the next Tab starts at the top again
    document.body.tabIndex = -1
    document.body.focus()
    document.body.removeAttribute('tabindex')
  })
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab')
    const { name, ring, inside, first } = await page.evaluate(() => {
      const node = document.activeElement
      if (node === document.body) return {}
      const seen = getComputedStyle(node).opacity === '0' ? node.closest('label') : node // what a person sees of a radio button
      const { outlineStyle, outlineWidth, outlineColor } = getComputedStyle(seen)
      const first = !window.seen?.has(node);
      (window.seen ??= new Set()).add(node)
      return { name: node.getAttribute('aria-label') ?? (node.name || node.innerText), ring: outlineStyle === 'solid' && parseFloat(outlineWidth) >= 2 && outlineColor, inside: !document.querySelector('dialog') || Boolean(node.closest('dialog')), first }
    })
    if (!first) break
    seen.push({ name, ring, inside })
  }
  await page.evaluate(() => { window.seen = undefined })
  return seen
}

// What can be scrolled to the side. The page as a whole can never be scrolled, or it gets a second scrollbar.
export const wide = page => page.evaluate(() => [...document.querySelectorAll('html, main, dialog')].filter(node => node.scrollWidth > node.clientWidth || (node.tagName === 'HTML' && node.scrollHeight > node.clientHeight)).map(node => node.tagName))

// Screenshots to look at, in both themes.
export async function picture(page, name) {
  for (const theme of ['dark', 'light']) {
    await page.evaluate(name => window.setTheme(name), theme)
    await page.screenshot({ path: fileURLToPath(new URL(`${name}-${theme}.png`, out)) })
  }
}
