import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { model } from './fake-ollama.mjs'
import { TIMINGS } from '../worker/state.mjs'
import { FAST, another, named, open, picture, readable, tabThrough, wide } from './panel.mjs'

const LONG = 'a-model-with-a-name-of-sixty-characters-without-one-space:60b'
const QUICK = { ...FAST, speed: 1 }
const names = page => page.$$eval('[data-key="models"] .model-name', all => all.map(node => node.firstChild.data))
const ten = () => ['gemma3:4b', 'llama3.2', 'CodeGemma', 'qwen3', 'mistral', 'phi4', 'gemma3:27b', 'nomic-embed-text', 'deepseek-r1', 'smollm2']
  .map((name, i) => model(name, { size: (i * 7 % 10 + 1) * 1_000_000_000, modified_at: `2026-0${i % 9 + 1}-02T03:04:05Z` }))

// A row that is not painted yet has no innerText.
const texts = (box, list) => box.until(async () => {
  const all = await box.page.$$eval(`[data-key="${list}"] .model`, all => all.map(node => node.innerText.replace(/\s+/g, ' ')))
  return all.every(Boolean) && all
})

async function details(box, name, scope = '[data-key="models"]') {
  await box.click(`Actions for ${name}`, `${scope} *`)
  await box.click('Details')
  await box.until(async () => !await box.page.$('dialog .skeleton'))
}

// The list

test('filter and sort', async t => {
  const box = await open(t, { local: { models: ten() } })
  const { page, type, until, text } = box
  await until(async () => (await names(page)).length === 10)
  assert.deepEqual(await names(page), ['CodeGemma', 'deepseek-r1', 'gemma3:27b', 'gemma3:4b', 'llama3.2', 'mistral', 'nomic-embed-text', 'phi4', 'qwen3', 'smollm2'])
  await type('filter', ' GEM ')
  await page.select('[name="sort"]', 'size')
  await until(async () => (await names(page)).length === 3)
  assert.deepEqual(await names(page), ['CodeGemma', 'gemma3:27b', 'gemma3:4b'])
  assert.match(await text('[data-key="models"] .section-head'), /Models\s+10\s+55 GB/)
  assert.equal(await page.evaluate(() => document.activeElement.name), 'filter')
  await page.select('[name="sort"]', 'modified')
  await until(async () => (await names(page))[0] === 'gemma3:27b')
  await type('filter', 'nothing')
  await until(async () => /No model has “nothing” in its name/.test(await text('[data-key="models"]')))
})

test('a model says what is known about it, a remote one has a badge', async t => {
  const box = await open(t, { local: { models: [model('gemma3', { size: 3_338_801_804 }), model('big:cloud', { size: 400, remote_host: 'https://ollama.example.com', details: {} })] } })
  const { page, until } = box
  await until(async () => (await names(page)).length === 2)
  const rows = await texts(box, 'models')
  assert.match(rows[0], /^big:cloud ?Remote Jan 2, 2026, 3:04\sAM$/)
  assert.match(rows[1], /^gemma3 3\.34 GB ?4B ?Q4_K_M ?gemma3 ?Jan 2, 2026, 3:04\sAM$/)
  assert.deepEqual(await box.menu('big:cloud'), ['Details', 'Chat', 'Update', 'Delete'])
})

test('without models Pull is offered, and a list that fails is no empty list', async t => {
  const { ollama, page, waitFor, click, text } = await open(t, { ...QUICK })
  await waitFor('[data-key="models"]', /No models are installed[^]*Pull a model/)
  ollama.behavior['/api/tags'] = { status: 500, body: { error: 'the disk is gone' } }
  await click('Refresh')
  await waitFor('[data-key="models"]', /The models cannot be read\s+the disk is gone\s+Try again/)
  assert.ok(!/No models/.test(await text('main')))
  const other = await another(t, { behavior: { '/api/tags': { status: 500, body: { error: 'the disk is gone' } } } })
  const failing = await open(t, { ...QUICK, timings: { ...QUICK.timings, checkMs: 60_000 }, localUrl: other.url }) // so that only the person tries again
  await failing.waitFor('[data-key="models"]', /The models cannot be read\s+the disk is gone\s+Try again/)
  assert.ok(!/No models/.test(await failing.text('main')))
  delete other.behavior['/api/tags']
  await wait(500) // longer than a check takes to come by itself with the usual times
  assert.match(await failing.text('[data-key="models"]'), /The models cannot be read/)
  await failing.click('Try again')
  await failing.waitFor('[data-key="models"]', /No models are installed/)
  assert.ok(await text('main'))
  assert.equal(await page.$('main img'), null)
})

test('2,000 models with long names are all found', async t => {
  const models = Array.from({ length: 2000 }, (_, i) => model(`${String(i).padStart(4, '0')}-${'n'.repeat(190)}:tag`, { size: (i * 7919 % 2000 + 1) * 1e6 }))
  const { page, type, until, box } = await open(t, { ...QUICK, local: { models } })
  await until(async () => (await names(page)).length === 2000)
  assert.equal(new Set(await names(page)).size, 2000)
  assert.equal((await names(page))[0], models[0].name)
  await page.select('[name="sort"]', 'size')
  await until(async () => (await names(page))[0] === models.reduce((a, b) => a.size > b.size ? a : b).name)
  await type('filter', '1999-')
  await until(async () => (await names(page)).length === 1)
  await type('filter', 'n')
  await until(async () => (await names(page)).length === 2000)
  // What did not change is not made again.
  await page.evaluate(() => { window.first = document.querySelector('[data-key="models"] .model'); window.made = 0; const { createElement } = document; document.createElement = function (...tag) { window.made++; return createElement.apply(this, tag) } })
  box.worker.state.changed()
  await wait(100)
  const { made, same } = await page.evaluate(() => ({ made: window.made, same: window.first === document.querySelector('[data-key="models"] .model') }))
  assert.ok(made > 5 && made < 2000, `${made} elements were made`)
  assert.ok(same)
})

test('a late answer of a server that was left does not replace the models of the next', async t => {
  const other = await another(t, { models: [model('theirs')] })
  const { page, ollama, until, waitFor } = await open(t, { local: { models: [model('mine')], behavior: { '/api/tags': { delay: 400 } } }, servers: [{ name: 'Other', address: other.url }] })
  await until(() => ollama.requests.some(({ path }) => path === '/api/tags'))
  await page.click('.server:nth-child(2) .server-main')
  await waitFor('[data-key="models"]', /theirs/)
  await wait(500)
  assert.deepEqual(await names(page), ['theirs'])
  await page.click('.server:nth-child(1) .server-main')
  await until(async () => (await names(page))[0] === 'mine')
})

test('a line above the rows that comes and goes leaves the rows and the focus alone', async t => {
  const { ollama, page, worker, until, text } = await open(t, { local: { models: ten() } })
  await until(async () => (await names(page)).length === 10)
  await page.focus('[name="filter"]')
  for (const status of [500, undefined]) {
    ollama.behavior['/api/tags'] = { status }
    worker.state.refresh('local')
    await until(async () => /Out of date/.test(await text('[data-key="models"]')) === (status === 500))
    assert.equal((await names(page)).length, 10)
    assert.equal(await page.evaluate(() => document.activeElement.name), 'filter')
  }
})

test('filter and sort say what they do also after another server was shown', async t => {
  const other = await another(t, { models: [model('small', { size: 1 }), model('large', { size: 2 })] })
  const { page, until, type, value, waitFor } = await open(t, { local: { models: ten() }, servers: [{ name: 'Other', address: other.url }] })
  await until(async () => (await names(page)).length === 10)
  await type('filter', 'l')
  await page.select('[name="sort"]', 'size')
  await page.click('.server:nth-child(2) .server-main')
  await until(async () => (await names(page))[0] === 'large')
  assert.deepEqual([await names(page), await value('filter'), await value('sort')], [['large', 'small'], 'l', 'size'])
  await type('filter', '')
  await page.select('[name="sort"]', 'name')
  await page.click('.server:nth-child(1) .server-main')
  await until(async () => (await names(page)).length === 10)
  assert.deepEqual([(await names(page))[0], await value('filter'), await value('sort')], ['CodeGemma', '', 'name'])
  await waitFor('[data-key="models"]', /CodeGemma/)
})

test('how many models were found is said by one element that stays', async t => {
  const { page, until, type } = await open(t, { local: { models: ten() } })
  await until(async () => (await names(page)).length === 10)
  const said = () => page.$eval('[data-key="found"]', node => [node === (window.first ??= node), node.textContent])
  assert.deepEqual(await said(), [true, ''])
  for (const [typed, text] of [['gem', '3 models'], ['gemx', '0 models'], ['gem', '3 models']]) {
    await type('filter', typed)
    assert.deepEqual(await said(), [true, text])
  }
})

test('rows keep their own number, size and time until the next ones are there', async t => {
  const { page, box, ollama, worker, until, text, waitFor } = await open(t, { local: { models: ten() } })
  await until(async () => (await names(page)).length === 10)
  let go
  const held = new Promise(resolve => { go = resolve })
  box.hold = (name, input) => name === 'list' && input.kind === 'models' ? held : undefined
  ollama.models.push(model('new', { size: 45_000_000_000 }))
  worker.state.refresh('local')
  await waitFor('.server', /11 models/)
  assert.match(await text('[data-key="models"] .section-head'), /Models\s+10\s+55 GB/)
  go()
  await waitFor('[data-key="models"] .section-head', /Models\s+11\s+100 GB/)
})

test('rows that are older than what the worker knows are marked when that is out of date', async t => {
  const { page, box, ollama, worker, until, text, waitFor } = await open(t, { local: { models: ten() } })
  await until(async () => (await names(page)).length === 10)
  let go
  const wait = () => { go = undefined; box.hold = (name, input) => name === 'list' && input.kind === 'models' ? new Promise(resolve => { go = resolve }) : undefined }
  wait()
  ollama.models.push(model('new'))
  worker.state.refresh('local')
  await until(() => go)
  const first = go
  ollama.models.push(model('newer'))
  await worker.state.refresh('local')
  ollama.behavior['/api/tags'] = { status: 500 }
  await worker.state.refresh('local')
  await waitFor('[data-key="models"]', /Out of date, read at/)
  assert.equal((await names(page)).length, 10)
  wait()
  first()
  await until(() => go) // the next one is asked for, so the one before is there
  assert.equal((await names(page)).length, 11)
  assert.match(await text('[data-key="models"]'), /Out of date, read at/)
  go()
  await until(async () => (await names(page)).length === 12)
})

test('models that cannot be shown are not called missing', async t => {
  const other = await another(t, { models: [model('gemma3')] })
  const { page, ollama, type, waitFor, text } = await open(t, { ...QUICK, local: { models: [model('x'.repeat(2001))] }, servers: [{ name: 'Other', address: other.url }] })
  await page.click('.server:nth-child(2) .server-main')
  await page.waitForSelector('[name="filter"]')
  await type('filter', 'gem')
  await page.click('.server:nth-child(1) .server-main')
  await waitFor('[data-key="models"]', /Models\s+1\s[^]*1 model is left out/)
  assert.ok(!/No model/.test(await text('[data-key="models"]')))
  assert.equal(await page.$('[name="filter"]'), null)
  ollama.loaded.push({ ...model('x'.repeat(2001)), size: 1 })
  await waitFor('[data-key="memory"]', /In memory\s+1\s+1 model is left out/)
  assert.ok(!/No model/.test(await text('main')))
})

test('a list that arrives late does not hide that a newer reading failed', async t => {
  const { page, box, ollama, worker, until, text } = await open(t, { local: { models: ten() } })
  await until(async () => (await names(page)).length === 10)
  let go
  box.hold = (name, input) => name === 'list' && input.kind === 'models' ? new Promise(resolve => { go = resolve }) : undefined
  ollama.models.push(model('new'))
  worker.state.refresh('local')
  await until(() => go)
  ollama.behavior['/api/tags'] = { status: 500, body: { error: 'the disk is gone' } }
  await worker.state.refresh('local')
  await wait(TIMINGS.gapMs + 200) // the page has heard of it
  go()
  await until(async () => (await names(page)).length === 11)
  assert.match(await text('[data-key="models"]'), /Out of date, read at .*the disk is gone/)
  // Also while the next version is still on its way.
  delete ollama.behavior['/api/tags']
  go = undefined
  ollama.models.push(model('newer'))
  worker.state.refresh('local')
  await until(() => go)
  await wait(100)
  assert.match(await text('[data-key="models"]'), /Out of date, read at .*the disk is gone/)
  box.hold = undefined
  go()
  await until(async () => (await names(page)).length === 12)
})

test('rows that are used after a server left and came back are complete', async t => {
  const { ollama, page, until, waitFor } = await open(t, { ...QUICK, local: { models: ten() } })
  await until(async () => (await names(page)).length === 10)
  ollama.behavior['/api/version'] = { status: 500 }
  await waitFor('.empty', /Not answering/)
  delete ollama.behavior['/api/version']
  await until(async () => (await names(page)).length === 10)
})

// Details

test('details show what the server reports, and leave out what it does not', async t => {
  const box = await open(t, { local: { models: [model('full', { show: { capabilities: ['completion', 'vision'], parameters: 'temperature 1', template: '{{ .Prompt }}', license: 'MIT' } }), model('old')] } })
  await details(box, 'full')
  const shown = await box.dialog()
  for (const part of [/full/, /Family\s+gemma3/, /Parameters\s+4B/, /Quantization\s+Q4_K_M/, /Format\s+gguf/, /Context length\s+131,072 tokens/, /Capabilities\s+completion\s+vision/, /Settings\s+temperature 1/, /Template\s+\{\{ \.Prompt \}\}/, /License\s+MIT/]) assert.match(shown, part)
  assert.ok(!/left out/.test(shown))
  await box.page.keyboard.press('Escape')
  await details(box, 'old')
  assert.match(await box.dialog(), /Family/)
  assert.ok(!/Capabilities|License|Template|undefined|null/.test(await box.dialog()))
})

test('details that hold nothing are left out, and the outcome is said', async t => {
  const box = await open(t, { local: { models: [model('plain', { show: { capabilities: [] } })] } })
  await box.until(async () => (await names(box.page)).length === 1)
  let go
  box.box.hold = name => name === 'model.show' ? new Promise(resolve => { go = resolve }) : undefined
  await box.click('Actions for plain')
  await box.click('Details')
  await box.until(() => go)
  const said = () => box.page.$eval('dialog [role="status"]', node => [node === (window.first ??= node), node.textContent])
  assert.deepEqual(await said(), [true, 'Loading…'])
  go()
  await box.waitFor('dialog', /Family/)
  assert.deepEqual(await said(), [true, 'The details are shown.'])
  assert.ok(!/Capabilities/.test(await box.dialog()))
})

test('details that got lost are asked for again', async t => {
  const box = await open(t, { ...QUICK, local: { models: [model('one')] } })
  await box.until(async () => (await names(box.page)).length === 1)
  let lost = 0
  box.box.hold = name => name === 'model.show' && lost++ < 1 ? 'lost' : undefined
  await details(box, 'one')
  assert.match(await box.dialog(), /Family/)
  assert.equal(lost, 2)

  await box.page.keyboard.press('Escape')
  lost = -1000
  await box.click('Actions for one')
  await box.click('Details')
  await box.until(() => lost > -1000)
  await box.page.keyboard.press('Escape')
  await wait(600) // the next try would come now
  assert.equal(lost, -999)
})

test('details close when their server points elsewhere, and a late answer is not shown', async t => {
  const other = await another(t, { models: [model('one', { details: { family: 'theirs' } })] })
  const { url } = await another(t, { models: [model('one', { details: { family: 'mine' } })] })
  const box = await open(t, { servers: [{ name: 'Moved', address: url }] })
  await box.page.click('.server:nth-child(2) .server-main')
  await box.until(async () => (await names(box.page))[0] === 'one')
  let go
  box.box.hold = name => name === 'model.show' && !go ? new Promise(resolve => { go = resolve }) : undefined
  await box.click('Actions for one')
  await box.click('Details')
  await box.until(() => go)
  await box.worker.servers.save({ ...box.at[0], input: { kind: 'address', name: 'Moved', address: other.url } })
  await box.until(async () => await box.dialog() === '')
  go()
  await box.until(async () => (await names(box.page))[0] === 'one')
  assert.equal(await box.page.$('dialog'), null)
  await details(box, 'one')
  assert.match(await box.dialog(), /Family\s+theirs/)
})

test('a model that is gone says so, and the list is read again, also while another server is checked', async t => {
  const other = await another(t)
  const box = await open(t, { local: { models: ten() }, servers: [{ name: 'Other', address: other.url }] })
  other.behavior['*'] = { silent: true }
  await box.click('Actions for Other')
  await box.click('Check again')
  await box.until(async () => (await names(box.page)).length === 10)
  box.ollama.models.splice(0, 1)
  await details(box, 'gemma3:4b')
  assert.match(await box.dialog(), /This model is no longer installed/)
  await box.until(async () => (await names(box.page)).length === 9)
})

test('the tests send no click to what covers a button', async t => {
  const box = await open(t, { local: { models: [model('one')] } })
  await box.page.evaluate(() => {
    const cover = document.createElement('div')
    cover.style.cssText = 'position: fixed; inset: 0; z-index: 9'
    cover.onclick = () => { window.covered = true }
    document.body.append(cover)
  })
  await assert.rejects(box.click('Pull a model'), /the click never reached button Pull a model/)
  assert.equal(await box.page.evaluate(() => window.covered), undefined)
})

test('markup in a license is text', async t => {
  const license = '<img src=x onerror="window.ran = true"><script>window.ran = true</script>'
  const box = await open(t, { local: { models: [model('bad', { show: { license, template: license, parameters: license, capabilities: [license] } })] } })
  await details(box, 'bad')
  assert.equal(await box.page.$$eval('dialog pre', all => all.filter(node => node.childElementCount === 0).at(-1).innerText), license)
  await wait(50)
  assert.deepEqual(await box.page.evaluate(() => [document.querySelectorAll('img, dialog script').length, window.ran === true]), [0, false])
})

test('very long details are cut below the limit of Orca, and say so', async t => {
  for (const char of ['€', '\u0001']) {
    const long = char.repeat(Math.ceil(2_000_000 / Buffer.byteLength(JSON.stringify(char).slice(1, -1))))
    const many = Array.from({ length: 60 }, () => char.repeat(3000))
    const box = await open(t, { local: { models: [model('long', { show: { license: long, template: long, parameters: long, capabilities: many }, details: { family: long, format: long, parameter_size: long, quantization_level: long } })] } })
    await details(box, 'long')
    const parts = await box.page.$$eval('dialog pre', all => all.map(node => node.textContent.length))
    assert.deepEqual(parts, Array(3).fill(Math.floor(250_000 / Buffer.byteLength(JSON.stringify(char).slice(1, -1)))))
    assert.equal((await box.dialog()).match(/The rest was left out/g).length, 8)
  }
})

// Memory

test('models in memory, one without a time limit', async t => {
  const box = await open(t, { ...QUICK, local: { models: ten() } })
  const { ollama, waitFor } = box
  await waitFor('[data-key="memory"]', /In memory\s+0\s+No model is in memory/)
  const loaded = (name, more) => ollama.loaded.push({ ...model(name), size: 6_000_000_000, size_vram: 3_000_000_000, context_length: 8192, ...more })
  loaded('gemma3:4b', { expires_at: '2318-01-01T00:00:00Z' })
  loaded('qwen3', { expires_at: new Date(Date.now() + 4.5 * 60_000).toISOString() })
  loaded('phi4', { expires_at: new Date(Date.now() + 20_000).toISOString(), size_vram: 0 })
  loaded('only-gpu', { size: 0, expires_at: '2318-01-01T00:00:00Z' })
  await waitFor('[data-key="memory"]', /In memory\s+4/)
  const rows = await texts(box, 'memory')
  assert.match(rows[0], /^gemma3:4b 6 GB .*3 GB in GPU memory \(50%\).*8,192 tokens.*Until unloaded Unload$/)
  assert.match(rows[1], /Unloads in 5 min Unload$/)
  assert.match(rows[3], /^only-gpu 3 GB in GPU memory 8,192 tokens/)
  assert.match(rows[2], /0 B in GPU memory \(0%\).*Unloads in under a minute Unload$/)
  await waitFor('.server', /4 in memory/)
  ollama.behavior['/api/ps'] = { status: 500, body: { error: 'no memory' } }
  await waitFor('[data-key="memory"]', /In memory\s+4\s+Out of date, read at \d.* no memory\s+gemma3:4b/)
})

test('the last models in memory stay when the server is gone', async t => {
  const { ollama, waitFor } = await open(t, { ...QUICK, local: { models: ten() } })
  ollama.loaded.push({ ...model('phi4'), size: 6_000_000_000, size_vram: 0 })
  await waitFor('[data-key="memory"]', /In memory\s+1/)
  await ollama.close()
  await waitFor('.empty', /Not answering|Not running/)
  await waitFor('[data-key="memory"]', /In memory\s+1\s+Out of date, read at \d.*\s+phi4/)
})

test('models in memory that were never read say why', async t => {
  const { waitFor } = await open(t, { ...QUICK, local: { models: ten(), behavior: { '/api/ps': { status: 500, body: { error: 'no memory' } } } } })
  await waitFor('[data-key="memory"]', /In memory\s+no memory/)
})

// Look and keyboard

test('the head of a long list with a large sum fits into 280 pixels', async t => {
  const { page, until } = await open(t, { ...QUICK, width: 280, local: { models: Array.from({ length: 1500 }, (_, i) => model(`m${i}:1b`, { size: 88.8e9 })) } })
  await until(() => page.$('[data-key="models"] .model'))
  assert.deepEqual(await wide(page), [])
  assert.ok(await page.$eval('[data-key="models"] .section-head', node => node.scrollWidth <= node.clientWidth && node.offsetHeight <= 30))
})

test('a long name fits at every width, and every action is reached with the keyboard', async t => {
  const models = [model(LONG, { show: { capabilities: ['completion', 'tools', 'thinking'], license: 'MIT License\n\nPermission is hereby granted. '.repeat(30), template: '{{ .Prompt }}', parameters: 'stop "<end_of_turn>"' } }), ...ten(), model('big:cloud', { remote_host: 'https://ollama.example.com' })]
  const box = await open(t, { ...QUICK, local: { models } })
  const { page, ollama, until } = box
  ollama.loaded.push({ ...model(LONG), size: 6_000_000_000, size_vram: 3_000_000_000, context_length: 8192, expires_at: '2318-01-01T00:00:00Z' })
  await until(async () => (await names(page)).length === 12)
  await until(async () => await page.$('[data-key="memory"] .model'))
  for (const width of [280, 400, 700]) {
    await page.setViewport({ width, height: 720 })
    assert.deepEqual(await wide(page), [], `${width}`)
    await picture(page, `models-list-${width}`)
    await readable(page, `models ${width}`)
    await details(box, LONG)
    assert.deepEqual(await wide(page), [], `details ${width}`)
    await picture(page, `models-details-${width}`)
    await readable(page, `details ${width}`)
    await page.keyboard.press('Escape')
    await until(async () => await box.dialog() === '')
  }
  await page.setViewport({ width: 280, height: 720 })
  await named(page, 'models')
  await page.focus('[name="sort"]')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await box.waitFor('dialog', /Family/)
  await page.keyboard.press('Escape')
  await until(async () => await box.dialog() === '')
  assert.equal(await page.evaluate(() => document.activeElement.className), 'model-main')
  const all = await tabThrough(page)
  assert.deepEqual(all.filter(({ ring }) => !ring), [])
  for (const name of ['Filter models', 'Sort by', `Actions for ${LONG}`, 'Actions for smollm2']) assert.ok(all.some(control => control.name === name), `${name} in ${JSON.stringify(all.map(control => control.name))}`)
})
