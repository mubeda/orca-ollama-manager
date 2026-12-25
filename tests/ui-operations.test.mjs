import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { model } from './fake-ollama.mjs'
import { FAST, another, named, open, picture, readable, tabThrough, wide } from './panel.mjs'

const HERE = { serverId: 'local', dest: 'local' }
const LONG = 60_000 // longer than any test
const LONG_NAME = 'a-model-with-a-name-of-sixty-characters-without-one-space:60b'
const part = (digest, total, completed) => ({ status: `pulling ${digest}`, digest: `sha256:${digest}`, total, completed })
const HALF = [part('aa', 2_000_000_000, 900_000_000), LONG]

const pulls = ollama => ollama.requests.filter(({ path }) => path === '/api/pull').map(({ body }) => body.model)
const focused = page => page.evaluate(() => document.activeElement.getAttribute('aria-label') ?? document.activeElement.innerText)
const operations = page => page.$$eval('.operation', all => all.map(node => node.innerText.replace(/\s+/g, ' ').trim()))
const said = page => page.$eval('#said', node => node.textContent)

async function pull(box, name) {
  await box.until(async () => await box.dialog() === '') // the one before is still closing
  await box.click('Pull a model')
  await box.type('model', name)
  await box.page.keyboard.press('Enter')
}
// Goes there with Tab, as a person without a mouse does.
async function press(box, name) {
  await box.until(() => box.page.$$eval('#app button', (all, name) => all.some(node => (node.getAttribute('aria-label') ?? node.innerText) === name), name), `no button ${name}`)
  for (let i = 0; i < 60; i++) {
    if (await focused(box.page) === name) return box.page.keyboard.press('Enter')
    await box.page.keyboard.press('Tab')
  }
  assert.fail(`${name} cannot be reached`)
}
const record = (number, more) => ({
  id: `id-${number}`, kind: 'pull', ...HERE, serverName: 'This computer', model: `model-${number}`, state: 'interrupted', reason: null, startedAt: number, endedAt: 1_700_000_000_000 + number, ...more
})

test('a pull is asked for by name, and shows what the server reports', async t => {
  const seen = Promise.withResolvers()
  const steps = [{ status: 'pulling manifest' }, seen.promise, part('aa', 2_000_000_000, 900_000_000), LONG]
  const box = await open(t, { local: { behavior: { pull: steps } } })
  const { page, ollama, until, waitFor, dialog } = box
  await box.click('Pull a model')
  await box.type('model', '   ')
  await box.click('Pull', 'dialog *')
  await waitFor('dialog', /Enter the name of a model/)
  assert.equal(await page.evaluate(() => document.activeElement.name), 'model')
  await box.type('model', 'gemma3:4b')
  assert.ok(!/Enter the name/.test(await dialog()))
  await page.keyboard.press('Enter')
  await until(async () => await dialog() === '')
  await waitFor('.operation', /gemma3:4b\s+Cancel\s+Pulling\s+This computer\s+pulling manifest/)
  assert.deepEqual(await page.$eval('.operation progress', node => [node.hasAttribute('value'), node.getAttribute('aria-label')]), [false, 'the pull of gemma3:4b on This computer'])
  assert.ok(!/%/.test(await box.text('.operation')))
  seen.resolve()
  await until(async () => /Started: the pull of gemma3:4b/.test(await said(page)))
  await waitFor('.operation', /Pulling\s+This computer\s+45%\s+900 MB of 2 GB\s+pulling aa/)
  assert.equal(await page.$eval('.operation progress', node => node.value), 45)
  assert.deepEqual(pulls(ollama), ['gemma3:4b'])
})

test('the same model again shows the pull that runs', async t => {
  const box = await open(t, { local: { models: Array.from({ length: 30 }, (_, i) => model(`model-${i}`)), behavior: { pull: HALF } }, height: 500 })
  await pull(box, 'gemma3')
  await box.waitFor('.operation', /45%/)
  await box.until(async () => /Started/.test(await said(box.page)))
  await box.page.$eval('main', node => { node.scrollTop = node.scrollHeight })
  await box.page.evaluate(() => { document.querySelector('[aria-label="Pull a model"]').click() })
  await box.type('model', 'library/gemma3:latest')
  await box.page.$eval('main', node => { node.scrollTop = node.scrollHeight })
  await box.page.keyboard.press('Enter')
  await box.until(async () => await box.dialog() === '')
  await box.until(() => box.page.$eval('.operation', node => { const { top, bottom } = node.getBoundingClientRect(); return top >= 0 && bottom <= innerHeight }))
  assert.equal((await operations(box.page)).length, 1)
  assert.deepEqual(pulls(box.ollama), ['gemma3'])
})

test('a pull goes on while the panel is closed or shows another server', async t => {
  const other = await another(t, { models: [model('theirs')] })
  const closed = Promise.withResolvers()
  const box = await open(t, { ...FAST, local: { behavior: { pull: [part('aa', 100, 20), closed.promise, part('aa', 100, 70), LONG] } }, servers: [{ name: 'GPU box', address: other.url }] })
  const { page, until, waitFor } = box
  await pull(box, 'gemma3')
  await waitFor('.operation', /20%/)
  await page.click('.server:nth-child(2) .server-main')
  await waitFor('[data-key="models"]', /theirs/)
  await waitFor('.operation', /gemma3\s+Cancel\s+Pulling\s+This computer\s+20%/)
  await page.goto('about:blank').catch(() => {})
  await until(() => box.worker.state.pages() === 0)
  closed.resolve()
  await page.goto('http://panel.test/')
  await waitFor('.operation', /gemma3\s+Cancel\s+Pulling\s+This computer\s+70%/)
  assert.deepEqual([pulls(box.ollama), pulls(other)], [['gemma3'], []])
})

test('a new model appears by itself, and filter and order stay', async t => {
  const box = await open(t, { local: { models: [model('gemma-b', { size: 5 }), model('gemma-a', { size: 9 }), model('phi4')], behavior: { pull: [part('aa', 100, 20), 300, { status: 'success' }] } } })
  const { page, until, type, value } = box
  const names = () => page.$$eval('[data-key="models"] .model-name', all => all.map(node => node.textContent))
  await until(async () => (await names()).length === 3)
  await type('filter', 'gem')
  await page.select('[name="sort"]', 'size')
  await pull(box, 'gemma-new')
  await until(async () => (await names()).length === 3)
  assert.deepEqual(await names(), ['gemma-new', 'gemma-a', 'gemma-b'])
  assert.deepEqual([await value('filter'), await value('sort')], ['gem', 'size'])
  await box.waitFor('.operation', /gemma-new\s+Done\s+This computer/)
  assert.equal(await page.$('.operation progress'), null)
  assert.equal(await said(page), 'Done: the pull of gemma-new on This computer.')
})

test('Cancel, Resume, Dismiss and Clear ended work with the keyboard, and the focus stays near', async t => {
  const fails = [{ error: 'pull model manifest: file does not exist' }]
  const box = await open(t, { local: { behavior: { pull: name => name === 'nothing' ? fails : HALF } } })
  const { page, ollama, until, waitFor, dialog } = box
  const start = async name => {
    await press(box, 'Pull a model')
    await page.keyboard.type(name)
    await page.keyboard.press('Enter')
    await until(async () => await dialog() === '')
    assert.equal(await focused(page), 'Pull a model')
  }
  await start('one')
  await waitFor('.operation', /45%/)
  await press(box, 'Cancel the pull of one on This computer')
  await waitFor('.operation', /Cancelled/)
  await until(() => ollama.stats.active === 0 || ollama.sockets.size <= 1)
  assert.equal(await focused(page), 'Resume the pull of one on This computer')
  assert.equal(await said(page), 'Cancelled: the pull of one on This computer.')
  await page.keyboard.press('Enter')
  await waitFor('.operation', /Pulling/)
  assert.deepEqual(pulls(ollama), ['one', 'one'])
  assert.equal(await focused(page), 'Cancel the pull of one on This computer')
  await page.keyboard.press('Enter')
  await waitFor('.operation', /Cancelled/)
  await start('nothing')
  await until(async () => (await operations(page)).some(text => /nothing Failed .*pull model manifest: file does not exist/.test(text)))
  await start('two')
  await until(async () => (await operations(page)).length === 3)
  assert.match((await operations(page))[0], /^two Cancel Pulling/)
  await press(box, 'Dismiss the pull of nothing on This computer')
  await until(async () => (await operations(page)).length === 2)
  assert.match(await focused(page), /^(Resume|Dismiss) the pull of one/)
  await press(box, 'Clear ended')
  await until(async () => (await operations(page)).length === 1)
  assert.equal(await focused(page), 'Cancel the pull of two on This computer')
  assert.equal(await page.$('[data-key="operations"] .section-head button'), null)
  assert.deepEqual(pulls(ollama), ['one', 'one', 'nothing', 'two'])
})

test('Dismiss of the last one leaves the focus on the page', async t => {
  const box = await open(t, { local: { behavior: { pull: [part('aa', 100, 20), 'close'] } } })
  await pull(box, 'one')
  await box.waitFor('.operation', /Interrupted/)
  await press(box, 'Dismiss the pull of one on This computer')
  await box.until(async () => !await box.page.$('.operation'))
  assert.equal(await focused(box.page), 'Add server')
})

test('what was interrupted comes before what ended, and the rest is shown when asked for', async t => {
  const box = await open(t)
  box.orca.data.storage.set('operations', { v: 1, operations: [record(1, { state: 'done' }), ...Array.from({ length: 6 }, (_, i) => record(i + 2)), record(9, { dest: 'elsewhere', reason: 'The connection was closed.' })] })
  await box.box.restart()
  const { page, until, click, text } = box
  await until(async () => (await operations(page)).length === 4)
  assert.ok((await operations(page)).every(row => /Interrupted/.test(row)))
  assert.match(await text('[data-key="operations"] .section-head'), /Operations\s+8/)
  await click('Show 4 more')
  await until(async () => (await operations(page)).length === 8)
  const all = await operations(page)
  assert.match(all[7], /^model-1 Done/)
  assert.match(all[6], /^model-9 Interrupted .*The address of this server was changed since\. The connection was closed\.$/)
  assert.equal(await page.$('[aria-label="Resume the pull of model-9 on This computer"]'), null)
  assert.ok(await page.$('[aria-label="Dismiss the pull of model-9 on This computer"]'))
  await click('Show fewer')
  await until(async () => (await operations(page)).length === 4)
})

test('everything that runs is shown', async t => {
  const box = await open(t, { local: { behavior: { pull: HALF } } })
  for (let i = 0; i < 6; i++) await box.worker.operations.pull({ ...HERE, model: `model-${i}` })
  await box.until(async () => (await operations(box.page)).length === 6)
  assert.equal(await box.page.$('[data-key="more"]'), null)
})

test('a pull that cannot be saved says so in the form', async t => {
  const box = await open(t)
  box.orca.storage.set = async () => { await wait(100); throw new Error('The disk is full.') }
  await pull(box, 'one')
  await box.page.keyboard.press('Enter')
  await box.waitFor('dialog', /was not started, because Orca could not save it: The disk is full/)
  assert.deepEqual(await box.page.evaluate(() => [document.activeElement.name, document.activeElement.value]), ['model', 'one'])
  assert.equal(box.sent('model.pull'), 1)
  assert.deepEqual(pulls(box.ollama), [])
})

test('operations fit at every width, in both themes, and have names', async t => {
  const box = await open(t, { local: { models: [model('gemma3')], behavior: { pull: name => name === 'early' ? [{ status: 'pulling manifest' }, LONG] : name === LONG_NAME ? HALF : name === 'lost' ? [part('aa', 100, 50), 'close'] : name === 'unknown' ? [{ error: 'pull model manifest: file does not exist' }] : undefined } } })
  const { page, until } = box
  for (const name of ['new', 'unknown', 'lost', LONG_NAME, 'early']) {
    await pull(box, name)
    await until(async () => (await operations(page)).some(text => text.startsWith(name)))
  }
  await until(async () => (await operations(page)).filter(text => /Pulling/.test(text)).length === 2)
  await box.click('Show 1 more')
  for (const width of [280, 400, 700]) {
    await page.setViewport({ width, height: 720 })
    assert.deepEqual(await wide(page), [], `${width}`)
    await picture(page, `operations-${width}`)
    await readable(page, `operations ${width}`)
  }
  await page.setViewport({ width: 280, height: 720 })
  await box.click('Pull a model')
  assert.deepEqual(await wide(page), [])
  await picture(page, 'pull-280')
  await readable(page, 'pull form')
  await page.keyboard.press('Escape')
  await until(async () => await box.dialog() === '')
  assert.equal(await focused(page), 'Pull a model')
  await named(page, 'operations')
  const all = await tabThrough(page)
  assert.deepEqual(all.filter(({ ring }) => !ring), [])
  for (const name of [`Cancel the pull of ${LONG_NAME} on This computer`, 'Resume the pull of lost on This computer', 'Clear ended']) assert.ok(all.some(control => control.name === name), name)
})

test('a pull that has ended already is not announced as started', async t => {
  const box = await open(t, { local: { behavior: { pull: [{ error: 'no such model' }] } } })
  let go
  box.box.hold = (name, input) => name === 'list' && input.kind === 'operations' ? new Promise(resolve => { go = resolve }) : undefined
  await pull(box, 'one')
  await box.until(async () => go && (await box.worker.state.list('operations', null, null, null, 0)).items[0]?.state === 'failed')
  await wait(200)
  box.box.hold = undefined
  go()
  await box.waitFor('.operation', /no such model/)
  await box.until(async () => await said(box.page) === 'Failed: the pull of one on This computer.')
})

test('the focus goes back to Pull, also when the first model arrived meanwhile', async t => {
  const box = await open(t, { ...FAST })
  await box.click('Pull a model')
  box.ollama.models.push(model('new'))
  await box.worker.state.refresh('local')
  await box.waitFor('[data-key="models"]', /Models\s+1/)
  await box.page.keyboard.press('Escape')
  await box.until(async () => await focused(box.page) === 'Pull a model')
})

async function interrupted(box) {
  box.orca.data.storage.set('operations', { v: 1, operations: [1, 2, 3, 4, 5].map(number => record(number)) })
  await box.box.restart()
  await box.waitFor('[data-key="operations"]', /Show 1 more/)
}

test('Resume and two starts at once are each announced as started, once their rows are there', async t => {
  const box = await open(t, { local: { models: [model('one'), model('two')], behavior: { pull: HALF } } })
  await interrupted(box)
  await hear(box.page)
  const held = Promise.withResolvers()
  box.box.hold = (name, input) => name === 'list' && input.kind === 'operations' ? held.promise : undefined
  await box.click('Resume the pull of model-4 on This computer')
  for (const name of ['one', 'two']) await choose(box, name, 'Update')
  await box.until(() => pulls(box.ollama).length === 3)
  await wait(100)
  assert.deepEqual(await heard(box.page), [])
  box.box.hold = undefined
  held.resolve()
  await box.until(() => box.page.evaluate(() => ['the pull of model-4', 'the update of one', 'the update of two'].every(name => window.heard.join().includes(`Started: ${name} on This computer.`))))
  assert.ok(!/Interrupted/.test(await box.page.evaluate(() => window.heard.join())))
})

test('Resume shows the pull of the same model that runs already', async t => {
  const box = await open(t, { local: { behavior: { pull: HALF } } })
  await interrupted(box)
  await box.box.worker.operations.pull({ ...HERE, model: 'model-5' })
  await box.waitFor('.operation', /model-5\s+Cancel/)
  await box.click('Show 2 more')
  await box.click('Resume the pull of model-5 on This computer')
  await box.until(async () => /^Started: the pull of model-5/.test(await said(box.page)))
  assert.equal(pulls(box.ollama).length, 1)
})

test('a pull that fails at once is announced, also when its row is folded away, and also twice', async t => {
  const box = await open(t, { local: { behavior: { pull: [{ error: 'no such model' }] } } })
  await interrupted(box)
  await hear(box.page)
  const failed = async () => (await heard(box.page)).filter(text => text === 'Failed: the pull of one on This computer.').length
  for (const times of [1, 2]) {
    await box.until(async () => await box.dialog() === '')
    const before = await failed()
    await pull(box, 'one')
    await box.until(async () => pulls(box.ollama).length === times && await failed() > before)
    await box.until(async () => await box.dialog() === '') // what was said in it is said again
  }
  assert.equal(await box.page.evaluate(() => window.same), false)
  await box.click('Show 3 more')
  await wait(100)
  assert.match(await said(box.page), /^Failed/)
})

test('the form of a pull closes when its server moves, and reads its error out', async t => {
  const box = await open(t, { ...FAST, servers: [{ name: 'Moved', address: '127.0.0.1:1' }] })
  await box.click('Pull a model')
  assert.equal(await box.page.$eval('dialog .hint', node => node.getAttribute('aria-live')), 'polite')
  await box.page.keyboard.press('Escape')
  const other = await another(t)
  await box.worker.servers.save({ ...box.at[0], input: { kind: 'address', name: 'Moved', address: other.url } })
  const moved = box.worker.servers.list()[1]
  await box.until(async () => /Moved\s+Running/.test(await box.text('.server:nth-child(2)')))
  await box.page.evaluate(() => document.querySelector('.server:nth-child(2) .server-main').click())
  await box.waitFor('.server.chosen', /Moved/)
  await box.click('Pull a model')
  await box.type('model', 'one')
  await box.worker.servers.save({ id: moved.id, dest: moved.dest, input: { kind: 'address', name: 'Moved', address: '127.0.0.1:1' } })
  await box.until(async () => await box.dialog() === '')
  assert.deepEqual(pulls(other), [])
})

// Update and Delete

const SLOW = { ...FAST.timings, memoryMs: LONG, checkMs: LONG } // the list stays as it was read first
const deletions = ollama => ollama.requests.filter(({ path }) => path === '/api/delete').map(({ body }) => body.model)
const names = page => page.$$eval('[data-key="models"] .model', all => all.map(node => node.dataset.key))
async function choose(box, name, action) {
  await box.click(`Actions for ${name}`)
  await box.click(action, '.menu')
}

test('an update says how it ended, in the row and for a screen reader', async t => {
  const box = await open(t, { timings: SLOW, local: { models: [model('one')] } })
  const { ollama, page } = box
  const ends = [
    [undefined, 'Already up to date'],
    [() => { ollama.models[0] = model('one', { digest: 'sha256:new', size: 5_000_000_000 }) }, 'Updated'],
    [() => { ollama.behavior['/api/tags'] = { status: 500 } }, 'Download complete, change could not be verified']
  ]
  for (const [change, words] of ends) {
    ollama.behavior.pull = () => { change?.(); return [{ status: 'success' }] }
    await choose(box, 'one', 'Update')
    await box.until(async () => (await operations(page))[0]?.includes(words))
    await box.until(async () => (await said(page)).endsWith(`${words}: the update of one on This computer.`))
    if (words === 'Updated') await box.waitFor('[data-key="models"]', /5 GB/)
  }
  assert.equal((await operations(page)).length, 3)
  ollama.behavior.pull = HALF
  await choose(box, 'one', 'Update')
  await box.until(async () => await said(page) === 'Started: the update of one on This computer.')
  await box.waitFor('.operation', /one\s+Cancel\s+Updating\s+This computer\s+45%/)
})

test('Delete names the model, its size and the server, and does nothing before it is confirmed', async t => {
  const box = await open(t, { timings: SLOW, local: { models: ['b', 'c', 'a'].map((name, i) => model(`gemma-${name}`, { size: (i + 1) * 1_000_000_000 })) } })
  const { page, ollama, dialog } = box
  await box.waitFor('[data-key="models"]', /gemma-a/)
  await box.type('filter', 'gemma')
  await page.select('[name="sort"]', 'size')
  await box.until(async () => (await names(page)).join() === 'gemma-a,gemma-c,gemma-b')
  await choose(box, 'gemma-c', 'Delete')
  const shown = await dialog()
  for (const part of [/Delete gemma-c\?/, /2 GB/, /This computer/]) assert.match(shown, part)
  assert.equal(await page.$eval('dialog', node => node.getAttribute('role')), 'alertdialog')
  assert.equal(await focused(page), 'Cancel')
  await page.keyboard.press('Enter')
  await box.until(async () => await dialog() === '')
  assert.equal(await focused(page), 'Actions for gemma-c')
  assert.deepEqual(deletions(ollama), [])

  await choose(box, 'gemma-c', 'Delete')
  await box.click('Delete', 'dialog *')
  await box.until(async () => (await names(page)).join() === 'gemma-a,gemma-b')
  await box.until(async () => /gemma-c is deleted from This computer/.test(await box.text('#toasts')))
  assert.deepEqual(deletions(ollama), ['gemma-c'])
  assert.deepEqual(await page.evaluate(() => [document.querySelector('[name="filter"]').value, document.querySelector('[name="sort"]').value]), ['gemma', 'size'])
  assert.ok(await page.evaluate(() => Boolean(document.activeElement.closest('[data-key="models"]'))))
})

test('Delete asks again when the model changed, and then deletes that one', async t => {
  const box = await open(t, { timings: SLOW, local: { models: [model(LONG_NAME, { size: 1_000_000_000 })] } })
  const { page, ollama, dialog } = box
  await box.waitFor('[data-key="models"]', /1 GB/)
  await choose(box, LONG_NAME, 'Delete')
  ollama.models[0] = model(LONG_NAME, { digest: 'x'.repeat(1999), size: 7_000_000_000 })
  await box.click('Delete', 'dialog *')
  await box.waitFor('dialog', /no longer the model you were asked about, so nothing was deleted/)
  assert.match(await dialog(), /7 GB/)
  assert.equal(await focused(page), 'Cancel')
  assert.deepEqual(deletions(ollama), [])
  for (const width of [400, 280]) {
    await page.setViewport({ width, height: 720 })
    assert.deepEqual(await wide(page), [])
    await picture(page, `delete-${width}`)
    await readable(page, `delete ${width}`)
  }
  await box.click('Delete', 'dialog *')
  await box.until(async () => await dialog() === '')
  assert.deepEqual(deletions(ollama), [LONG_NAME])
})

test('Delete says why it does nothing where the server does not say which model a name stands for', async t => {
  // The page gets only the start of a digest that long.
  for (const digest of [undefined, 'x'.repeat(2000)]) {
    const box = await open(t, { timings: SLOW, local: { models: [model('one', { digest })] } })
    await choose(box, 'one', 'Delete')
    await box.click('Delete', 'dialog *')
    await box.waitFor('dialog', /Nothing was deleted, because the server does not say which model this name stands for/)
    assert.deepEqual(deletions(box.ollama), [])
  }
})

test('Delete asks again when the server points elsewhere', async t => {
  const [first, second] = [await another(t, { models: [model('one', { size: 1_000_000_000 })] }), await another(t, { models: [model('one', { size: 3_000_000_000 })] })]
  const box = await open(t, { timings: SLOW, servers: [{ name: 'Box', address: first.url }] })
  await box.page.evaluate(() => document.querySelector('.server:nth-child(2) .server-main').click())
  await box.waitFor('[data-key="models"]', /1 GB/)
  await choose(box, 'one', 'Delete')
  await box.worker.servers.save({ ...box.at[0], input: { kind: 'address', name: 'Moved box', address: second.url } })
  await box.waitFor('.server.chosen', /Moved box/)
  await box.click('Delete', 'dialog *')
  await box.waitFor('dialog', /The name or the address of this server was changed, so nothing was deleted/)
  assert.match(await box.dialog(), /3 GB[^]*Moved box/)
  assert.deepEqual([...deletions(first), ...deletions(second)], [])
  await box.click('Delete', 'dialog *')
  await box.until(async () => await box.dialog() === '')
  assert.deepEqual([deletions(first), deletions(second)], [[], ['one']])
})

test('Delete that was pressed before the question changed does not answer the new one', async t => {
  const box = await open(t, { timings: SLOW, local: { models: [model('one', { remote_host: 'https://ollama.example.com' })] } })
  const { page, ollama } = box
  await box.waitFor('[data-key="models"]', /one/)
  await choose(box, 'one', 'Delete')
  const spot = () => page.evaluate(() => {
    const { x, y, width, height } = document.querySelector('dialog .danger').getBoundingClientRect()
    return [x + width / 2, y + height / 2]
  })
  ollama.models[0] = model('one', { digest: 'sha256:new', size: 7_000_000_000 })
  await box.click('Delete', 'dialog *')
  await box.waitFor('dialog', /one \(7 GB\) is deleted/) // it was a model on another host before
  // The same words are said again when it happens again.
  await page.evaluate(() => {
    window.heard = []
    new MutationObserver(() => window.heard.push(document.querySelector('dialog [role="status"]').textContent)).observe(document.querySelector('dialog'), { subtree: true, childList: true, characterData: true })
  })
  const held = Promise.withResolvers()
  const from = ollama.requests.length
  ollama.behavior['/api/tags'] = { until: held.promise }
  ollama.models[0] = model('one', { digest: 'sha256:newer', size: 7_000_000_000 })
  await box.click('Delete', 'dialog *')
  await box.until(() => ollama.requests.length > from)
  await page.mouse.move(...await spot())
  await page.mouse.down()
  held.resolve()
  await box.until(() => page.evaluate(() => /no longer the model/.test(window.heard.at(-1))))
  assert.ok(await page.evaluate(() => window.heard.includes('')))
  await page.mouse.move(...await spot())
  await page.mouse.up()
  await wait(100)
  assert.deepEqual(deletions(ollama), [])
  assert.match(await box.dialog(), /7 GB/)
})

test('a deletion that is refused says why, and names what runs', async t => {
  const box = await open(t, { timings: SLOW, local: { models: [model('one')], behavior: { pull: HALF } } })
  await box.waitFor('[data-key="models"]', /one/)
  await choose(box, 'one', 'Delete')
  await box.worker.operations.update({ ...HERE, model: 'one' })
  await box.click('Delete', 'dialog *')
  await box.waitFor('dialog', /This has to wait for the update of one\./)
  await box.page.keyboard.press('Escape')
  await box.waitFor('.operation', /one\s+Cancel/)
  assert.match(await row(box.page, 'models', 'one'), /^one(?!.*Loading)/)
  await choose(box, 'one', 'Delete')
  await box.until(async () => /This has to wait for the update of one on This computer\./.test(await box.text('#toasts')))
  assert.equal(await box.dialog(), '')
  assert.deepEqual(deletions(box.ollama), [])
})

test('a server is added, a model pulled and deleted with the keyboard alone', async t => {
  const other = await another(t)
  const box = await open(t, FAST)
  const { page, dialog } = box
  const inside = () => page.evaluate(() => Boolean(document.activeElement.closest('dialog')))
  await press(box, 'Add server')
  assert.ok(await inside())
  await page.keyboard.press('Escape')
  await box.until(async () => await dialog() === '' && await focused(page) === 'Add server')
  await page.keyboard.press('Enter')
  await page.keyboard.type(other.url)
  await page.keyboard.press('Tab')
  await page.keyboard.type('Other')
  await page.keyboard.press('Enter')
  await box.until(async () => await dialog() === '')
  await box.until(() => page.$$eval('.server-main', all => all.length === 2))
  while (!/Other/.test(await focused(page))) await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await box.waitFor('.server.chosen', /Other/)
  await press(box, 'Pull a model')
  assert.ok(await inside())
  await page.keyboard.type('gemma3')
  await page.keyboard.press('Enter')
  await box.waitFor('[data-key="models"]', /gemma3/)
  assert.deepEqual(pulls(other), ['gemma3'])
  await press(box, 'Actions for gemma3')
  await page.keyboard.press('End')
  assert.equal(await focused(page), 'Delete')
  await page.keyboard.press('Enter')
  assert.ok(await inside())
  await page.keyboard.press('Escape')
  await box.until(async () => await focused(page) === 'Actions for gemma3')
  await page.keyboard.press('Enter')
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  assert.equal(await focused(page), 'Delete')
  await page.keyboard.press('Enter')
  await box.until(() => deletions(other).length)
  await box.waitFor('main', /No models are installed/)
  assert.equal(await focused(page), 'Pull a model')
})

// Load and Unload

// A row that was just drawn has no innerText until the browser has drawn a frame: until then its contents are skipped (content-visibility: auto).
const row = (page, list, name) => page.evaluate(async selector => {
  for (const end = Date.now() + 2000; ;) {
    const node = document.querySelector(selector)
    if (!node) return null
    if (node.innerText || !node.textContent) return node.innerText.replace(/\s+/g, ' ').trim()
    if (Date.now() > end) throw new Error(`a row that is never drawn: ${node.textContent}`)
    await new Promise(done => setTimeout(done, 5))
  }
}, `[data-key="${list}"] [data-key="${name}"]`)
const offered = async (box, name) => {
  await box.click(`Actions for ${name}`)
  const items = await box.page.$$eval('.menu [role="menuitem"]', all => all.map(node => node.innerText))
  await box.page.keyboard.press('Escape')
  await box.until(async () => !await box.page.$('.menu'))
  return items
}

test('a model is loaded for one of five times, and unloaded again', async t => {
  const box = await open(t, { timings: SLOW, local: { models: [model('one', { size: 2_000_000_000 }), model('big:cloud', { remote_host: 'https://ollama.example.com' })] } })
  const { page, ollama } = box
  await box.waitFor('[data-key="models"]', /one/)
  assert.deepEqual(await offered(box, 'one'), ['Details', 'Load', 'Chat', 'Update', 'Delete'])
  assert.deepEqual(await offered(box, 'big:cloud'), ['Details', 'Chat', 'Update', 'Delete'])
  await choose(box, 'one', 'Load')
  assert.match(await box.dialog(), /^Load one on This computer/)
  assert.deepEqual(await page.$$eval('dialog [type="radio"]', all => all.map(node => [node.closest('label').innerText.trim(), node.checked])), [
    ['For the server’s own time', true], ['For 5 minutes', false], ['For 30 minutes', false], ['For 1 hour', false], ['Until it is unloaded', false]
  ])
  await named(page, 'load form')
  assert.equal(await page.evaluate(() => document.activeElement.type), 'radio')
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await box.until(async () => await box.dialog() === '')
  await box.until(async () => /^one 2 GB .*Unloads in 60 min Unload$/.test(await row(page, 'memory', 'one')))
  assert.equal(ollama.requests.findLast(({ path }) => path === '/api/generate').body.keep_alive, '1h')
  await box.until(async () => await said(page) === 'Loaded: the loading of one on This computer.')

  assert.deepEqual(await offered(box, 'one'), ['Details', 'Load', 'Unload', 'Chat', 'Update', 'Delete'])
  await box.click('Unload one')
  await box.waitFor('[data-key="memory"]', /No model is in memory/)
  assert.ok(await row(page, 'models', 'one'))
  assert.match(await box.text('#toasts'), /one is being unloaded\./)
  assert.ok(await page.evaluate(() => document.activeElement !== document.body))
})

test('while a model loads its row shows that, with Cancel in place of Load and Unload', async t => {
  const box = await open(t, { timings: SLOW, local: { models: [model('one'), model('two')] } })
  const { page, ollama } = box
  await box.waitFor('[data-key="models"]', /one/)
  await choose(box, 'one', 'Load')
  await page.keyboard.press('Enter')
  await box.waitFor('[data-key="memory"]', /one/)
  ollama.behavior['/api/generate'] = { silent: true }
  await choose(box, 'one', 'Load')
  await page.keyboard.press('Enter')
  for (const list of ['models', 'memory']) await box.until(async () => /^one Loading….* Cancel$/.test(await row(page, list, 'one')))
  assert.match(await row(page, 'memory', 'one'), /^one(?!.*Unloads)/, 'the time starts again with this load')
  assert.match(await row(page, 'models', 'two'), /^two(?!.*Loading)/)
  assert.deepEqual(await offered(box, 'one'), ['Details', 'Chat', 'Update', 'Delete'])
  await box.waitFor('.operation', /one\s+Cancel\s+Loading\s+This computer/)
  await choose(box, 'one', 'Delete')
  await box.until(async () => /This has to wait for the loading of one on This computer\./.test(await box.text('#toasts')))
  for (const width of [400, 280]) {
    await page.setViewport({ width, height: 720 })
    assert.deepEqual(await wide(page), [])
    await picture(page, `loading-${width}`)
    await readable(page, `loading ${width}`)
  }
  await page.focus('[data-key="models"] [data-key="one"] .button')
  await page.keyboard.press('Enter')
  await box.until(async () => /^one(?!.*Loading)/.test(await row(page, 'models', 'one')) && /Unload$/.test(await row(page, 'memory', 'one')))
  assert.equal(await focused(page).then(name => name.startsWith('one')), true)
  await choose(box, 'two', 'Load')
  await picture(page, 'load-280')
  await readable(page, 'load form')
})

test('the forms of Pull and Load close when their server gets another name, because it can be the name of another one now', async t => {
  const other = await another(t, { models: [model('one')] })
  const box = await open(t, { timings: SLOW, servers: [{ name: 'Box', address: other.url }] })
  await box.page.evaluate(() => document.querySelector('.server:nth-child(2) .server-main').click())
  await box.waitFor('[data-key="models"]', /one/)
  let name = 'Box'
  for (const show of [() => box.click('Pull a model'), () => choose(box, 'one', 'Load')]) {
    await show()
    await box.waitFor('dialog', new RegExp(`on ${name}|${name}`))
    name += ' 2'
    await box.worker.servers.save({ ...box.at[0], input: { kind: 'address', name, address: other.url } })
    await box.until(async () => await box.dialog() === '')
    assert.deepEqual(box.requests.filter(({ name }) => /^model\.(pull|load)$/.test(name)), [])
  }

  // Before the page has heard of it, the worker refuses.
  await choose(box, 'one', 'Load')
  let go
  const list = new Promise(resolve => { go = resolve })
  box.box.hold = (name, input) => name === 'list' && input.kind === 'servers' ? list : undefined
  await box.worker.servers.save({ ...box.at[0], input: { kind: 'address', name: 'Other', address: other.url } })
  await box.click('Load', 'dialog *')
  await box.waitFor('dialog', /This server was changed or removed in the meantime/)
  assert.deepEqual(other.requests.filter(({ path }) => path === '/api/generate'), [])
  go()
})

test('a load that does not fit shows the words of the server', async t => {
  const error = 'model requires more system memory (8.0 GiB) than is available (4.0 GiB)'
  const box = await open(t, { timings: SLOW, local: { models: [model('one')], behavior: { '/api/generate': { status: 500, body: { error } } } } })
  await box.waitFor('[data-key="models"]', /one/)
  await choose(box, 'one', 'Load')
  await box.page.keyboard.press('Enter')
  await box.until(async () => (await operations(box.page))[0]?.includes(`Failed This computer`) && (await operations(box.page))[0].endsWith(error))
  assert.ok(!/Resume/.test(await box.text('.operation')))
})

test('a server on which a model is loaded or deleted keeps its address, and says what runs', async t => {
  const other = await another(t, { models: [model('one')], behavior: { '/api/generate': { silent: true } } })
  const box = await open(t, { timings: SLOW, local: { models: [model('one')] }, servers: [{ name: 'Box', address: other.url }] })
  await box.waitFor('[data-key="models"]', /one/)
  const at = { serverId: box.at[0].id, dest: box.at[0].dest }
  const refused = async words => {
    await choose(box, 'Box', 'Edit')
    await box.type('address', '127.0.0.1:1')
    await box.click('Save server')
    await box.waitFor('dialog', words)
    await box.page.keyboard.press('Escape')
    await box.until(async () => await box.dialog() === '')
  }
  const { id } = await box.worker.operations.load({ ...at, model: 'one', keepAlive: null })
  await box.waitFor('.operation', /one\s+Cancel\s+Loading\s+Box/)
  assert.match(await row(box.page, 'models', 'one'), /^one(?!.*Loading)/, 'the one on this computer is not loaded')
  await refused(/This has to wait for the loading of one, or cancel it first\./)
  box.worker.operations.cancel(id)
  await box.until(() => !box.worker.operations.busy(at.serverId))
  const free = box.worker.operations.claim({ ...at, model: 'one', kind: 'delete' })
  await refused(/This has to wait for the deletion of one\./)
  free()
})

test('a load that is refused says why and keeps the choice', async t => {
  const box = await open(t, { timings: SLOW, local: { models: [model('one')] } })
  await box.waitFor('[data-key="models"]', /one/)
  await choose(box, 'one', 'Load')
  await box.page.keyboard.press('ArrowDown')
  const free = box.worker.operations.claim({ ...HERE, model: 'one', kind: 'delete' })
  await box.page.keyboard.press('Enter')
  await box.waitFor('dialog .error', /This has to wait for the deletion of one\./)
  assert.deepEqual(await box.page.evaluate(() => [document.activeElement.value, document.activeElement.checked]), ['1', true])
  free()
  await box.page.keyboard.press('Enter')
  await box.until(async () => await box.dialog() === '')
  assert.equal(box.ollama.requests.findLast(({ path }) => path === '/api/generate').body.keep_alive, '5m')
})

test('nothing is offered for the models of a server that is no Ollama, or too old', async t => {
  const box = await open(t, { timings: SLOW, local: { models: [model('one')] } })
  const { page, ollama } = box
  await interrupted(box)
  ollama.loaded.push({ ...model('one'), size_vram: 0 })
  await box.click('Refresh')
  await box.until(async () => /Unload$/.test(await row(page, 'memory', 'one')))
  for (const [rule, words] of [[{ body: { version: '0.4.7' } }, /Too old/], [{ text: '<html>' }, /Not Ollama/]]) {
    for (const [action, sent] of [['Load', '/api/generate'], ['Delete', '/api/delete']]) {
      delete ollama.behavior['/api/version']
      await box.click('Refresh')
      await choose(box, 'one', action)
      ollama.behavior['/api/version'] = rule
      await box.box.worker.state.refresh('local')
      await box.waitFor('.empty', words)
      await box.until(async () => await box.dialog() === '')
      assert.equal(ollama.requests.some(({ path }) => path === sent), false)
    }
    assert.match(await row(page, 'memory', 'one'), /^one/)
    assert.deepEqual(await page.$$eval('main button', all => all.map(node => node.innerText).filter(text => ['Unload', 'Resume', 'Pull'].includes(text))), [])
  }
})

test('one model is the same by all of its names', async t => {
  const box = await open(t, { timings: SLOW, local: { models: [model('gemma3:latest')], behavior: { pull: HALF, '/api/generate': { silent: true } } } })
  const { page, ollama } = box
  await box.waitFor('[data-key="models"]', /gemma3/)
  ollama.loaded.push({ ...model('gemma3'), size_vram: 0 })
  await box.click('Refresh')
  await box.waitFor('[data-key="memory"]', /gemma3/)
  assert.deepEqual(await offered(box, 'gemma3:latest'), ['Details', 'Load', 'Unload', 'Chat', 'Update', 'Delete'])
  await pull(box, 'Gemma3')
  await box.waitFor('.operation', /45%/)
  await choose(box, 'gemma3:latest', 'Delete')
  await box.until(async () => /This has to wait for the pull of Gemma3 on This computer\./.test(await box.text('#toasts')))
  assert.equal(await box.dialog(), '')
  await box.click('Cancel the pull of Gemma3 on This computer')
  await box.waitFor('.operation', /Cancelled/)
  await choose(box, 'gemma3:latest', 'Load')
  await page.keyboard.press('Enter')
  await box.until(async () => /^gemma3 Loading….* Cancel$/.test(await row(page, 'memory', 'gemma3')))
  assert.match(await row(page, 'models', 'gemma3:latest'), /Loading/)
})

test('an open menu closes when it no longer offers what can be done', async t => {
  const box = await open(t, { timings: SLOW, local: { models: [model('one')], behavior: { '/api/generate': { silent: true } } } })
  await box.waitFor('[data-key="models"]', /one/)
  await box.click('Actions for one')
  await box.page.waitForSelector('.menu')
  await box.box.worker.state.refresh('local')
  await wait(100)
  assert.ok(await box.page.$('.menu'), 'it stays while nothing changed')
  await box.box.worker.operations.load({ ...HERE, model: 'one', keepAlive: null })
  await box.until(async () => !await box.page.$('.menu'))
  assert.deepEqual(await offered(box, 'one'), ['Details', 'Chat', 'Update', 'Delete'])
})

test('an open menu closes when its model runs on another host now', async t => {
  const box = await open(t, { timings: SLOW, local: { models: [model('one')] } })
  await box.waitFor('[data-key="models"]', /one/)
  await box.click('Actions for one')
  await box.page.waitForSelector('.menu')
  Object.assign(box.ollama.models[0], { remote_host: 'https://ollama.com', remote_model: 'one' })
  await box.box.worker.state.refresh('local')
  await box.until(async () => !await box.page.$('.menu'))
})

test('the time that was sent stays chosen until the answer is there', async t => {
  const box = await open(t, { timings: SLOW, local: { models: [model('one')] } })
  const { page } = box
  await box.waitFor('[data-key="models"]', /one/)
  await choose(box, 'one', 'Load')
  await page.keyboard.press('ArrowDown')
  const held = Promise.withResolvers()
  box.box.hold = name => name === 'model.load' ? held.promise : undefined
  const free = box.worker.operations.claim({ ...HERE, model: 'one', kind: 'delete' })
  await page.keyboard.press('Enter')
  await box.waitFor('dialog', /Starting/)
  await page.keyboard.press('ArrowDown')
  await page.click('dialog label:last-of-type')
  const chosen = () => page.$eval('dialog :checked', node => node.value)
  assert.equal(await chosen(), '1')
  box.box.hold = undefined
  held.resolve()
  await box.waitFor('dialog .error', /This has to wait/)
  assert.deepEqual(await page.evaluate(() => [document.activeElement.value, document.activeElement.checked]), ['1', true])
  await page.keyboard.press('ArrowDown')
  assert.equal(await chosen(), '2')
  free()
})

const hear = page => page.evaluate(() => {
  window.heard = []
  window.same = false // the same text again in the same place is not read out
  const last = new Map()
  const hint = document.querySelector('dialog [aria-live="polite"].hint')
  new MutationObserver(changes => {
    const node = hint ?? changes.map(({ target }) => target).find(node => node.matches?.('p.unseen:not([data-key])'))
    if (!node) return
    window.heard.push(node.textContent.trim())
    if (last.get(node) === node.textContent) window.same = true
    last.set(node, node.textContent)
  }).observe(hint ?? document.body, { subtree: true, childList: true, characterData: true })
})
const heard = page => page.evaluate(() => window.heard.filter(text => text && text !== 'This computer: Running.')) // the panel was only just opened

test('the same refusal again is read out again', async t => {
  const box = await open(t)
  await box.click('Pull a model')
  await box.page.keyboard.press('Enter')
  await box.waitFor('dialog .error', /Enter the name of a model/)
  await hear(box.page)
  await box.page.keyboard.press('Enter')
  await box.until(async () => (await heard(box.page)).length)
  assert.deepEqual(await heard(box.page), ['Enter the name of a model.'])
})

test('an end is announced once, also when the answer to its start comes after it', async t => {
  const box = await open(t, { local: { behavior: { pull: [{ status: 'pulling' }, 800, { error: 'no such model' }] } } })
  await hear(box.page)
  const held = Promise.withResolvers()
  box.box.hold = name => name === 'model.pull' ? held.promise : undefined
  await pull(box, 'one')
  await box.until(async () => (await heard(box.page)).length)
  await wait(1000) // what is said just before a dialog closes is said again
  held.resolve()
  await box.until(async () => await box.dialog() === '')
  await wait(100)
  assert.deepEqual(await heard(box.page), ['Failed: the pull of one on This computer.'])
})
