// The panel offers the SSH hosts that Orca is connected to, and Add opens the form for one.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { model } from './fake-ollama.mjs'
import { connected, orcaLine } from './fake-orca.mjs'
import { fakeSsh } from './fake-ssh.mjs'
import { FAST, another, named, open, picture, readable, wide } from './panel.mjs'

const LINE = 'Orca gave only this name. The SSH settings of this computer decide which machine it is.'
const REAL = { timings: undefined, speed: 1 } // the plugin's own times, where a test measures one
// Servers are checked rarely, so that a count of what was asked does not depend on the time.
const QUIET = { ...FAST, timings: { ...FAST.timings, memoryMs: 60_000, checkMs: 60_000 } }

const offered = page => page.$$eval('.offer .server-name', nodes => nodes.map(node => node.innerText))
const heading = page => page.$eval('[data-key="offers"] h2', node => node.innerText).catch(() => null)
const chosen = page => page.$eval('.server.chosen .server-name', node => node.innerText)
const focused = page => page.evaluate(() => {
  const node = document.activeElement
  return node.getAttribute('aria-label') ?? (node.name || node.innerText?.trim() || node.tagName)
})
const offers = (one, ...names) => one.until(async () => (await offered(one.page)).join() === names.join(), `the offers never were ${names.join(', ') || 'gone'}`)
const offersList = ({ name, input }) => name === 'list' && input.kind === 'offers'
const refusal = retryAfterMs => Object.assign(new Error('rate_limited'), { code: 'rate_limited', retryAfterMs })
const sshServer = (host, name = '') => ({ id: null, dest: null, input: { kind: 'ssh', name, host, port: '11434' } })

// An answer that a test keeps back. Every one is let go when the test ends.
function gate(t) {
  const held = Promise.withResolvers()
  t.after(() => held.resolve())
  return held
}

// The panel on a computer whose SSH settings name `names`, with a stand-in for Orca's command line (`says`, or with
// `held` nothing until the test says so) and for the SSH client. Port 11434 of every host is the stand-in Ollama `far`, so that
// no test reaches an Ollama of this machine. `saved` are hosts that have a server before the panel opens.
async function offering(t, { names = ['box'], says = connected('box'), held, hosts, saved = [], servers = [], ...options } = {}) {
  const far = await another(t, { models: [model('far-model')] })
  const ssh = fakeSsh({ hosts, ports: { 11434: far.port } })
  const home = mkdtempSync(join(tmpdir(), 'ollama-manager-home-'))
  mkdirSync(join(home, '.ssh'))
  writeFileSync(join(home, '.ssh', 'config'), names.map(name => `Host ${name}\n`).join(''))
  const runOrca = orcaLine(held ? undefined : says)
  const all = [...servers, ...saved.map(host => ({ kind: 'ssh', host, port: '11434' }))]
  const panel = await open(t, { ...FAST, ssh: { program: ssh.program, home }, runOrca, servers: all, ...options })
  t.after(() => {
    ssh.remove()
    rmSync(home, { recursive: true, force: true, maxRetries: 20 })
  })
  return { ...panel, far, ssh, runOrca }
}

async function choose({ page, until, row }, name) {
  await until(() => row(name))
  await page.evaluate(name => [...document.querySelectorAll('.server-main')].find(node => node.querySelector('.server-name').innerText === name).click(), name)
}

async function tabTo(page, name) {
  for (let i = 0; i < 80; i++) {
    await page.keyboard.press('Tab')
    if (await focused(page) === name) return
  }
  assert.fail(`Tab never came to ${name}`)
}

// Opens the form of an offered host as a person without a pointer does.
async function addByKeyboard({ page }, name) {
  await tabTo(page, `Add ${name}`)
  await page.keyboard.press('Enter')
  await page.waitForSelector('dialog')
}
async function add({ page, click }, name) {
  await click(`Add ${name}`)
  await page.waitForSelector('dialog')
}
const closed = page => page.waitForSelector('dialog', { hidden: true })

// Notes each host that the page shows among the offers, however briefly.
const watchOffers = page => page.evaluate(() => {
  window.shown = new Set()
  new MutationObserver(() => {
    for (const node of document.querySelectorAll('.offer .server-name')) window.shown.add(node.textContent)
  }).observe(document.body, { childList: true, subtree: true, characterData: true })
})
const shown = page => page.evaluate(() => [...window.shown])

// Counts the moments in which a row, a section or the dialog left and nothing had the focus.
const watchFocus = page => page.evaluate(() => {
  window.lost = 0
  new MutationObserver(records => {
    const left = records.some(({ removedNodes }) => [...removedNodes].some(node => node.nodeType === Node.ELEMENT_NODE && (node.matches('dialog, li, section') || node.querySelector('li'))))
    if (left && document.activeElement === document.body) window.lost++
  }).observe(document.body, { childList: true, subtree: true })
})
const lost = page => page.evaluate(() => window.lost)

// R1-S1

for (const width of [280, 400]) {
  test(`a host that Orca is connected to is offered within 2 seconds of Orca’s answer, at ${width} pixels`, async t => {
    const other = await another(t, { models: [model('other-model')] })
    const panel = await offering(t, { ...REAL, held: true, width, servers: [{ address: other.url, name: 'Other' }] })
    const { page, runOrca, until, text } = panel
    await choose(panel, 'Other')
    await until(async () => await chosen(page) === 'Other')
    await until(() => runOrca.calls.length)
    assert.equal(await heading(page), null)
    const start = Date.now()
    runOrca.release(connected('box'))
    await until(async () => await heading(page) === 'Connected in Orca' && (await offered(page)).join() === 'box' && await page.$('button[aria-label="Add box"]'))
    assert.ok(Date.now() - start <= 2000, `${Date.now() - start} ms`)
    assert.match(await text('.offer'), /In your SSH settings/)
    assert.equal(await chosen(page), 'Other')
    assert.deepEqual(await wide(page), [])
    await readable(page, `the offers at ${width} pixels`)
    await named(page, `the offers at ${width} pixels`)
    await picture(page, `offers-${width}`)
  })
}

test('a host that has a server when the panel opens is not offered', async t => {
  const { page, runOrca, until, row } = await offering(t, { saved: ['box'] })
  await until(() => row('box'))
  await until(() => runOrca.calls.length)
  await wait(300)
  assert.deepEqual([await heading(page), await offered(page)], [null, []])
})

// R1-S6

test('the servers are listed and can be used while Orca has not answered', async t => {
  const other = await another(t, { models: [model('other-model')] })
  const panel = await offering(t, { held: true, servers: [{ address: other.url, name: 'Other' }] })
  const { page, runOrca, until, row, waitFor } = panel
  await until(() => runOrca.calls.length)
  await until(async () => /Running/.test(await row('Other')))
  await choose(panel, 'Other')
  await waitFor('main', /other-model/)
  assert.equal(await heading(page), null)
  runOrca.release(connected('box'))
  await offers(panel, 'box')
})

// R1-S7

test('a panel that opens in another window shows no host that a closed panel was offered', async t => {
  const first = await offering(t)
  const { box, runOrca, until } = first
  await offers(first, 'box')
  await first.page.close() // as Orca closes one: nothing that it asked is ended
  runOrca.says = undefined
  const { request } = box.orca
  let counts = false
  let refused = 0
  box.orca.request = (name, input, options) => {
    if (name === 'present' && options.panel !== 'panel') {
      if (!refused++) return Promise.reject(refusal(400)) // so that it has the state before the worker knows it
      counts = true
    }
    return request(name, input, options)
  }
  const list = gate(t)
  const second = await first.second({
    script: () => new MutationObserver(() => { if (document.querySelector('[data-key="offers"]')) window.sawOffers = true }).observe(document, { childList: true, subtree: true }),
    hold: async (name, input) => { if (counts && offersList({ name, input })) await list.promise }
  })
  await until(() => runOrca.calls.length === 2)
  await wait(300)
  assert.equal(await second.page.evaluate(() => window.sawOffers), undefined, 'a host showed before a read for this panel had answered')
  runOrca.release(connected('box'))
  await until(() => second.requests.some(offersList))
  await wait(100)
  assert.equal(await heading(second.page), null) // it asked for the list, which is on its way
  list.resolve()
  await offers(second, 'box')
})

// R1-S10

test('a panel that opens in a second window empties the offers of the first until its own read has answered', async t => {
  const other = await another(t, { models: [model('other-model')] })
  const first = await offering(t, { servers: [{ address: other.url, name: 'Other' }] })
  const { runOrca } = first
  await offers(first, 'box')
  runOrca.says = undefined
  const second = await first.second()
  await offers(first)
  for (const one of [first, second]) {
    await choose(one, 'Other')
    await one.waitFor('main', /other-model/)
    assert.equal(await heading(one.page), null)
  }
  runOrca.release(connected('box'))
  for (const one of [first, second]) await offers(one, 'box')
})

test('an answer to an older question does not bring back what a second window emptied', async t => {
  const first = await offering(t, { names: ['box', 'old'] })
  const { box, page, runOrca, until, click } = first
  await offers(first, 'box')
  await watchOffers(page)
  const older = gate(t)
  box.hold = async (name, input, value) => { if (offersList({ name, input }) && value.items.some(({ name }) => name === 'old')) await older.promise }
  const asked = box.requests.filter(offersList).length
  runOrca.says = connected('box', 'old')
  await click('Refresh')
  await until(() => box.requests.filter(offersList).length > asked)
  runOrca.says = undefined
  const second = await first.second()
  await offers(first) // as soon as it has the state
  older.resolve()
  await wait(300)
  assert.deepEqual([await heading(page), await heading(second.page), await shown(page)], [null, null, []])
  runOrca.release(connected('box'))
  for (const one of [first, second]) await offers(one, 'box')
})

test('a window that never got the empty list drops its offers with the state of a later opening, and reads at once what that state names', async t => {
  const first = await offering(t, { names: ['box', 'old', 'new'] })
  const { box, page, runOrca, until, click } = first
  await offers(first, 'box')
  await watchOffers(page)
  const [older, further] = [gate(t), gate(t)]
  const { opening } = box.worker.state.list('offers')
  let named // the version of the offers in the first state of the later opening that names any
  box.hold = async (name, input, value) => {
    if (offersList({ name, input }) && value.items.some(({ name }) => name === 'old')) await older.promise
    if (name !== 'state' || value.lists.offers.opening === opening) return
    if (!value.lists.offers.count) return 'lost'
    if (named) await further.promise
    else named = value.lists.offers.version
  }
  const asked = box.requests.filter(offersList).length
  runOrca.says = connected('box', 'old')
  await click('Refresh')
  await until(() => box.requests.filter(offersList).length > asked)
  let answered
  runOrca.says = () => {
    answered = Date.now()
    return connected('new')
  }
  await first.second()
  // It asks for the list of that state while the answer to the older question is still on its way.
  await until(() => named && box.requests.some(request => offersList(request) && request.input.version === named))
  await offers(first, 'new')
  assert.ok(Date.now() - answered <= 2000, `${Date.now() - answered} ms`)
  older.resolve()
  await wait(300)
  assert.deepEqual([await offered(page), (await shown(page)).filter(name => name !== 'new')], [['new'], []])
})

// R1-S5

test('Refresh in one window brings what Orca says now to every window, and nothing else reads it again', async t => {
  const other = await another(t)
  const first = await offering(t, { names: ['box', 'old'], says: connected('old'), servers: [{ address: other.url, name: 'Other' }] })
  const { runOrca } = first
  const second = await first.second()
  const both = [first, second]
  for (const one of both) await offers(one, 'old')
  const reads = runOrca.calls.length
  runOrca.says = connected('box')
  await first.menu('Other')
  await first.click('Check again')
  await wait(300)
  for (const one of both) assert.deepEqual(await offered(one.page), ['old'])
  assert.equal(runOrca.calls.length, reads)
  await second.click('Refresh')
  for (const one of both) await offers(one, 'box')
  assert.equal(runOrca.calls.length, reads + 1)
})

// R1-S8

test('20 hosts are offered in the order of their names, and a line counts the rest', async t => {
  const names = [...Array.from({ length: 23 }, (_, i) => `a${String(i + 1).padStart(2, '0')}`), 'box', 'Zebra']
  const panel = await offering(t, { names, says: connected(...names.toReversed()) })
  const { page, box, text, until } = panel
  const first = names.slice(0, 20)
  const line = () => text('[data-key="offers"] > .hint')
  await offers(panel, ...first)
  assert.equal(await line(), '5 more are not shown. They can be added with Add server.')
  assert.deepEqual(await wide(page), [])
  const { id, dest } = await box.worker.servers.save(sshServer('a05'))
  await offers(panel, ...first.filter(name => name !== 'a05'), 'a21')
  await until(async () => /^4 more/.test(await line()))
  await box.worker.servers.remove(id, dest)
  await offers(panel, ...first)
  await until(async () => /^5 more/.test(await line()))
})

// R1-S9

test('a host leaves the offers of every window within 3 seconds of getting a server, and is back as soon after losing it', async t => {
  const first = await offering(t, REAL)
  const { runOrca } = first
  const second = await first.second()
  const both = [first, second]
  for (const one of both) await offers(one, 'box')
  const reads = runOrca.calls.length
  await first.click('Add server')
  await first.page.click('[name="kind"][value="ssh"]')
  await first.type('host', 'box')
  let start = Date.now()
  await first.page.keyboard.press('Enter')
  for (const one of both) await offers(one)
  assert.ok(Date.now() - start <= 3000, `${Date.now() - start} ms`)
  await first.until(async () => /Running/.test(await first.row('box')), 'box never ran') // its menu closes when what it offers changes
  await first.click('Actions for box')
  await first.click('Remove')
  await first.page.waitForSelector('dialog')
  start = Date.now()
  await first.click('Remove server', 'dialog')
  for (const one of both) await offers(one, 'box')
  assert.ok(Date.now() - start <= 3000, `${Date.now() - start} ms`)
  assert.equal(runOrca.calls.length, reads)
})

// R2-S1

test('Add opens the form for a new SSH server with the host filled in, and adds nothing', async t => {
  const panel = await offering(t)
  const { page, box, ssh, far, value, dialog } = panel
  await offers(panel, 'box')
  await addByKeyboard(panel, 'box')
  assert.deepEqual([await page.$eval('[name="kind"]:checked', node => node.value), await value('host'), await value('port')], ['ssh', 'box', '11434'])
  assert.ok((await dialog()).includes(LINE))
  // It is read out with the field that it is about.
  assert.ok(await page.$eval('[name="host"]', (node, line) => node.getAttribute('aria-describedby').split(' ').some(id => document.getElementById(id).innerText === line), LINE))
  assert.equal(await focused(page), 'host')
  assert.deepEqual(await wide(page), [])
  await readable(page, 'the form of an offered host')
  await named(page, 'the form of an offered host')
  await picture(page, 'offer-form')
  assert.deepEqual(await offered(page), ['box']) // behind the form
  await page.keyboard.press('Escape')
  await closed(page)
  await add(panel, 'box') // with the pointer
  assert.deepEqual([await value('host'), await value('port')], ['box', '11434'])
  assert.deepEqual([box.worker.servers.list().length, ssh.runs().length, far.requests.length], [1, 0, 0])
})

// R2-S2

test('saving the form as it opened adds the host as a server, which is offered no longer', async t => {
  const panel = await offering(t)
  const { page, box, until, row, menu, waitFor } = panel
  await offers(panel, 'box')
  await add(panel, 'box')
  await page.keyboard.press('Enter')
  await waitFor('#toasts', /box is saved/)
  await until(async () => /Running/.test(await row('box')) && /0\.40\.25/.test(await row('box')))
  const { kind, sshHost, sshUser, port } = box.worker.servers.list()[1]
  assert.deepEqual({ kind, sshHost, sshUser, port }, { kind: 'ssh', sshHost: 'box', sshUser: undefined, port: 11434 })
  await offers(panel)
  assert.equal(await chosen(page), 'This computer')
  assert.deepEqual((await menu('box')).slice(-2), ['Edit', 'Remove'])
  await page.keyboard.press('Escape')
  await choose(panel, 'box')
  await waitFor('main', /far-model/)
})

test('a host whose key this computer does not know is added, and says why it is not connected', async t => {
  const panel = await offering(t, { hosts: { box: { refuse: 'unknown' } } })
  const { page, until, row, waitFor, text } = panel
  await offers(panel, 'box')
  await add(panel, 'box')
  await page.keyboard.press('Enter')
  await until(async () => /Not connected/.test(await row('box')))
  await offers(panel)
  await choose(panel, 'box')
  await waitFor('.empty', /does not know the host key/)
  assert.match(await text('.empty .command'), /ssh/)
})

// R2-S3

test('closing the form adds nothing, and a form that was changed saves what it shows', async t => {
  const panel = await offering(t, { names: ['box', 'elsewhere'] })
  const { page, box, far, type, until, row } = panel
  await offers(panel, 'box')
  await add(panel, 'box')
  await page.keyboard.press('Escape')
  await closed(page)
  assert.deepEqual([box.worker.servers.list().length, await offered(page)], [1, ['box']])
  await add(panel, 'box')
  assert.ok(await page.$eval('dialog', (node, line) => node.innerText.includes(line), LINE))
  await type('host', 'elsewhere')
  assert.ok(await page.$eval('dialog', (node, line) => !node.innerText.includes(line), LINE), 'the line is about the name that Orca gave')
  assert.ok(await page.$eval('[name="host"]', (node, line) => node.getAttribute('aria-describedby').split(' ').every(id => document.getElementById(id).innerText !== line), LINE), 'and is not read out either')
  await type('port', String(far.port))
  await type('name', 'Mine')
  await page.keyboard.press('Enter')
  await until(async () => /Running/.test(await row('Mine')))
  const { sshHost, port, name } = box.worker.servers.list()[1]
  assert.deepEqual({ sshHost, port, name }, { sshHost: 'elsewhere', port: far.port, name: 'Mine' })
  assert.deepEqual(await offered(page), ['box'])
})

// R2-S4

test('an offered host is not contacted in 10 minutes, also when its form is opened and closed', async t => {
  const panel = await offering(t, QUIET)
  const { page, ssh, far } = panel
  await offers(panel, 'box')
  await add(panel, 'box')
  await page.keyboard.press('Escape')
  await closed(page)
  await wait(6000) // where a second takes 10 ms
  assert.deepEqual([ssh.runs().length, far.requests.length, await offered(page)], [0, 0, ['box']])
})

test('with a server that is reached through an offered host, as much is started and asked as without the offer', async t => {
  const counts = []
  for (const says of [connected('box'), connected()]) {
    const panel = await offering(t, { ...QUIET, says, names: ['box', 'inner'], hosts: { inner: { config: { proxyjump: 'box' } } } })
    const { page, box, ssh, far, waitFor } = panel
    await box.worker.servers.save(sshServer('inner'))
    await choose(panel, 'inner')
    await waitFor('main', /far-model/)
    await offers(panel, ...says.hosts.map(({ name }) => name))
    if (says.hosts.length) {
      await add(panel, 'box')
      await page.keyboard.press('Escape')
      await closed(page)
    }
    await wait(1500)
    counts.push({ started: ssh.runs().length, asked: far.requests.length })
  }
  assert.ok(counts[0].started && counts[0].asked)
  assert.deepEqual(counts[0], counts[1])
})

// R2-S5

test('the form refuses a name that another server has, and the host stays offered', async t => {
  const other = await another(t)
  const panel = await offering(t, { servers: [{ address: other.url, name: 'box' }] })
  const { page, box, until, text } = panel
  await offers(panel, 'box')
  await add(panel, 'box')
  await page.keyboard.press('Enter')
  await until(async () => /The name “box” is already in use/.test(await text('[data-key="name"] .hint')))
  assert.equal(await page.$eval('[name="name"]', node => node.getAttribute('aria-invalid')), 'true')
  assert.deepEqual([box.worker.servers.list().length, await offered(page)], [2, ['box']])
})

// R2-S6

for (const [what, theirs, refused] of [
  ['as it was offered', {}, ['name', /The name “box” is already in use/]],
  ['under another name', { name: 'GPU' }, ['host', /This server is already listed as GPU/]],
  ['with a user and a port, under another name', { host: 'alice@box:2222', name: 'GPU' }]
]) {
  for (const ending of ['Save', 'Escape']) {
    test(`another window saved the host ${what} while its form was open: ${ending}`, async t => {
      const first = await offering(t)
      const second = await first.second()
      const count = () => first.box.worker.servers.list().length
      for (const one of [first, second]) await offers(one, 'box')
      await add(first, 'box')
      await add(second, 'box')
      for (const [name, value] of Object.entries(theirs)) await second.type(name, value)
      await second.page.keyboard.press('Enter')
      await second.waitFor('#toasts', /is saved/)
      await first.type('name', 'Mine')
      await offers(first) // the row behind the form
      assert.ok(await first.page.$('dialog[open]'))
      assert.deepEqual([await first.value('name'), await first.value('host'), count()], ['Mine', 'box', 2])
      if (ending === 'Escape') {
        await first.page.keyboard.press('Escape')
        await closed(first.page)
        await wait(300)
        return assert.deepEqual([count(), await offered(first.page)], [2, []])
      }
      await first.type('name', '') // as it opened
      await first.page.keyboard.press('Enter')
      if (!refused) {
        await first.waitFor('#toasts', /box is saved/)
        await first.until(() => first.row('box'))
        return assert.equal(count(), 3)
      }
      const [field, message] = refused
      await first.until(async () => message.test(await first.text(`dialog [data-key="${field}"] .hint`)))
      assert.deepEqual([count(), await offered(first.page)], [2, []])
    })
  }
}

// R2-S7

test('after the form the focus is on the Add control of its host, or on the next one when that host is offered no longer', async t => {
  const names = ['alpha', 'box', 'cat', 'dog']
  const panel = await offering(t, { names, says: connected(...names) })
  const { page, box } = panel
  await offers(panel, ...names)
  await watchFocus(page)
  await addByKeyboard(panel, 'box')
  await page.keyboard.press('Escape')
  await closed(page)
  assert.equal(await focused(page), 'Add box')

  // A row above it goes while the form is open.
  await page.keyboard.press('Enter')
  await page.waitForSelector('dialog')
  await box.worker.servers.save(sshServer('alpha'))
  await offers(panel, 'box', 'cat', 'dog')
  await page.keyboard.press('Escape')
  await closed(page)
  assert.equal(await focused(page), 'Add box')

  // Its own row goes after Save.
  await page.keyboard.press('Enter')
  await page.waitForSelector('dialog')
  await page.keyboard.press('Enter')
  await offers(panel, 'cat', 'dog')
  await closed(page)
  assert.equal(await focused(page), 'Add cat')

  // The last one of all: there is no such control any more.
  await box.worker.servers.save(sshServer('dog'))
  await offers(panel, 'cat')
  assert.equal(await focused(page), 'Add cat')
  await page.keyboard.press('Enter')
  await page.waitForSelector('dialog')
  await page.keyboard.press('Enter')
  await offers(panel)
  await closed(page)
  assert.equal(await focused(page), 'Add server')
  assert.equal(await lost(page), 0)
})

test('after Escape the focus is on Add server when the host got a server elsewhere meanwhile', async t => {
  const panel = await offering(t)
  const { page, box } = panel
  await offers(panel, 'box')
  await watchFocus(page)
  await addByKeyboard(panel, 'box')
  await box.worker.servers.save(sshServer('box', 'GPU'))
  await offers(panel)
  await page.keyboard.press('Escape')
  await closed(page)
  assert.deepEqual([await focused(page), await lost(page), box.worker.servers.list().length], ['Add server', 0, 2])
})

test('after Escape the focus is on the Add control of the same host when all rows went and came back meanwhile', async t => {
  const first = await offering(t, { names: ['alpha', 'box'], says: connected('alpha', 'box') })
  const { page, runOrca } = first
  await offers(first, 'alpha', 'box')
  await watchFocus(page)
  await addByKeyboard(first, 'box')
  runOrca.says = undefined
  await first.second()
  await offers(first)
  runOrca.release(connected('alpha', 'box'))
  await offers(first, 'alpha', 'box')
  await page.bringToFront()
  await page.keyboard.press('Escape')
  await closed(page)
  assert.deepEqual([await focused(page), await lost(page)], ['Add box', 0])
})

// R3-S2

test('a read that fails offers nothing, shows no message and does not keep Refresh busy', async t => {
  const other = await another(t, { models: [model('other-model')] })
  const panel = await offering(t, { servers: [{ address: other.url, name: 'Other' }] })
  const { page, runOrca, until, click, waitFor, text, row } = panel
  await choose(panel, 'Other')
  await waitFor('main', /other-model/)
  await offers(panel, 'box')
  const reads = runOrca.calls.length
  runOrca.says = undefined
  await click('Refresh')
  await until(() => runOrca.calls.length === reads + 1)
  // The server's own refresh ends while Orca has not answered.
  await until(() => page.$eval('button[aria-label="Refresh"]', node => node.getAttribute('aria-busy') === 'false'))
  assert.deepEqual(await offered(page), ['box'])
  runOrca.release(new Error('no such program'))
  await offers(panel)
  assert.deepEqual([await heading(page), await text('#toasts')], [null, ''])
  assert.match(await row('Other'), /Running/)
})

// `refresh` is not sent again when Orca refuses it, the read of the hosts is.
test('Refresh asks for the selected server before it asks for the hosts', async t => {
  const { box, click, until } = await offering(t, { names: ['box'], says: connected('box') })
  const from = box.requests.length
  await click('Refresh')
  const both = () => box.requests.slice(from).map(({ name }) => name).filter(name => name === 'refresh' || name === 'hosts.read')
  await until(() => both().length >= 2)
  assert.deepEqual(both().slice(0, 2), ['refresh', 'hosts.read'])
})

test('a read that Orca refused is asked for again', async t => {
  const first = await offering(t, { names: ['box', 'old'], says: connected('old') })
  const { box, runOrca } = first
  const second = await first.second()
  const both = [first, second]
  for (const one of both) await offers(one, 'old')
  const { request } = box.orca
  let asked = 0
  box.orca.request = (name, ...more) => name === 'hosts.read' && !asked++ ? Promise.reject(refusal(100)) : request(name, ...more)
  runOrca.says = connected('box')
  await first.click('Refresh')
  for (const one of both) await offers(one, 'box')
  assert.equal(asked, 2)
})

// The version of a read

test('of two reads that followed one another, only what the state names is shown', async t => {
  const panel = await offering(t, { names: ['box', 'old', 'new'] })
  const { page, box, runOrca, until, click } = panel
  await offers(panel, 'box')
  await watchOffers(page)
  const lists = [gate(t), gate(t)]
  let held = 0
  box.hold = async (name, input) => { if (offersList({ name, input })) await lists[held++]?.promise }
  const asked = () => box.requests.filter(offersList)
  const before = asked().length
  runOrca.says = connected('old')
  await click('Refresh')
  await until(() => asked().length === before + 1) // for `old`, whose answer is kept back
  runOrca.says = connected('new')
  await click('Refresh')
  await until(() => box.worker.state.list('offers').items[0]?.name === 'new')
  const { version } = box.worker.state.list('offers')
  const { revision } = await box.orca.request('state', { worker: null, since: 0 })
  await until(() => box.requests.findLast(({ name }) => name === 'state').input.since >= revision) // the page has the state that names `new`
  assert.equal(asked().length, before + 1)
  lists[0].resolve()
  await until(() => asked().length === before + 2)
  await wait(300)
  assert.deepEqual([await offered(page), await shown(page)], [['box'], []], '`box` stays until the list of `new` is there, and `old` never shows')
  assert.deepEqual(asked().slice(before).map(({ input }) => input.version === version), [false, true])
  lists[1].resolve()
  await offers(panel, 'new')
  assert.equal(asked().length, before + 2)
})

test('offers of another version than the state names are not shown, and are not asked for again before the next state', async t => {
  const panel = await offering(t, { names: ['box', 'new', 'ahead'] })
  const { page, box, runOrca, until, click } = panel
  await offers(panel, 'box')
  await watchOffers(page)
  const states = gate(t)
  let changed = false
  box.hold = async (name, input, value) => {
    if (name === 'state' && changed) await states.promise
    if (!offersList({ name, input }) || changed) return
    changed = true // before the page has this version from anywhere else
    Object.assign(value, { version: 'ahead of the state', items: [{ name: 'ahead' }], next: null })
  }
  const asked = () => box.requests.filter(offersList).length
  const before = asked()
  runOrca.says = connected('box', 'new')
  await click('Refresh')
  await until(() => changed)
  await wait(500)
  assert.deepEqual([await offered(page), await shown(page), asked()], [['box'], [], before + 1])
  states.resolve()
  await offers(panel, 'box', 'new')
})
