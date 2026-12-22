import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { createTlsAgent } from '../worker/trust.mjs'
import { makeAuthority } from './certificates.mjs'
import { model, startOllama } from './fake-ollama.mjs'
import { fakeOrca } from './fake-orca.mjs'
import { closeBrowser, openPage } from './page.mjs'

const TOKEN = 'Secret-Token-123'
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
const https = token => ({ tls: authority.issue({ ip: ['127.0.0.1'] }), token })

// A second of the plugin takes 10 ms here, also for the time limits of the page.
const FAST = { timings: { presentMs: 500, stateMs: 250, gapMs: 3, memoryMs: 50, checkMs: 300 }, speed: 100 }

async function another(t, options) {
  const ollama = await startOllama(options)
  t.after(() => ollama.close())
  return ollama
}

async function open(t, { local, servers = [], ...options } = {}) {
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
  const text = selector => page.$eval(selector, node => node.innerText).catch(() => '')
  const until = async (check, what) => {
    for (let i = 0; i < 300; i++) {
      const value = await check()
      if (value) return value
      await wait(10)
    }
    assert.fail(`${what ?? check}\n${await text('body')}`)
  }
  const click = async (name, scope = 'body') => {
    const found = await until(async () => (await page.evaluateHandle((name, scope) =>
      [...document.querySelectorAll(`:is(${scope}) button`)].find(node => (node.getAttribute('aria-label') ?? node.innerText).trim() === name && node.checkVisibility()), name, scope)).asElement(), `no button ${name}`)
    await found.click()
  }
  const type = async (name, value) => {
    await page.focus(`[name="${name}"]`)
    await page.$eval(`[name="${name}"]`, node => node.select())
    await page.keyboard.press('Backspace')
    await page.keyboard.type(value)
  }
  const row = name => page.$$eval('.server', (rows, name) => rows.find(row => row.querySelector('.server-name').innerText === name)?.innerText, name)
  await until(() => row('This computer'), 'no servers')
  return {
    ...box, box, ollama, at, text, until, click, type, row,
    dialog: () => text('dialog'),
    value: name => page.$eval(`[name="${name}"]`, node => node.value),
    waitFor: (selector, pattern) => until(async () => pattern.test(await text(selector)), `${selector} never showed ${pattern}`),
    sent: name => box.requests.filter(request => request.name === name).length,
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

test('on first use This computer is listed and selected, and cannot be changed', async t => {
  const { page, text, waitFor, menu } = await open(t, { local: { version: '0.40.25', models: [model('gemma3')] } })
  await waitFor('.server', /This computer\s+Running\s*0\.40\.25\s*1 model/)
  assert.equal(await page.$$eval('.server', rows => rows.length), 1)
  assert.match(await text('.server:has([aria-current="true"])'), /This computer/)
  assert.deepEqual(await menu('This computer'), ['Check again'])
})

test('a server is added, changed, selected and removed', async t => {
  const { page, box, click, type, row, until, dialog, waitFor, edit, ollama } = await open(t)
  const other = await another(t, { version: '1.2.3' })
  await click('Add server')
  await type('address', other.url.slice(7))
  await type('name', 'GPU box')
  await page.keyboard.press('Enter')
  await until(async () => /Running/.test(await row('GPU box')))
  assert.equal(await dialog(), '')
  await waitFor('#toasts', /GPU box is saved/)

  await edit('GPU box')
  await type('name', 'Workstation')
  await click('Save server')
  await until(() => row('Workstation'))
  await page.click('.server:nth-child(2) .server-main')
  await waitFor('.server:has([aria-current="true"])', /Workstation/)
  assert.equal(box.worker.servers.selected(), box.worker.servers.list()[1].id)

  await click('Actions for Workstation')
  await click('Remove')
  await waitFor('dialog', /Remove Workstation\?[^]*saved token/)
  await click('Remove server')
  await until(async () => !await row('Workstation'))
  await waitFor('.server:has([aria-current="true"])', /This computer/)
  assert.equal(box.worker.servers.list().length, 1)
  assert.ok(ollama.requests.every(({ method }) => method === 'GET'))
})

test('Test connection shows the version or the reason and saves nothing', async t => {
  const { box, click, type, waitFor, orca } = await open(t)
  const other = await another(t, { version: '1.2.3' })
  await click('Add server')
  await type('address', other.url)
  await click('Test connection')
  await waitFor('.result', /Ollama 1\.2\.3 answers/)
  await type('address', '127.0.0.1:1')
  assert.equal(await box.page.$('.result p'), null)
  await click('Test connection')
  await waitFor('.result', /\w+ \w+/)
  await type('address', 'http://a b')
  await click('Test connection')
  await waitFor('[data-key="address"] .error', /\w+/)
  assert.equal(orca.data.storage.size, 0)
  assert.equal(box.requests.filter(r => r.name === 'server.save').length, 0)
})

test('a name in use is refused beside its field, which gets the focus', async t => {
  const { page, click, type, waitFor, value } = await open(t)
  await click('Add server')
  await type('address', 'gpu-box')
  await type('name', 'this computer')
  await click('Save server')
  await waitFor('[data-key="name"] .error', /already in use/)
  assert.equal(await page.evaluate(() => document.activeElement.name), 'name')
  assert.equal(await page.$eval('[name="name"]', node => document.getElementById(node.getAttribute('aria-describedby')).innerText), await page.$eval('[data-key="name"] .error', node => node.innerText))
  assert.equal(await value('address'), 'gpu-box')
})

test('a saved token shows as saved, can be replaced or removed, and is nowhere in the page', async t => {
  const other = await another(t, https(TOKEN))
  const { page, box, edit, click, type, dialog, row, until } = await open(t, { servers: [{ name: 'Proxy', address: other.url, token: TOKEN }] })
  await until(async () => /Running/.test(await row('Proxy')))
  await edit('Proxy')
  assert.match(await dialog(), /A token is saved\.\s*Replace\s*Remove/)
  assert.equal(await page.$('[name="token"]'), null)
  assert.ok(!(await page.content()).includes(TOKEN))
  assert.ok(!JSON.stringify(box.requests).includes(TOKEN))

  await click('Replace', 'dialog')
  await type('token', 'wrong')
  await click('Save server')
  await until(async () => /Sign-in needed/.test(await row('Proxy')))
  await edit('Proxy')
  await click('Remove', 'dialog')
  assert.match(await dialog(), /removed when you save/)
  await click('Keep it', 'dialog')
  await click('Remove', 'dialog')
  await click('Save server')
  await until(() => box.worker.servers.list()[1].hasToken === false)
  assert.equal(box.orca.data.secrets.size, 0)
})

test('a typed token goes when the address becomes another one', async t => {
  const other = await another(t, https(TOKEN))
  const { box, page, click, type, value, dialog, waitFor, until } = await open(t)
  await click('Add server')
  const { host, port } = new URL(other.url)
  // What is changed in `https://127.0.0.1:port/a`: from where to where, and what is typed there.
  const typed = `https://${host}/a`
  for (const [part, text, to] of [
    ['s:', ':', `http://${host}/a`], ['0.0', '0.9', `https://127.0.9.1:${port}/a`], [port.slice(-1), `${(Number(port) + 1) % 10}`, `https://127.0.0.1:${port.slice(0, -1)}${(Number(port) + 1) % 10}/a`], ['/a', '/b', `https://${host}/b`]
  ]) {
    await type('address', typed)
    await type('token', TOKEN)
    const at = part === port.slice(-1) ? typed.length - 3 : typed.lastIndexOf(part)
    await page.focus('[name="address"]')
    await page.$eval('[name="address"]', (node, from, to) => node.setSelectionRange(from, to), at, at + part.length)
    await page.keyboard.type(text)
    assert.equal(await value('address'), to)
    assert.equal(await value('token'), '', part)
    assert.match(await dialog(), /token was cleared/)
  }
  for (const name of ['Test connection', 'Save server']) {
    await type('address', name === 'Save server' ? '127.0.0.1:1' : other.url)
    await click(name)
    if (name === 'Test connection') await waitFor('.result', /token|sign/i)
    else await until(async () => await dialog() === '')
  }
  assert.ok(!JSON.stringify(box.requests).includes(TOKEN))
  await click('Add server')
  await type('address', other.url)
  assert.ok(other.requests.every(({ headers }) => !headers.authorization))

  await type('token', TOKEN)
  await click('Test connection')
  await waitFor('.result', /answers/)
})

test('a pasted token with a line break in it is refused, one at its end is not', async t => {
  const { page, click, value, text } = await open(t)
  await click('Add server')
  await page.focus('[name="token"]')
  const paste = text => page.$eval('[name="token"]', (node, text) => {
    const data = new DataTransfer()
    data.setData('text', text)
    // The browser puts in what was pasted only for a real paste.
    if (node.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))) node.value = text.replace(/[\r\n]/g, '')
  }, text)
  await paste(`${TOKEN.slice(0, 5)}\n${TOKEN.slice(5)}`)
  assert.equal(await value('token'), '')
  assert.match(await text('[data-key="token"] .error'), /line break/)
  assert.equal(await page.$eval('[data-key="token"] .error', node => node.getAttribute('aria-live')), 'polite')
  await page.keyboard.type('x')
  assert.equal(await page.$('[data-key="token"] .error'), null)
  await paste(`${TOKEN}\r\n`)
  assert.equal(await value('token'), TOKEN)
})

test('the way back from a new token to the saved one, or to none', async t => {
  const other = await another(t, https(TOKEN))
  const { box, page, edit, click, type, waitFor, dialog, until, row } = await open(t, { servers: [{ name: 'Proxy', address: other.url, token: TOKEN }] })
  await until(async () => /Running/.test(await row('Proxy')))
  await edit('Proxy')
  await click('Replace')
  await click('Keep the saved token')
  await waitFor('dialog', /A token is saved/)
  await click('Replace')
  await type('token', 'x')
  await type('address', `${other.url}/b`)
  await click('Save server')
  await waitFor('[data-key="token"] .error', /Enter a token/)
  await click('Keep the saved token')
  await click('Test connection')
  await waitFor('[data-key="saved"] .error', /earlier address/)
  assert.match(await page.$eval('[data-key="saved"] button', node => document.getElementById(node.getAttribute('aria-describedby')).innerText), /earlier address/)
  await click('Replace')
  await click('Remove the saved token')
  await click('Save server')
  await until(async () => await dialog() === '')
  assert.equal(box.worker.servers.list()[1].hasToken, false)
})

test('an error of a test is where the focus goes, and one of a derived name goes with the address', async t => {
  const { page, click, type, waitFor, text } = await open(t, { servers: [{ address: 'gpu-box' }] })
  await click('Add server')
  await type('address', 'not an address')
  await click('Test connection')
  await waitFor('[data-key="address"] .error', /./)
  assert.equal(await page.evaluate(() => document.activeElement.name), 'address')
  await type('address', 'gpu-box:1')
  await click('Save server')
  await waitFor('[data-key="name"] .error', /already in use/)
  await type('address', 'another-box:1')
  assert.equal(await text('[data-key="name"] .error'), '')
})

test('a test that is still running does not count for a token that was changed', async t => {
  const other = await another(t, https(TOKEN))
  const { box, edit, click, waitFor, text, until, row, sent } = await open(t, { servers: [{ name: 'Proxy', address: other.url, token: TOKEN }] })
  await until(async () => /Running/.test(await row('Proxy')))
  await edit('Proxy')
  let go
  box.hold = name => name === 'server.test' ? new Promise(resolve => { go = resolve }) : undefined
  await click('Test connection')
  await until(() => go)
  await click('Remove', 'dialog')
  go()
  await wait(50)
  assert.equal(await text('.result'), '')
  box.hold = undefined
  await click('Test connection')
  await waitFor('.result', /token|sign/i)
  assert.equal(sent('server.test'), 2)
})

test('a form that is being saved stays as it was sent, and a failure is seen without it', async t => {
  const { box, page, click, type, value, waitFor, until, dialog, row } = await open(t)
  let go
  box.hold = name => name === 'server.save' ? new Promise(resolve => { go = resolve }) : undefined
  await click('Add server')
  await type('address', '127.0.0.1:1')
  await type('name', 'First')
  await click('Save server')
  await until(() => go)
  await type('name', 'Second')
  assert.equal(await value('name'), 'First')
  go()
  await waitFor('.toast', /First is saved/)
  await until(() => row('First'))
  go = undefined
  await click('Add server')
  await type('address', '127.0.0.1:2')
  await type('name', 'first')
  await click('Save server')
  await until(() => go)
  await page.keyboard.press('Escape')
  await until(async () => await dialog() === '')
  go()
  await waitFor('.toast.bad', /already in use/)
})

test('what is too long for Orca is not sent', async t => {
  const { page, click, waitFor, sent } = await open(t)
  await click('Add server')
  await page.$eval('[name="name"]', node => { node.value = '€'.repeat(22_000) })
  await click('Save server')
  await waitFor('.result', /too long/)
  assert.equal(sent('server.save'), 0)
})

test('after a change of the destination a saved token is asked for again', async t => {
  const other = await another(t, https(TOKEN))
  const third = await another(t, https())
  const { edit, click, type, waitFor, until, row, page } = await open(t, { servers: [{ name: 'Proxy', address: other.url, token: TOKEN }] })
  await until(async () => /Running/.test(await row('Proxy')))
  await edit('Proxy')
  for (const address of [third.url, 'https://gpu-box', `${other.url}/a`]) {
    for (const name of ['Test connection', 'Save server']) {
      await type('address', address)
      assert.equal(await page.$('[data-key="saved"] .error'), null)
      await click(name)
      await waitFor('[data-key="saved"]', /Replace\s*Remove\s*The saved token belongs to the earlier address/)
    }
  }
  assert.equal(third.requests.length, 0)
})

test('a token at an address without https is refused before anything is sent', async t => {
  const other = await another(t)
  const { orca, click, type, waitFor } = await open(t)
  await click('Add server')
  for (const name of ['Test connection', 'Save server']) {
    await type('address', other.url)
    await type('token', TOKEN)
    await click(name)
    await waitFor('[data-key="token"] .error', /https:/)
  }
  assert.equal(other.requests.length, 0)
  assert.equal(orca.data.storage.size + orca.data.secrets.size, 0)
})

test('sign-in: a token is offered only where it can be used', async t => {
  const plain = await another(t, { behavior: { '*': { status: 401 } } })
  const proxy = await another(t, https(TOKEN))
  const { page, text, click, waitFor, type, until, row } = await open(t, { servers: [{ name: 'Plain', address: plain.url }, { name: 'Proxy', address: proxy.url }] })
  await until(async () => /Sign-in needed/.test(await row('Plain')) && /Sign-in needed/.test(await row('Proxy')))
  await page.click('.server:nth-child(2) .server-main')
  await waitFor('.empty', /Plain: Sign-in needed[^]*https/)
  assert.ok(!/Enter token/.test(await text('.empty')))
  await page.click('.server:nth-child(3) .server-main')
  await waitFor('.empty', /Proxy: Sign-in needed/)
  await click('Enter token')
  assert.equal(await page.evaluate(() => document.activeElement.name), 'token')
  await type('token', TOKEN)
  await page.keyboard.press('Enter')
  await until(async () => /Running/.test(await row('Proxy')))
})

test('every state other than Running names its reason and a next step', async t => {
  const { page, text, ollama, waitFor, until, row } = await open(t, { ...FAST, speed: 1, local: { version: '0.4.7' }, servers: [{ name: 'Web', address: (await another(t, { behavior: { '*': { text: '<b>hi</b>' } } })).url }] })
  await waitFor('.empty', /This computer: Too old[^]*0\.5\.0[^]*Update Ollama[^]*Try again/)
  await ollama.close()
  await waitFor('.empty', /This computer: Not running[^]*Start Ollama[^]*Try again/)
  await until(async () => /Not Ollama/.test(await row('Web')))
  await page.click('.server:nth-child(2) .server-main')
  await waitFor('.empty', /Web: Not Ollama[^]*Check the address[^]*Edit server[^]*Try again/)
  assert.equal(await page.$('main b'), null)
  assert.ok(await text('.empty'))
})

test('a button that stays keeps the focus when the reason changes', async t => {
  const other = await another(t, { tls: https().tls, behavior: { '*': { status: 500 } } })
  const { page, waitFor } = await open(t, { ...FAST, speed: 1, servers: [{ name: 'Proxy', address: other.url }] })
  await page.click('.server:nth-child(2) .server-main')
  await waitFor('.empty', /Proxy: Not answering[^]*Try again/)
  await page.focus('.empty button')
  const focused = () => page.evaluate(() => document.activeElement.innerText.trim())
  other.behavior['*'] = { status: 401 }
  await waitFor('.empty', /Enter token[^]*Try again/)
  assert.equal(await focused(), 'Try again')
  other.behavior['*'] = { status: 500 }
  await waitFor('.empty', /Not answering/)
  assert.equal(await focused(), 'Try again')
})

test('an open menu knows a new name, and closes when the panel changes its size', async t => {
  const { page, box, at: [at], click, waitFor, until, row, value, dialog } = await open(t, { servers: [{ name: 'Old', address: '127.0.0.1:1' }] })
  await click('Actions for Old')
  await box.worker.servers.save({ ...at, input: { kind: 'address', name: 'New', address: '127.0.0.1:1' } })
  await until(() => row('New'))
  assert.equal(await page.$eval('[role="menu"]', node => node.getAttribute('aria-label')), 'Actions for New')
  await click('Edit')
  await waitFor('dialog', /Edit server/)
  assert.equal(await value('name'), 'New')
  await page.keyboard.press('Escape')
  await until(async () => await dialog() === '')
  await page.setViewport({ width: 700, height: 600 })
  await click('Actions for New')
  await page.setViewport({ width: 280, height: 600 })
  await until(async () => !await page.$('[role="menu"]:popover-open'))
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Actions for New')

  await click('Actions for New')
  const moved = await box.worker.servers.save({ ...at, input: { kind: 'address', name: 'Newer', address: '127.0.0.1:2' } })
  await until(() => row('Newer'))
  assert.equal(await page.$('[role="menu"]:popover-open'), null)
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Actions for Newer')

  await click('Actions for Newer')
  await box.worker.servers.remove(moved.id, moved.dest)
  await until(async () => !await row('Newer'))
  assert.equal(await page.$('[role="menu"]:popover-open'), null)
})

// Look and keyboard

const LONG = 'A-server-with-a-name-of-sixty-characters-without-one-space-60'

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

async function readable(page, where) {
  for (const theme of ['light', 'dark']) {
    await page.evaluate(name => window.setTheme(name), theme)
    const all = await contrasts(page)
    assert.ok(all.length > 3)
    assert.deepEqual(all.filter(({ ratio }) => ratio < 4.5), [], `${where}, ${theme}`)
  }
}

const roles = ['button', 'textbox', 'link', 'menuitem', 'combobox', 'checkbox', 'radio']
async function named(page, where) {
  const session = await page.createCDPSession()
  const { nodes } = await session.send('Accessibility.getFullAXTree')
  await session.detach()
  const controls = nodes.filter(({ ignored, role }) => !ignored && roles.includes(role?.value))
  assert.ok(controls.length > 1, where)
  assert.deepEqual(controls.filter(({ name }) => !name?.value).map(({ role }) => role.value), [], where)
}

// Goes through the page with Tab and gives the name of each control, once around.
async function tabThrough(page) {
  const seen = []
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab')
    const { name, ring, inside, first } = await page.evaluate(() => {
      const node = document.activeElement
      if (node === document.body) return {}
      const { outlineStyle, outlineWidth, outlineColor } = getComputedStyle(node)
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

test('no width scrolls sideways, and texts can be read in both themes', async t => {
  const servers = [{ name: LONG, address: 'https://a-host-with-a-long-name.example.com:1/ollama' }, { name: 'B', address: '127.0.0.1:1' }]
  const { page, until, row, edit, click, waitFor } = await open(t, { servers, local: { version: `0.40.25-${'x'.repeat(300)}` } })
  await until(async () => /Not answering/.test(await row(LONG)))
  const wide = () => page.evaluate(() => [...document.querySelectorAll('html, main, dialog')].filter(node => node.scrollWidth > node.clientWidth).map(node => node.tagName))
  const shot = async name => {
    for (const theme of ['dark', 'light']) {
      await page.evaluate(name => window.setTheme(name), theme)
      await page.screenshot({ path: new URL(`servers-${name}-${theme}.png`, out).pathname.replace(/^\/(?=\w:)/, '') })
    }
  }
  for (const width of [280, 400, 700]) {
    await page.setViewport({ width, height: 720 })
    await page.click('.server:nth-child(1) .server-main')
    await waitFor('.server:has([aria-current="true"])', /This computer/)
    await shot(`list-${width}`)
    await page.click('.server:nth-child(2) .server-main')
    await waitFor('.empty', /Not answering/)
    assert.deepEqual(await wide(), [], `${width}`)
    assert.ok(await page.$$eval('.server', rows => rows.every(row => row.querySelector('.meta').getBoundingClientRect().right <= row.querySelector('.icon-button').getBoundingClientRect().left && [...row.querySelectorAll('.meta > *')].every(fact => fact.scrollWidth <= fact.clientWidth + 1))))
    await shot(`error-${width}`)
    await readable(page, `list ${width}`)
    await click(`Actions for ${LONG}`)
    await shot(`menu-${width}`)
    await page.keyboard.press('Escape')
    await edit(LONG)
    await click('Test connection')
    await waitFor('.result', /\w/)
    assert.deepEqual(await wide(), [], `form ${width}`)
    await shot(`form-${width}`)
    await readable(page, `form ${width}`)
    await page.keyboard.press('Escape')
    await click(`Actions for ${LONG}`)
    await click('Remove')
    assert.deepEqual(await wide(), [], `confirmation ${width}`)
    await shot(`remove-${width}`)
    await readable(page, `confirmation ${width}`)
    await page.keyboard.press('Escape')
  }
})

test('every control has a name, a visible focus and a place in the order', async t => {
  const { page, click, edit } = await open(t, { servers: [{ name: 'GPU box', address: '127.0.0.1:1' }] })
  await named(page, 'list')
  const all = await tabThrough(page)
  assert.deepEqual(all.map(({ name }) => name.split('\n')[0]).slice(0, 6), ['Add server', 'Refresh', 'This computer', 'Actions for This computer', 'GPU box', 'Actions for GPU box'])
  assert.deepEqual(all.filter(({ ring }) => !ring), [])
  await click('Actions for GPU box')
  await named(page, 'menu')
  await page.keyboard.press('Escape')
  await edit('GPU box')
  await named(page, 'form')
  const inside = await tabThrough(page)
  assert.deepEqual(inside.map(({ name }) => name).sort(), ['Close', 'Save server', 'Test connection', 'address', 'name', 'token'])
  assert.deepEqual(inside.filter(({ ring, inside }) => !ring || !inside), [])
})

test('with the keyboard alone: menu, dialog, Escape and back', async t => {
  const { page, dialog, waitFor, until } = await open(t, { servers: [{ name: 'GPU box', address: '127.0.0.1:1' }] })
  const focus = () => page.evaluate(() => document.activeElement.getAttribute('aria-label') ?? document.activeElement.innerText ?? '')
  const { keyboard } = page
  for (let i = 0; i < 6; i++) await keyboard.press('Tab')
  assert.equal(await focus(), 'Actions for GPU box')
  await keyboard.press('Enter')
  assert.equal(await focus(), 'Check again')
  await keyboard.press('ArrowUp')
  assert.equal(await focus(), 'Remove')
  await keyboard.press('ArrowDown')
  await keyboard.press('ArrowDown')
  assert.equal(await focus(), 'Edit')
  await keyboard.press('Escape')
  assert.equal(await page.$('[role="menu"]:popover-open'), null)
  assert.equal(await focus(), 'Actions for GPU box')
  await keyboard.press('Enter')
  await keyboard.press('ArrowDown')
  await keyboard.press('Enter')
  await waitFor('dialog', /Edit server/)
  await keyboard.press('Escape')
  await until(async () => await dialog() === '')
  assert.equal(await focus(), 'Actions for GPU box')
})

test('a redraw keeps the focus, what is typed and an open menu', async t => {
  const { page, worker, click, type, value } = await open(t, { ...FAST, speed: 1, servers: [{ name: 'GPU box', address: '127.0.0.1:1' }] })
  await click('Actions for GPU box')
  await wait(100)
  worker.state.changed()
  await wait(50)
  assert.equal(await page.$eval('[aria-label="Actions for GPU box"]', node => node.getAttribute('aria-expanded')), 'true')
  assert.equal(await page.evaluate(() => document.activeElement.innerText), 'Check again')
  await page.click('[aria-label="Actions for GPU box"]')
  assert.equal(await page.$('[role="menu"]:popover-open'), null)
  await click('Add server')
  await type('address', 'gpu')
  worker.state.changed()
  await wait(50)
  assert.equal(await value('address'), 'gpu')
  assert.equal(await page.evaluate(() => document.activeElement.name), 'address')
})

// A worker that Orca starts again

test('a page goes on with a new worker whose revision is lower', async t => {
  const { box, row, until, page, waitFor } = await open(t, { ...FAST })
  for (let i = 0; i < 50; i++) box.worker.state.changed()
  await wait(50)
  const { data } = box.orca
  await box.restart({}, async () => {
    data.storage.set('servers', { v: 1, selected: 'local', loose: [], servers: [{ id: 'x', kind: 'address', name: 'New', url: 'http://127.0.0.1:1', dest: 'd' }] })
  })
  await until(() => row('New'))
  assert.equal(box.worker.state.pages(), 1)
  await until(async () => /Not answering/.test(await row('New')))
  assert.equal(await page.$('.notice'), null)

  const { orca } = box
  box.orca = { request: async () => { throw new Error('unavailable') } }
  await waitFor('.notice', /does not answer/)
  box.orca = orca
  await until(async () => !await page.$('.notice'))
})

test('neither the list nor a late answer of the earlier worker is shown', async t => {
  const { box, page, row, until } = await open(t, { ...FAST, servers: [{ name: 'Old', address: '127.0.0.1:1' }] })
  await until(() => row('Old'))
  const chosen = () => page.$eval('.server.chosen .server-name', node => node.innerText).catch(() => null)
  let late
  box.hold = (name, input) => {
    if (name === 'select') return 'lost'
    if (name === 'state' && input.worker === null) return new Promise(resolve => { late = resolve })
  }
  await page.click('.server:nth-child(2) .server-main')
  await until(async () => late && await chosen() === 'Old')
  let go
  const list = new Promise(resolve => { go = resolve })
  box.hold = (name, input) => name === 'list' && input.kind === 'servers' ? list : undefined
  const { data } = box.orca
  const before = box.requests.length
  await box.restart({}, async () => {
    data.storage.set('servers', { v: 1, selected: 'local', loose: [], servers: [{ id: 'x', kind: 'address', name: 'New', url: 'http://127.0.0.1:2', dest: 'd' }] })
  })
  await until(() => box.requests.slice(before).some(({ name, input }) => name === 'list' && input.kind === 'servers'))
  await wait(30)
  assert.equal(await row('Old'), undefined)
  go()
  await until(async () => await row('New') && await chosen() === 'This computer')
  await page.evaluate(() => {
    window.gone = 0
    new MutationObserver(() => { if (document.querySelector('.server.chosen .server-name')?.innerText !== 'This computer') window.gone++ }).observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true })
  })
  late()
  await wait(100)
  assert.equal(await page.evaluate(() => window.gone), 0)
})

test('a menu that opens while another one is open is the one that follows its server', async t => {
  const { page, box, at: [, two], click, until, row } = await open(t, { servers: [{ name: 'One', address: '127.0.0.1:1' }, { name: 'Two', address: '127.0.0.1:2' }] })
  await click('Actions for One')
  await page.evaluate(() => document.querySelector('[aria-label="Actions for Two"]').click())
  assert.deepEqual(await page.$$eval('[aria-expanded="true"]', all => all.map(node => node.getAttribute('aria-label'))), ['Actions for Two'])
  await box.worker.servers.remove(two.id, two.dest)
  await until(async () => !await row('Two'))
  assert.equal(await page.$('[role="menu"]:popover-open'), null)
})

test('models are not shown under the earlier address of their server', async t => {
  const other = await another(t, { models: [model('mine')] })
  const { box, page, at: [at], click, until, text } = await open(t, { ...FAST, servers: [{ name: 'Moved', address: '127.0.0.1:1' }] })
  await page.click('.server:nth-child(2) .server-main')
  await until(async () => /Moved: Not answering/.test(await text('.empty')))
  let go
  await click('Actions for Moved')
  box.hold = (name, input) => name === 'list' && input.kind === 'servers' ? new Promise(resolve => { go = resolve }) : undefined
  await box.worker.servers.save({ ...at, input: { kind: 'address', name: 'Moved', address: other.url } })
  await until(() => go)
  await wait(50)
  assert.equal(await text('.empty'), '')
  assert.equal(await page.$('[role="menu"]:popover-open'), null)
  box.hold = undefined
  go()
  await until(async () => /1 model/.test(await text('.server:nth-child(2)')))
})

test('a list that is refused or replaced is not asked for in a loop', async t => {
  const { box, until, row } = await open(t, { ...FAST, speed: 1 })
  const lists = () => box.requests.filter(({ name, input }) => name === 'list' && input.kind === 'servers').length
  const { request } = box.orca
  for (const answer of [{ ok: false, error: { field: null, message: 'no' } }, { ok: true, serverId: null, dest: null, version: 'another', items: [], next: null }]) {
    box.orca.request = async (name, input, options) => name === 'list' && input.kind === 'servers' ? answer : request(name, input, options)
    const before = lists()
    await box.worker.servers.save({ id: null, dest: null, input: { kind: 'address', name: `S${before}`, address: `127.0.0.1:${before}` } })
    await wait(300)
    assert.ok(lists() - before < 12, `${lists() - before} requests`)
    box.orca.request = request
    await until(() => row(`S${before}`))
  }
})

test('a list whose parts come from two workers is read again', async t => {
  const servers = Array.from({ length: 300 }, (_, i) => ({ id: `s${i}`, kind: 'address', name: `S${i}`, url: `http://s${i}.test`, dest: `d${i}` }))
  const orca = fakeOrca()
  orca.data.storage.set('servers', { v: 1, selected: 'local', loose: [], servers })
  // Long reasons make more than one part of the list.
  const connect = async () => { throw Object.assign(new Error('€'.repeat(2000)), { kind: 'server' }) }
  const { box, page, until } = await open(t, { ...FAST, orca, connect })
  await until(() => box.requests.some(({ name, input }) => name === 'list' && input.kind === 'servers' && input.from > 0))
  let restarted
  box.hold = (name, input, value) => {
    if (name !== 'list' || input.kind !== 'servers' || value.next === null || restarted) return
    restarted = box.restart({}, async () => {
      orca.data.storage.set('servers', { v: 1, selected: 'local', loose: [], servers: [...servers].reverse() })
    })
  }
  await box.reload()
  await until(() => Boolean(restarted))
  await restarted
  const names = () => page.$$eval('.server-name', all => all.map(node => node.innerText))
  await until(async () => (await names())[1] === 'S299')
  assert.deepEqual(await names(), ['This computer', ...servers.map(({ name }) => name).reverse()])
})

test('an action without an answer is not sent again, and the page reads the state', async t => {
  const { box, click, type, waitFor, sent, until, row } = await open(t)
  box.hold = name => name === 'server.save' ? 'lost' : undefined
  await click('Add server')
  await type('address', '127.0.0.1:1')
  await type('name', 'Lost')
  const states = box.requests.filter(({ name, input }) => name === 'state' && input.worker === null).length
  await click('Save server')
  await waitFor('.result', /may have been carried out/)
  await until(() => row('Lost'))
  await wait(100)
  assert.equal(sent('server.save'), 1)
  assert.ok(box.requests.filter(({ name, input }) => name === 'state' && input.worker === null).length > states)
})

test('a page that was paused for 3 minutes is up to date within 3 seconds', async t => {
  const { page, box, ollama, until, waitFor, text } = await open(t, { ...FAST, local: { models: [model('one')] } })
  await waitFor('.server', /1 model/)
  const session = await page.createCDPSession()
  let thaw
  const frozen = new Promise(resolve => { thaw = resolve })
  box.hold = () => frozen // DevTools hands over answers to a frozen page, too
  await session.send('Page.setWebLifecycleState', { state: 'frozen' })
  await until(() => box.worker.state.pages() === 0, 'the worker never noticed')
  await wait(500)
  ollama.models.push(model('two'))
  ollama.behavior['*'] = { delay: 300 }
  await session.send('Page.setWebLifecycleState', { state: 'active' })
  box.hold = undefined
  thaw()
  const start = Date.now()
  await waitFor('.server', /1 model\s+0 in memory\s+as of \d/)
  await until(async () => /2 models/.test(await text('.server')) && !/as of/.test(await text('.server')))
  assert.equal(box.worker.state.pages(), 1)
  assert.ok(Date.now() - start < 3000, `${Date.now() - start} ms`)
})
