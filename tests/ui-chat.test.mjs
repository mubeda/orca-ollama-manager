// The chat view, with the plugin's real worker and a stand-in for Ollama.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { DONE, model, says } from './fake-ollama.mjs'
import { fakeOrca } from './fake-orca.mjs'
import { LIMITS } from '../worker/ollama.mjs'
import { FAST, TOKEN, another, https, named, open, picture, readable, tabThrough, wide } from './panel.mjs'

const TWO = () => [model('gemma3:4b'), model('qwen3:8b')]
const never = new Promise(() => {})
const PATIENT = { speed: 1, limits: { ...LIMITS, checkMs: 60_000 } } // for a test that holds the list of models while it acts in the page

// An answer that the test writes part by part.
function byHand() {
  const steps = []
  let more = Promise.withResolvers()
  return {
    * script() {
      for (;;) {
        while (steps.length) {
          const step = steps.shift()
          if (step === 'end') return
          yield step
        }
        yield more.promise
      }
    },
    give(...parts) {
      steps.push(...parts.map(part => typeof part === 'string' && part !== 'end' && part !== 'close' ? says(part) : part))
      more.resolve()
      more = Promise.withResolvers()
    }
  }
}

// What a test does with the chat view of one page.
function talker({ page, until, click }, ollama) {
  const has = selector => page.$(selector).then(Boolean)
  const turns = () => page.$$eval('.turn', nodes => nodes.map(node => ({
    said: node.querySelector('.said p').textContent, model: node.querySelector('.answer h3').innerText,
    text: node.querySelector('.text')?.innerText ?? '', foot: [...node.querySelectorAll('.answer > :is(p, .meta)')].map(line => line.innerText.replaceAll('\n', ' ')).join(' | '),
    buttons: [...node.querySelectorAll('.answer-actions button')].map(one => one.innerText)
  })))
  const me = {
    turns, has,
    asked: () => ollama.requests.filter(({ path }) => path === '/api/chat').map(({ body }) => body),
    field: () => page.$eval('.chat textarea', node => node.value),
    lines: () => page.$$eval('.chat-notes > p', nodes => nodes.map(node => node.innerText).join(' | ')),
    model: () => page.$eval('.chat select', node => node.selectedOptions[0].text),
    main: () => page.$eval('.chat-field button', node => node.innerText),
    write: async text => { await page.focus('.chat textarea'); await page.keyboard.type(text) },
    fill: text => page.$eval('.chat textarea', (node, text) => {
      node.focus()
      node.value = text
      node.dispatchEvent(new Event('input', { bubbles: true }))
    }, text),
    enter: () => page.keyboard.press('Enter'),
    send: async text => { await me.write(text); await me.enter() },
    last: check => until(async () => { const one = (await turns()).at(-1); return one && check(one) && one }, `the last turn: ${check}`),
    ended: () => until(async () => (await me.main()) === 'Send' && !/Sending/.test(await me.lines()) && (await turns()).at(-1), 'the answer never ended'),
    line: pattern => until(async () => pattern.test(await me.lines()), `no line ${pattern}`),
    // While a server is checked its models are not in the list, and a choice of one that is not there does nothing.
    pick: name => until(() => page.$eval('.chat select', (select, name) => {
      if (![...select.options].some(({ value }) => value === name)) return false
      select.value = name
      select.dispatchEvent(new Event('input', { bubbles: true }))
      select.dispatchEvent(new Event('change', { bubbles: true }))
      return true
    }, name), `${name} is not in the list`),
    async discard() {
      await click('New chat')
      await click('New chat', 'dialog')
    }
  }
  return me
}

// The address by which the worker knows This computer.
const local = ({ box }) => ({ serverId: 'local', dest: box.worker.servers.list().find(({ id }) => id === 'local').dest })
const select = async ({ box }, at) => assert.ok((await box.orca.request('select', at, { panel: 'window 2' })).ok)

async function begin(t, { answers, models = TWO(), behavior = {}, into = true, local = {}, ...options } = {}) {
  let n = 0
  const box = await open(t, { ...FAST, ...options, local: { models, ...local, behavior: { chat: () => answers?.[n++]?.script?.() ?? answers?.[n - 1], ...behavior } } })
  const me = { ...box, ...talker(box, box.ollama) }
  if (box.at[0]) await select(me, { serverId: box.at[0].id, dest: box.at[0].dest })
  if (into) {
    if (box.at[0]) await box.until(async () => /Running/.test(await box.text('.server.chosen')) && await box.page.$eval('.server.chosen .server-name', (node, name) => node.innerText === name, options.servers[0].name))
    await box.until(() => me.has('#app [data-key="chat"]'), 'no Chat')
    await box.click('Chat')
    await box.until(async () => await me.has('.chat textarea') && await me.model() !== 'Choose a model', 'no model was selected')
  }
  me.window = async options => {
    const view = await box.second(options)
    const other = { ...view, ...talker(view, box.ollama) }
    if (into) {
      await other.until(() => other.has('#app [data-key="chat"]'), 'no Chat')
      await other.click('Chat')
      await other.until(() => other.has('.chat textarea'), 'no chat view')
    }
    return other
  }
  return me
}

// Holds back the list of models until the test gives it.
function holdList({ ollama }) {
  const { promise, resolve } = Promise.withResolvers()
  ollama.behavior['/api/tags'] = { until: promise }
  return () => {
    delete ollama.behavior['/api/tags']
    resolve()
  }
}

// What the worker knows of the conversation.
const known = me => me.box.orca.request('chat.read', { ...local(me), version: null }, { panel: 'window 9' })

// Holds back what the page reads of the conversation until the test gives it, so it knows of no change, however long the test takes.
// `reply` waits for the reply to something else that the page asked meanwhile.
function holdReading({ box, until }) {
  const { promise, resolve } = Promise.withResolvers()
  const replies = {}
  box.hold = async (name, input, value) => {
    if (name === 'chat.read') await promise
    else replies[name] = value
  }
  return {
    reply: name => until(() => replies[name], `no reply to ${name}`),
    give() {
      box.hold = undefined
      resolve()
    }
  }
}

// Orca takes no more messages of these names, until the test lets it.
function refuse({ box }, ...names) {
  const { orca } = box
  const { request } = orca
  const refused = []
  orca.request = (name, ...rest) => {
    if (!names.includes(name)) return request.call(orca, name, ...rest)
    refused.push(name)
    throw Object.assign(new Error('rate_limited'), { code: 'rate_limited', retryAfterMs: 30 })
  }
  return { refused, end() { orca.request = request } }
}

// The reply to a message is lost, and everything else waits until Orca ends it with the plugin.
const unheard = (name, input, { signal }) => new Promise((resolve, reject) => {
  const gone = () => reject(Object.assign(new Error('unavailable'), { code: 'unavailable' }))
  if (name === 'chat.send' || signal.aborted) gone()
  else signal.addEventListener('abort', gone)
})

// Sending

test('a message goes out with Return and with Send, and the answer has its numbers', async t => {
  const me = await begin(t)
  await me.send('Hi')
  assert.deepEqual(await me.ended(), { said: 'Hi', model: 'gemma3:4b', text: 'Hello there', foot: '120 tokens 30.0 tokens/s 6.2 s', buttons: ['Copy', 'Regenerate'] })
  assert.equal(await me.field(), '')
  await me.write('Again')
  await me.click('Send')
  await me.until(async () => (await me.turns()).length === 2)
  await me.ended()
  assert.deepEqual(me.asked().map(({ messages }) => messages.length), [1, 3])
  assert.deepEqual((await me.turns()).map(({ buttons }) => buttons), [['Copy'], ['Copy', 'Regenerate']])
})

test('Shift and Return, a character that is composed, and a blank text send nothing', async t => {
  const me = await begin(t)
  await me.enter()
  await me.write('  ')
  await me.enter()
  await me.fill('a')
  await me.page.keyboard.down('Shift')
  await me.enter()
  await me.page.keyboard.up('Shift')
  await me.write('b')
  assert.equal(await me.field(), 'a\nb')
  await me.page.$eval('.chat textarea', node => node.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true })))
  await wait(100)
  assert.deepEqual(me.requests.filter(({ name }) => name === 'chat.send'), [])
  assert.deepEqual(await me.turns(), [])
})

test('while an answer is written Return sends nothing and the text stays', async t => {
  const answer = byHand()
  const me = await begin(t, { answers: [answer] })
  await me.send('one')
  await me.last(({ foot }) => /has not answered yet/.test(foot))
  assert.equal(await me.main(), 'Stop')
  await me.send('two')
  answer.give('Yes', DONE, 'end')
  await me.ended()
  assert.equal(await me.field(), 'two')
  assert.equal(me.asked().length, 1)
})

test('a text that Orca would not take is not sent, and a long one below that is sent whole', async t => {
  const me = await begin(t)
  await me.fill('"'.repeat(40_000))
  await me.enter()
  await me.line(/too long/)
  assert.equal((await me.field()).length, 40_000)
  assert.equal(me.sent('chat.send'), 0)
  await me.fill('"'.repeat(30_000))
  await me.enter()
  await me.ended()
  assert.equal(me.asked()[0].messages[0].content, '"'.repeat(30_000))
  assert.equal(await me.lines(), '')
})

for (const [what, before] of [['took', false], ['did not take', true]]) {
  test(`the reply to a message is lost, and the worker ${what} it`, async t => {
    const me = await begin(t)
    const { orca } = me.box
    const { request } = orca
    let lost = 0
    orca.request = async (name, ...rest) => {
      if (name !== 'chat.send' || lost++) return request.call(orca, name, ...rest)
      if (!before) await request.call(orca, name, ...rest)
      await wait(100)
      throw Object.assign(new Error('unavailable'), { code: 'unavailable' })
    }
    await me.send('Hi')
    await me.write(' and more')
    if (before) {
      await me.line(/did not take/)
      assert.equal(await me.field(), 'Hi and more')
      assert.deepEqual(await me.turns(), [])
    } else {
      await me.until(async () => await me.field() === ' and more')
      await me.ended()
      assert.deepEqual((await me.turns()).map(({ said }) => said), ['Hi'])
    }
    await wait(100)
    assert.equal(lost, 1)
  })
}

for (const [what, change, left, sent = 'Hi'] of [
  ['replaced by one that begins the same', async ({ page }) => { await page.$eval('.chat textarea', node => node.select()); await page.keyboard.type('History') }, 'History'],
  ['replaced at once', async ({ page }) => { await page.$eval('.chat textarea', node => node.select()); await page.keyboard.sendCharacter('History') }, 'History'],
  ['cut and written again', async ({ page }) => { await page.keyboard.press('Backspace'); await page.keyboard.type('istory') }, 'History'],
  ['set by another program', me => me.fill('Other'), 'Other'],
  ['set by another program to one that begins the same', me => me.fill('History'), 'History'],
  ['set by another program after a key that another one took', async me => {
    await me.page.$eval('.chat textarea', node => {
      node.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: 'x' }))
      node.value = 'History'
      node.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText', data: 'History' }))
    })
  }, 'History'],
  ['put in by a command of the page after a key that another one took', async me => {
    await me.page.$eval('.chat textarea', node => {
      node.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: 'x' }))
      node.select()
      document.execCommand('insertText', false, 'History')
    })
  }, 'History'],
  ['shortened', async ({ page }) => { await page.keyboard.press('Backspace') }, 'H'],
  ['typed once more, and the first one is deleted', async ({ page }) => {
    await page.keyboard.type('a')
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('Backspace')
  }, 'a', 'a'],
  ['typed once more, and the word before it is deleted', async ({ page }) => {
    await page.keyboard.type('xfoo')
    await page.$eval('.chat textarea', node => node.setSelectionRange(4, 4))
    await page.keyboard.press('Backspace', { commands: ['deleteWordBackward'] })
  }, 'foo', 'foo'],
  ['continued by a word that is deleted again', async ({ page }) => {
    await page.keyboard.type(' more')
    await page.keyboard.press('Backspace', { commands: ['deleteWordBackward'] })
  }, ' '],
  ['continued', async ({ page }) => {
    await page.keyboard.down('Shift')
    await page.keyboard.press('Enter')
    await page.keyboard.up('Shift')
    await page.keyboard.type('  more')
  }, '\n  more']
]) test(`the text in the field is ${what} before the reply comes`, async t => {
  const me = await begin(t)
  const { promise, resolve } = Promise.withResolvers()
  me.box.hold = async name => { if (name === 'chat.send') await promise }
  await me.send(sent)
  await me.until(() => me.asked().length === 1)
  await change(me)
  resolve()
  await me.ended()
  assert.equal(await me.field(), left)
})

test('a reply that is lost after the page knows the plugin was started again says nothing false', async t => {
  const me = await begin(t)
  const { promise, resolve } = Promise.withResolvers()
  me.box.hold = async name => {
    if (name !== 'chat.send') return
    await promise
    return 'lost'
  }
  await me.send('Hi')
  await me.until(async () => (await me.turns()).length === 1)
  await me.box.restart(FAST)
  await me.until(async () => (await me.turns()).length === 0)
  resolve()
  await me.line(/cannot say whether/)
  assert.equal(await me.field(), 'Hi')
})

test('between the reply to a message and the conversation with it nothing else is offered', async t => {
  const me = await begin(t, { answers: [[says('Some'), never]] })
  const { promise, resolve } = Promise.withResolvers()
  me.box.hold = async name => { if (name === 'chat.read') await promise }
  await me.send('Hi')
  await me.until(async () => await me.field() === '')
  assert.deepEqual([await me.main(), await me.lines(), (await me.turns()).length], ['Stop', 'Sending…', 0])
  me.box.hold = undefined
  resolve()
  await me.last(({ text }) => text === 'Some')
  assert.deepEqual([await me.main(), await me.lines()], ['Stop', ''])
})

test('a reply that comes after the plugin was started again leaves nothing waiting', async t => {
  const me = await begin(t)
  const { promise, resolve } = Promise.withResolvers()
  me.box.hold = async name => { if (name === 'chat.send') await promise }
  await me.send('Hi')
  await me.until(async () => (await me.turns()).length === 1)
  await me.box.restart(FAST)
  await me.until(async () => (await me.turns()).length === 0)
  resolve()
  await me.until(async () => await me.field() === '' && await me.main() === 'Send')
  assert.doesNotMatch(await me.lines(), /Sending/)
})

test('the same text from another window is not taken for this one, and a discarded message has left the field', async t => {
  const me = await begin(t)
  const other = await me.window()
  const { orca } = me.box
  const { request } = orca
  let reach = false
  const lose = async (name, input, options) => {
    if (name !== 'chat.send' || options.panel !== 'panel') return request.call(orca, name, input, options)
    if (reach) await request.call(orca, name, input, options)
    else await other.send('Hi')
    await other.ended()
    if (reach) await other.discard()
    throw Object.assign(new Error('unavailable'), { code: 'unavailable' })
  }
  orca.request = lose
  await me.send('Hi')
  await me.line(/did not take/)
  assert.equal(await me.field(), 'Hi')
  reach = true
  await me.enter()
  await me.until(async () => await me.field() === '' && (await me.turns()).length === 0)
})

test('the plugin was started again after the reply was lost', async t => {
  const me = await begin(t)
  me.box.orca.request = unheard
  await me.send('Hi')
  await wait(50)
  await me.box.restart(FAST)
  await me.line(/cannot say whether/)
  assert.equal(await me.field(), 'Hi')
  assert.equal(me.asked().length, 0)
})

test('an older choice that Orca kept back does not come after a newer one', async t => {
  // The page's waits for Orca end when the test says so, and not by the clock.
  const me = await begin(t, { script: `{
    const { setTimeout } = window
    window.waits = []
    window.setTimeout = (done, ms, ...rest) => ms === 54321 ? window.waits.push(done) : setTimeout(done, ms, ...rest)
  }` })
  const { orca } = me.box
  const { request } = orca
  const waits = count => me.until(() => me.page.evaluate(count => window.waits.length === count, count), `not ${count} waits`)
  let kept = 0
  orca.request = (name, input, options) => {
    if (input?.model !== 'qwen3:8b' && input?.shown !== true || kept++ > 1) return request.call(orca, name, input, options)
    throw Object.assign(new Error('rate_limited'), { code: 'rate_limited', retryAfterMs: 54321 })
  }
  await me.pick('qwen3:8b')
  await waits(1)
  await me.pick('gemma3:4b')
  await me.click('Back to the lists')
  await me.click('Chat')
  await waits(2)
  await me.click('Back to the lists')
  await me.page.evaluate(() => window.waits.forEach(done => done()))
  await wait(100)
  assert.equal(kept, 2)
  assert.equal((await orca.request('state', { page: 'x', worker: null, since: 0 }, { panel: 'panel' })).chat, false)
  await me.click('Chat')
  await me.until(async () => await me.model() === 'gemma3:4b')
})

test('a choice that is made again counts, whatever the reply to the first one says', async t => {
  const me = await begin(t)
  const { orca } = me.box
  const { request } = orca
  const { promise, resolve } = Promise.withResolvers()
  let asked = 0
  me.box.hold = async (name, input) => { if (name === 'chat.model' && input.model === 'qwen3:8b' && asked === 1) await promise }
  orca.request = (name, input, options) => {
    if (name !== 'chat.model' || input.model !== 'qwen3:8b' || asked++ !== 1) return request.call(orca, name, input, options)
    throw Object.assign(new Error('rate_limited'), { code: 'rate_limited', retryAfterMs: 400 })
  }
  await me.pick('qwen3:8b')
  await me.pick('gemma3:4b')
  await me.until(async () => (await request.call(orca, 'chat.read', { ...local(me), version: null }, { panel: 'window 9' })).model === 'gemma3:4b')
  await me.pick('qwen3:8b')
  resolve()
  await me.until(() => asked === 3)
  await me.until(async () => (await request.call(orca, 'chat.read', { ...local(me), version: null }, { panel: 'window 9' })).model === 'qwen3:8b')
  assert.equal(await me.model(), 'qwen3:8b')
})

test('the reply to a choice does not undo what another window chose since', async t => {
  const me = await begin(t, { timings: { ...FAST.timings, stateMs: 60_000 } }) // no later reading corrects it
  const other = await me.window()
  const { promise, resolve } = Promise.withResolvers()
  me.box.hold = async name => { if (name === 'chat.model') await promise }
  await me.pick('qwen3:8b')
  await other.until(async () => await other.model() === 'qwen3:8b')
  await other.pick('gemma3:4b')
  const { serverId, dest } = local(me)
  const { version } = await me.box.orca.request('chat.read', { serverId, dest, version: null }, { panel: 'window 9' })
  await me.until(() => me.requests.some(({ name, input }) => name === 'chat.read' && input.version >= version))
  resolve()
  await me.until(async () => await me.model() === 'gemma3:4b')
})

// Refusals

test('a server whose list of models was not read is asked, and its reason is shown', async t => {
  const me = await begin(t, { reach: ['showChat'] })
  await me.send('Hi')
  await me.ended()
  await me.click('Back to the lists')
  me.ollama.behavior['/api/tags'] = { status: 500, body: { error: 'the disk is full' } }
  await me.box.restart(FAST)
  await me.box.reload()
  await me.until(() => me.has('#app .server'), 'no lists')
  await me.page.evaluate(() => window.panel.showChat(true))
  await me.until(() => me.has('.chat textarea'))
  const at = local(me)
  const { to } = me.box.worker.servers.get(at.serverId, at.dest)
  await me.box.orca.request('chat.model', { ...at, to, model: 'gemma3:4b' }, { panel: 'panel' })
  await me.until(async () => await me.model() === 'gemma3:4b')
  await me.send('More')
  await me.line(/the disk is full/)
  assert.equal(await me.field(), 'More')
})

test('a message goes to the server that the page names, also when another one is selected by then', async t => {
  const far = await another(t, { models: [model('gemma3:4b', { remote_host: 'https://ollama.com:443', remote_model: 'z' })] })
  const me = await begin(t)
  await me.write('Hi')
  const { promise, resolve } = Promise.withResolvers()
  me.box.hold = async (name, input) => { if (name === 'list' && input.kind === 'servers') await promise }
  const { id, dest } = await me.box.worker.servers.save({ id: null, dest: null, input: { kind: 'address', name: 'Far', address: far.url } })
  await select(me, { serverId: id, dest })
  await me.until(() => me.requests.some(({ name, input }) => name === 'list' && input.kind === 'models' && input.serverId === id))
  await wait(100)
  assert.equal(await me.text('.chat h1'), 'This computer')
  await me.enter()
  await me.until(() => me.asked().length === 1)
  assert.equal(me.asked()[0].messages[0].content, 'Hi')
  await me.until(async () => await me.field() === '')
  await me.last(({ foot }) => /120 tokens/.test(foot)) // it goes on being read
  await me.ended()
  await me.write('more')
  resolve()
  await me.until(async () => await me.text('.chat h1') === 'Far')
  assert.equal(await me.field(), '')
  await select(me, local(me))
  await me.until(async () => await me.text('.chat h1') === 'This computer')
  assert.equal(await me.field(), 'more')
  assert.equal(far.requests.filter(({ path }) => path === '/api/chat').length, 0)
})

test('a Remote model says so also in the view of a server that is not the selected one any more', async t => {
  const far = await another(t, { models: TWO() })
  const me = await begin(t, { models: [...TWO(), model('z:cloud', { remote_host: 'https://ollama.com:443', remote_model: 'z' })] })
  me.box.hold = async (name, input) => { if (name === 'list' && input.kind === 'servers') await never }
  const { id, dest } = await me.box.worker.servers.save({ id: null, dest: null, input: { kind: 'address', name: 'Far', address: far.url } })
  await select(me, { serverId: id, dest })
  await me.until(() => me.requests.some(({ name, input }) => name === 'list' && input.kind === 'models' && input.serverId === id))
  await wait(100)
  await me.pick('z:cloud')
  await me.line(/^Messages to this model leave the server/)
  assert.equal(await me.text('.chat h1'), 'This computer')
})

for (const late of ['reply', 'news']) test(`a message that is refused because the server was changed says so, when the ${late} of it comes last`, async t => {
  const far = await another(t, { ...https(TOKEN), models: TWO() })
  const me = await begin(t, { servers: [{ name: 'Far', address: far.url, token: TOKEN }] })
  const { id, dest } = me.at[0]
  const { to } = me.box.worker.servers.get(id, dest)
  const gates = { reply: Promise.withResolvers(), news: Promise.withResolvers() }
  me.box.hold = async (name, input, value) => {
    if (name === 'chat.send') await gates.reply.promise
    if (name === 'chat.read' && value.to !== to || name === 'list' && input.kind === 'servers') await gates.news.promise
  }
  await me.write('Hi')
  await me.box.worker.servers.save({ id, dest, input: { kind: 'address', name: 'Far', address: far.url }, token: TOKEN, chat: true })
  await me.enter()
  await me.until(() => me.sent('chat.send') === 1)
  gates[late === 'reply' ? 'news' : 'reply'].resolve()
  await me.line(/This server was changed or removed in the meantime/)
  gates[late].resolve()
  await me.until(async () => await me.field() === '')
  await wait(100)
  await me.line(/^This server was changed or removed in the meantime\.$/)
  assert.equal(far.requests.filter(({ path }) => path === '/api/chat').length, 0)
})

test('another model was selected in a second window', async t => {
  const me = await begin(t)
  const other = await me.window()
  await me.send('Hi')
  await me.ended()
  await me.pick('gemma3:4b')
  for (const wish of ['chat.send', 'chat.regenerate']) {
    const before = await me.turns()
    await other.pick('gemma3:4b')
    await me.until(async () => await me.model() === 'gemma3:4b')
    const { reply, give } = holdReading(me)
    await other.pick('qwen3:8b')
    await me.until(async () => (await known(me)).model === 'qwen3:8b')
    assert.equal(await me.model(), 'gemma3:4b')
    if (wish === 'chat.send') await me.send('Next')
    else await me.click('Regenerate')
    assert.equal((await reply(wish)).error.kind, 'model')
    await me.line(/Another model was selected/)
    give()
    await me.until(async () => await me.model() === 'qwen3:8b')
    assert.equal(await me.field(), 'Next')
    assert.deepEqual(await me.turns(), before)
  }
  assert.equal(me.asked().length, 1)
})

test('a model that became Remote is not asked before the page says so', async t => {
  const me = await begin(t)
  await me.send('Hi')
  await me.ended()
  const { promise, resolve } = Promise.withResolvers()
  me.box.hold = async name => { if (name === 'list') await promise }
  Object.assign(me.ollama.models[0], { remote_host: 'https://ollama.com:443', remote_model: 'x' })
  await me.click('Regenerate')
  await me.line(/now passes messages on/)
  resolve()
  await me.line(/leave the server, with the conversation so far/)
  await me.line(/now passes messages on/)
  assert.equal((await me.turns())[0].text, 'Hello there')
  assert.equal(me.asked().length, 1)
  await me.send('Go')
  await me.until(async () => (await me.turns()).length === 2)
  await me.ended()
  assert.equal(me.asked().length, 2)
})

test('a model that can no longer chat, or that is gone, gets nothing', async t => {
  const me = await begin(t)
  me.ollama.models[0].capabilities = ['embedding']
  await me.send('Hi')
  await me.line(/cannot chat/)
  assert.equal(await me.field(), 'Hi')
  await me.box.worker.state.refresh('local')
  await me.line(/gemma3:4b cannot chat/) // also when the page knows it before
  await me.enter()
  await wait(100)
  assert.equal(await me.field(), 'Hi')
  me.ollama.models.shift()
  await me.box.worker.state.refresh('local')
  await me.line(/no longer in the list/)
  await me.enter()
  await wait(100)
  assert.equal(await me.model(), 'gemma3:4b')
  assert.equal(me.asked().length, 0)
  await me.pick('qwen3:8b')
  await me.until(async () => await me.model() === 'qwen3:8b' && !/longer/.test(await me.lines()))
  await me.enter()
  await me.ended()
  assert.equal(me.asked()[0].model, 'qwen3:8b')
  me.ollama.models.length = 0
  await me.box.worker.state.refresh('local')
  await me.line(/no model that can chat/)
  assert.equal((await me.turns()).length, 1)
})

test('the conversation went on or was discarded elsewhere', async t => {
  const me = await begin(t)
  const other = await me.window()
  await me.send('Hi')
  await me.ended()
  await other.last(({ foot }) => /120 tokens/.test(foot)) // the end has reached it, too
  let held = holdReading(me)
  await other.send('More')
  await other.until(async () => (await other.turns()).length === 2)
  await other.ended()
  assert.equal((await me.turns()).length, 1)
  await me.click('Regenerate')
  assert.equal((await held.reply('chat.regenerate')).error.kind, 'went-on')
  await me.line(/went on/)
  held.give()
  await me.until(async () => (await me.turns()).length === 2)
  await me.ended()
  assert.equal(me.asked().length, 2)
  held = holdReading(me)
  await other.discard()
  await other.until(async () => (await other.turns()).length === 0)
  await me.send('Late')
  assert.equal((await held.reply('chat.send')).error.kind, 'went-on')
  await me.line(/went on/)
  held.give()
  await me.until(async () => (await me.turns()).length === 0)
  assert.equal(await me.field(), 'Late')
  assert.equal(me.asked().length, 2)
})

// Failing, answering again

test('a failure stands under the text, and Regenerate asks the selected model for the same message', async t => {
  const me = await begin(t, { answers: [[{ error: 'no memory left' }], [says('Half'), { error: 'broken' }], [says('Whole'), DONE]] })
  await me.send('Hi')
  assert.deepEqual(await me.ended(), { said: 'Hi', model: 'gemma3:4b', text: '', foot: 'no memory left', buttons: ['Regenerate'] })
  await me.click('Regenerate')
  assert.match((await me.last(({ foot }) => /broken/.test(foot))).text, /^Half$/)
  await me.pick('qwen3:8b')
  await me.click('Regenerate')
  const { model: by, text } = await me.last(({ text }) => text === 'Whole')
  assert.equal(by, 'qwen3:8b')
  assert.equal(text, 'Whole')
  assert.equal((await me.turns()).length, 1)
  assert.deepEqual(me.asked().map(({ model, messages }) => [model, messages.length]), [['gemma3:4b', 1], ['gemma3:4b', 1], ['qwen3:8b', 1]])
})

test('each answer names its own model, no line without numbers, and only the last one is asked for again', async t => {
  const me = await begin(t, { answers: [[says('One'), { done: true }], [says('Two'), { done: true }], [says('Three'), { done: true }]] })
  await me.send('a')
  assert.equal((await me.ended()).foot, '')
  await me.pick('qwen3:8b')
  await me.send('b')
  await me.last(({ text }) => text === 'Two')
  await me.ended()
  const look = async () => (await me.turns()).map(({ model, buttons }) => [model, buttons.join()])
  assert.deepEqual(await look(), [['gemma3:4b', 'Copy'], ['qwen3:8b', 'Copy,Regenerate']])
  await me.pick('gemma3:4b')
  await me.click('Regenerate')
  await me.last(({ text }) => text === 'Three')
  await me.ended()
  assert.deepEqual(await look(), [['gemma3:4b', 'Copy'], ['gemma3:4b', 'Copy,Regenerate']])
})

// Stopping

test('Stop and Escape while the message waits leave the text and the conversation', async t => {
  const me = await begin(t)
  for (const stop of [() => me.click('Stop'), () => me.page.keyboard.press('Escape')]) {
    const give = holdList(me)
    await me.fill('Hi')
    await me.enter()
    await me.line(/Sending/)
    await stop()
    await me.until(async () => await me.main() === 'Send')
    give()
    await wait(100)
    assert.equal(await me.field(), 'Hi')
    assert.deepEqual(await me.turns(), [])
    assert.equal(await me.lines(), '')
  }
  assert.equal(me.asked().length, 0)
})

test('Escape ends an answer before its first text, but not with something open over the view', async t => {
  const me = await begin(t, { answers: [[says('Hello'), DONE], [never]] })
  await me.page.keyboard.press('Escape')
  assert.equal(await me.has('.chat'), true)
  await me.send('Hi')
  await me.ended()
  await me.send('More')
  await me.last(({ foot }) => /has not answered yet/.test(foot))
  await me.click('New chat')
  await me.page.keyboard.down('Escape')
  await me.until(async () => !await me.has('dialog'))
  await me.page.keyboard.down('Escape') // it repeats while it is held
  await me.page.keyboard.up('Escape')
  await wait(50)
  assert.equal(await me.main(), 'Stop')
  await me.page.focus('.chat textarea')
  await me.page.keyboard.press('Escape')
  assert.deepEqual(await me.last(({ foot }) => foot === 'Stopped'), { said: 'More', model: 'gemma3:4b', text: '', foot: 'Stopped', buttons: ['Regenerate'] })
})

for (const [how, down, up] of [
  ['the mouse', async page => { await page.hover('.chat-field button'); await page.mouse.down() }, page => page.mouse.up()],
  ['the space bar', async page => { await page.focus('.chat-field button'); await page.keyboard.down('Space'); await page.keyboard.down('Space') }, page => page.keyboard.up('Space')]
]) test(`a press on Stop with ${how} sends nothing when the answer ends meanwhile`, async t => {
  const answer = byHand()
  const me = await begin(t, { answers: [answer, [says('Other'), DONE]] })
  await me.send('Hi')
  answer.give('Some')
  await me.last(({ text }) => text === 'Some')
  await me.write('More')
  await down(me.page)
  answer.give(DONE, 'end')
  await me.ended()
  if (how === 'the space bar') {
    await me.page.keyboard.down('Space') // it repeats while it is held
    await me.page.keyboard.press('Shift')
  }
  await up(me.page)
  await wait(100)
  assert.deepEqual([me.sent('chat.send'), await me.field()], [1, 'More'])
  await down(me.page)
  await up(me.page)
  await me.last(({ text }) => text === 'Other')
  assert.equal(await me.field(), '')
})

test('Return that is held on Stop does not go on to Send', async t => {
  const me = await begin(t, { answers: [[says('Some'), never]] })
  await me.send('Hi')
  await me.last(({ text }) => text === 'Some')
  await me.write('More')
  await me.page.focus('.chat-field button')
  await me.page.keyboard.down('Enter')
  await me.ended()
  await me.page.keyboard.down('Enter')
  await me.page.keyboard.up('Enter')
  await wait(100)
  assert.deepEqual([me.sent('chat.stop'), me.sent('chat.send'), await me.field()], [1, 1, 'More'])
  assert.equal(await me.page.$eval('.chat-field button', node => node.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', repeat: true, bubbles: true, cancelable: true }))), true)
})

test('a press on Send that began with another model sends nothing', async t => {
  const me = await begin(t)
  const other = await me.window()
  await me.write('Hi')
  await me.page.focus('.chat-field button')
  await me.page.keyboard.down('Space')
  await other.pick('qwen3:8b')
  await me.until(async () => await me.model() === 'qwen3:8b')
  await me.page.keyboard.up('Space')
  await wait(100)
  assert.deepEqual([me.sent('chat.send'), await me.field()], [0, 'Hi'])
  assert.equal(await me.page.evaluate(() => document.activeElement.innerText), 'Send')
})

test('a press on Regenerate that began with another model sends nothing', async t => {
  const me = await begin(t)
  const other = await me.window()
  await me.send('Hi')
  await me.last(({ foot }) => /120 tokens/.test(foot))
  await me.ended()
  await me.page.focus('[data-key^="again"]')
  await me.page.keyboard.down('Space')
  await other.pick('qwen3:8b')
  await me.until(async () => await me.model() === 'qwen3:8b')
  await me.page.keyboard.up('Space')
  await wait(100)
  assert.equal(me.sent('chat.regenerate'), 0)
  assert.equal(await me.page.evaluate(() => document.activeElement.name), 'message')
})

test('a message that is stopped after its reply was lost says nothing', async t => {
  const me = await begin(t)
  const give = holdList(me)
  await me.send('Hi')
  await wait(1500) // the request ended, and the worker still has the message
  await me.line(/Sending/)
  await me.click('Stop')
  await me.until(async () => await me.main() === 'Send')
  await wait(100)
  assert.deepEqual([await me.field(), await me.lines()], ['Hi', ''])
  give()
})

test('a link that has the focus never becomes a link to another address', async t => {
  const answer = byHand()
  const me = await begin(t, { answers: [answer] })
  await me.send('Hi')
  answer.give('Start `[Docs](https://a.example/)')
  await me.until(() => me.has('.text a'))
  await me.page.focus('.text a')
  answer.give('` [Docs](https://b.example/)')
  await me.until(() => me.page.$eval('.text a', node => node.href === 'https://b.example/'))
  assert.equal(await me.page.evaluate(() => document.activeElement.localName), 'textarea')
})

test('a message that is not taken because the page did not answer in time says so', async t => {
  const me = await begin(t, { timings: { ...FAST.timings, hereMs: 300 } }) // less than the time for the request
  const give = holdList(me)
  await me.send('Hi')
  await me.line(/Sending/)
  const orca = refuse(me, 'present')
  await wait(100)
  give()
  await me.line(/did not take this message/)
  orca.end()
  assert.deepEqual([await me.field(), me.asked().length], ['Hi', 0])
})

test('a press on Stop that began with another answer does not end the next one', async t => {
  const me = await begin(t, { answers: [[says('One'), never], [says('Two'), never]] })
  const other = await me.window()
  await me.send('a')
  for (const one of [me, other]) await one.last(({ text }) => text === 'One')
  await me.page.focus('.chat-field button')
  await me.page.keyboard.down('Space')
  me.box.hold = async (name, input, value) => { if (name === 'chat.read' && value.turns.length === 1 && value.turns[0].answer.state !== 'writing') return 'lost' }
  await other.click('Stop')
  await other.ended()
  await other.send('b')
  await me.last(({ text }) => text === 'Two')
  await me.page.keyboard.up('Space')
  await wait(100)
  assert.deepEqual([await me.main(), (await me.turns()).at(-1).foot], ['Stop', ''])
})

test('Return that is held in the field sends nothing when the answer ends', async t => {
  const answer = byHand()
  const me = await begin(t, { answers: [answer] })
  await me.send('Hi')
  answer.give('Some')
  await me.last(({ text }) => text === 'Some')
  await me.write('More')
  await me.page.keyboard.down('Enter')
  answer.give(DONE, 'end')
  await me.ended()
  await me.page.keyboard.down('Enter')
  await me.page.keyboard.up('Enter')
  await wait(100)
  assert.deepEqual([me.sent('chat.send'), await me.field()], [1, 'More'])
})

test('Send works without a press, as a screen reader uses it, also after a press that did something else', async t => {
  const me = await begin(t, { answers: [[says('Some'), never], [says('Other'), DONE]] })
  await me.send('Hi')
  await me.last(({ text }) => text === 'Some')
  await me.write('More')
  await me.page.focus('.chat-field button')
  await me.page.keyboard.press('Escape')
  await me.ended()
  await me.page.$eval('.chat-field button', node => node.click())
  await me.last(({ text }) => text === 'Other')
})

test('Stop is said at once and passed on when Orca takes messages again', async t => {
  const me = await begin(t, { answers: [[says('Some'), never]] })
  await me.send('Hi')
  await me.last(({ text }) => text === 'Some')
  const orca = refuse(me, 'chat.stop')
  await me.click('Stop')
  assert.equal(await me.main(), 'Stopping…')
  await me.until(() => orca.refused.length > 2)
  assert.equal((await me.turns())[0].foot, '')
  orca.end()
  await me.last(({ foot }) => foot === 'Stopped')
  assert.equal((await me.turns())[0].text, 'Some')
})

test('Stop in a window that shows an older answer does not end the newer one', async t => {
  const me = await begin(t, { answers: [[says('One'), never], [says('Two'), never]] })
  const other = await me.window()
  await me.send('a')
  await me.last(({ text }) => text === 'One')
  await other.last(({ text }) => text === 'One')
  const { reply, give } = holdReading(me)
  await other.click('Stop')
  await other.last(({ foot }) => foot === 'Stopped')
  await other.send('b')
  await other.last(({ text }) => text === 'Two')
  await me.click('Stop')
  await reply('chat.stop')
  assert.equal((await known(me)).turns.at(-1).answer.state, 'writing')
  give()
  await me.last(({ text }) => text === 'Two')
})

// New chat

test('New chat asks first, and empties the conversation in both windows', async t => {
  const me = await begin(t, { answers: [[says('Some'), never]] })
  const other = await me.window()
  assert.equal(await me.page.$eval('[data-key="new"]', node => node.getAttribute('aria-disabled')), 'true')
  await me.click('New chat')
  assert.equal(await me.has('dialog'), false)
  await me.pick('qwen3:8b')
  await me.send('Hi')
  await me.last(({ text }) => text === 'Some')
  await me.click('New chat')
  await me.click('Cancel', 'dialog')
  assert.equal((await me.turns()).length, 1)
  assert.equal(await me.main(), 'Stop')
  await me.discard()
  for (const one of [me, other]) await one.until(async () => (await one.turns()).length === 0 && await one.model() === 'qwen3:8b')
  await me.until(async () => await me.main() === 'Send')
  assert.equal(await me.page.evaluate(() => document.activeElement.name), 'message')
})

test('New chat that comes after the one of another window says nothing', async t => {
  const me = await begin(t)
  const other = await me.window()
  await me.send('Hi')
  for (const one of [me, other]) await one.last(({ foot }) => /120 tokens/.test(foot))
  const { orca } = me.box
  const { request } = orca
  let free = false
  orca.request = (name, input, options) => {
    if (free || name !== 'chat.new' || options.panel !== 'panel') return request.call(orca, name, input, options)
    throw Object.assign(new Error('rate_limited'), { code: 'rate_limited', retryAfterMs: 30 })
  }
  await me.discard()
  await me.line(/being discarded/)
  await other.discard()
  await me.until(async () => (await me.turns()).length === 0)
  free = true
  await wait(400)
  assert.equal(await me.lines(), '')
})

test('New chat does not end what another window sent since', async t => {
  const me = await begin(t, { ...PATIENT, answers: [[says('One'), DONE], [says('Two'), DONE]] })
  const other = await me.window()
  await me.send('a')
  await me.ended()
  await other.last(({ text }) => text === 'One')
  await other.ended()
  const held = holdReading(me)
  const give = holdList(me)
  await other.send('b')
  await me.until(async () => (await known(me)).waiting)
  await me.discard()
  assert.equal((await held.reply('chat.new')).error.kind, 'went-on')
  await me.line(/went on/)
  held.give()
  give()
  await me.last(({ text }) => text === 'Two')
  assert.equal((await me.turns()).length, 2)
})

test('New chat does not end what another window sent since and this one has read in part', async t => {
  const me = await begin(t, { answers: [[says('One'), DONE], [says('\u0001'.repeat(100_000)), DONE], [says('Three'), DONE]] })
  const other = await me.window()
  await me.send('a')
  for (const one of [me, other]) await one.last(({ foot }) => /120 tokens/.test(foot))
  let deaf = true
  me.box.hold = async (name, input, value) => { if (name === 'chat.read' && (deaf || !value.more)) return 'lost' }
  for (const text of ['b', 'c']) {
    await other.send(text)
    await other.until(async () => (await other.turns()).at(-1)?.said === text)
    await other.ended()
  }
  const give = holdList(me)
  await other.send('d')
  await other.line(/Sending/)
  deaf = false
  await me.until(async () => (await me.turns()).length === 2)
  await me.discard()
  await me.line(/went on/)
  assert.equal((await other.turns()).length, 3)
  give()
})

test('New chat ends the message of another window that waits, also while the answer before it is still read in parts', async t => {
  const me = await begin(t, { answers: [[says('\u0001'.repeat(100_000)), DONE], [says('Two'), DONE]] })
  await me.send('a')
  await me.ended()
  const give = holdList(me)
  await me.send('b')
  await me.line(/Sending/)
  let held = true
  const other = await me.window({ hold: async (name, input, value) => { if (held && name === 'chat.read' && input.length) return 'lost' } })
  await other.line(/Sending/)
  await other.discard()
  await me.until(async () => (await me.turns()).length === 0)
  held = false
  await other.until(async () => (await other.turns()).length === 0)
  give()
  await wait(100)
  assert.deepEqual([me.asked().length, await other.lines()], [1, ''])
})

for (const parts of [2, 3]) test(`the answer to a message of another window that was shown as waiting is said, also while the one before it is read in ${parts} parts`, async t => {
  const me = await begin(t, { answers: [[...Array(parts - 1).fill(says('\u0001'.repeat(100_000))), DONE], [says('Two'), DONE]] })
  await me.send('a')
  await me.ended()
  const give = holdList(me)
  await me.send('b')
  await me.line(/Sending/)
  let held = true
  const other = await me.window({ hold: async (name, input) => { if (held && name === 'chat.read' && input.length) return 'lost' } })
  await other.line(/Sending/)
  await listen(other)
  give()
  await me.last(({ text, foot }) => text === 'Two' && /120 tokens/.test(foot))
  held = false
  await other.last(({ text }) => text === 'Two')
  await wait(100)
  assert.equal((await heardBy(other)).filter(text => /answers/.test(text)).join(), 'gemma3:4b answers. The answer is complete.')
})

test('after the plugin was started again the model is chosen anew, however often it was changed before', async t => {
  const me = await begin(t)
  for (const model of ['qwen3:8b', 'gemma3:4b', 'qwen3:8b', 'gemma3:4b', 'qwen3:8b']) {
    await me.pick(model)
    await wait(50)
  }
  await me.box.restart(FAST)
  await me.until(async () => await me.model() === 'gemma3:4b')
  await me.until(() => me.box.worker.state.about('local').state === 'running') // the plugin has to find the server first
  await me.until(async () => /Nothing was written yet/.test(await me.text('.talk'))) // and the page to read the conversation
  await me.send('Hi')
  await me.ended()
  assert.equal(me.asked()[0].model, 'gemma3:4b')
})

for (const when of ['after the plugin was started again', 'after it was started again twice', 'after a restart that came before the first reading']) test(`the reply to a choice that comes ${when} changes nothing`, async t => {
  const me = await begin(t)
  for (const model of ['qwen3:8b', 'gemma3:4b']) {
    await me.pick(model)
    await wait(50)
  }
  const first = when.endsWith('first reading')
  if (first) {
    await me.click('Back to the lists')
    await me.box.reload()
    await me.until(() => me.has('[aria-label="Actions for qwen3:8b"]'))
  }
  const { promise, resolve } = Promise.withResolvers()
  let asked
  let unread = first
  let deaf = false
  const { requests } = me
  me.box.hold = async name => {
    if (unread && name === 'chat.read') return 'lost'
    if (deaf && name === 'chat.read') await never // the next reading would put it right
    if (name !== 'chat.model' || asked) return
    asked = true
    await promise
  }
  if (first) {
    await me.click('Actions for qwen3:8b')
    await me.click('Chat', '.menu')
  } else await me.pick('qwen3:8b')
  await me.until(() => asked)
  for (let left = when.endsWith('twice') ? 2 : 1; left > 0; left--) {
    await me.box.restart(FAST)
    unread = false
    const { worker } = me.box.worker.state
    await me.until(() => requests.some(({ name, input }) => name === 'chat.read' && input.worker === worker)) // the page knows of the restart
  }
  await me.until(() => me.box.worker.state.about('local').state === 'running')
  if (first) { // the page selects none itself while its own choice is on its way
    const { to } = me.box.worker.servers.get('local', local(me).dest)
    await me.box.orca.request('chat.model', { ...local(me), to, model: 'gemma3:4b' }, { panel: 'panel' })
    await wait(400)
  }
  deaf = true
  await wait(400) // the reading that was on its way has ended
  resolve()
  await me.until(async () => await me.model() === 'gemma3:4b')
  await wait(100)
  assert.equal(await me.model(), 'gemma3:4b')
  deaf = false
  await me.send('Hi')
  await me.until(() => me.asked().length)
  assert.equal(me.asked()[0].model, 'gemma3:4b')
})

test('a choice that the plugin took after it was started again stays, also when an older reading of that plugin comes after it', async t => {
  const me = await begin(t, { reach: ['talks'] })
  const { promise, resolve } = Promise.withResolvers()
  let late
  const { worker: before } = me.box.worker.state
  const other = await me.window({ hold: async (name, input, value) => {
    if (name !== 'chat.read' || late === undefined) return
    if (late) await never
    if (!value?.model || value.worker === before) return 'lost' // the one that is held back is of the new start and names the first model
    late = value
    await promise
  } })
  await other.until(async () => await other.model() === 'gemma3:4b')
  late = false
  await me.box.restart(FAST)
  await me.until(async () => await me.model() === 'gemma3:4b' && me.box.worker.state.about('local').state === 'running')
  await other.until(() => late)
  await other.pick('qwen3:8b')
  await other.until(() => other.page.evaluate(() => { // the page has the reply
    const { picked, model } = window.panel.talks.get('local')
    return !picked && model === 'qwen3:8b'
  }))
  assert.equal(await other.model(), 'qwen3:8b')
  resolve()
  await wait(100)
  assert.equal(await other.model(), 'qwen3:8b')
  await other.send('Hi')
  await me.until(() => me.asked().length)
  assert.equal(me.asked()[0].model, 'qwen3:8b')
})

for (const next of ['is sent to', 'is chosen again after', 'is chosen before the first reading after']) test(`the first model ${next} a restart that came between a choice and the first reading`, async t => {
  const me = await begin(t, { reach: ['talks'] })
  for (const model of ['qwen3:8b', 'gemma3:4b', 'qwen3:8b', 'gemma3:4b']) {
    await me.pick(model)
    await wait(50)
  }
  await me.click('Back to the lists')
  await me.box.reload()
  let held = true
  me.box.hold = async name => { if (held && name === 'chat.read') return 'lost' }
  await me.until(() => me.has('[aria-label="Actions for qwen3:8b"]'))
  await me.click('Actions for qwen3:8b')
  await me.click('Chat', '.menu')
  await me.until(async () => await me.has('.chat') && await me.model() === 'qwen3:8b')
  const { worker: before } = me.box.worker.state
  await me.until(() => me.page.evaluate(before => { // the page has the reply of the plugin that ends now
    const { picked, modelBy, modelAt } = window.panel.talks.get('local')
    return !picked && modelBy === before && modelAt > 2
  }, before))
  await me.box.restart(FAST)
  if (next === 'is chosen before the first reading after') {
    await me.pick('gemma3:4b')
    await me.until(() => me.page.evaluate(() => !window.panel.talks.get('local').picked)) // the page has the reply
    assert.equal(await me.model(), 'gemma3:4b')
  }
  held = false
  await me.until(async () => await me.model() === 'gemma3:4b')
  if (next === 'is chosen again after') for (const model of ['qwen3:8b', 'gemma3:4b']) {
    await me.pick(model)
    await wait(50)
    assert.equal(await me.model(), model)
  }
  await me.until(() => me.box.worker.state.about('local').state === 'running') // the plugin has to find the server first
  await me.until(async () => /Nothing was written yet/.test(await me.text('.talk'))) // and the page to read the conversation
  await me.send('Hi')
  await me.ended()
  assert.equal(me.asked()[0].model, 'gemma3:4b')
})

test('Stop of one answer does not say so of the next one of another window', async t => {
  const me = await begin(t, { answers: [[says('One'), never], [says('Two'), never]] })
  const other = await me.window()
  me.box.hold = async (name, input) => { if (name === 'chat.send' && input.text === 'a') await never }
  await me.send('a')
  await me.last(({ text }) => text === 'One')
  await me.click('Stop')
  await other.last(({ foot }) => foot === 'Stopped')
  await other.send('b')
  await me.last(({ text }) => text === 'Two')
  await wait(100)
  assert.equal(await me.main(), 'Stop')
})

test('what another window chooses is taken from a reading that was asked before the own choice', async t => {
  const me = await begin(t, { reach: ['talks'], speed: 1, timings: { ...FAST.timings, stateMs: 40_000 } }) // a reading waits longer than the test takes
  const talk = () => me.page.evaluate(() => { const { picked, model, modelTurn, worker, version } = window.panel.talks.get('local'); return { picked, model, modelTurn, worker, version } })
  const other = await me.window()
  await me.until(async () => { // the reading of this window waits for news
    const { model, worker, version } = await talk()
    const { input } = me.box.requests.findLast(({ name }) => name === 'chat.read')
    return model === 'gemma3:4b' && worker && input.worker === worker && input.version === version
  })
  await me.pick('gemma3:4b') // the one that is selected already, which is no news
  await me.until(async () => !(await talk()).picked)
  const { modelTurn: own } = await talk()
  await other.pick('qwen3:8b')
  const { modelTurn } = await me.until(async () => { const now = await talk(); return now.model === 'qwen3:8b' && now })
  assert.ok(modelTurn < own, 'a later reading brought it')
})

test('a reading that comes after a choice and is older does not undo it', async t => {
  const me = await begin(t, { reach: ['talks'] })
  const { promise, resolve } = Promise.withResolvers()
  let late
  const other = await me.window({ hold: async (name, input, value) => {
    if (name !== 'chat.read' || !late && !JSON.stringify(value).includes('"Hi"')) return
    if (late) await never
    late = value.model
    await promise
  } })
  await other.until(async () => await other.model() === 'gemma3:4b')
  await me.send('Hi') // a reading with the first model
  await other.until(() => late)
  await other.pick('qwen3:8b')
  await other.until(() => other.page.evaluate(() => !window.panel.talks.get('local').picked)) // the page has the reply
  resolve()
  await other.until(async () => (await other.turns()).length)
  assert.deepEqual([late, await other.model()], ['gemma3:4b', 'qwen3:8b'])
})

test('Stop that Orca has not taken yet is shown until it is, also when an older reading arrives meanwhile', async t => {
  const me = await begin(t, PATIENT)
  const { promise, resolve } = Promise.withResolvers()
  let late
  const other = await me.window({ hold: async name => {
    if (name !== 'chat.read' || late === undefined) return
    if (late) await never
    late = true
    await promise
  } })
  await other.until(async () => await other.model() === 'gemma3:4b')
  late = false
  for (const model of ['qwen3:8b', 'gemma3:4b']) {
    await me.pick(model)
    await wait(50)
  }
  await other.until(() => late)
  const give = holdList(me)
  await other.send('Hi')
  await me.line(/Sending/)
  const orca = refuse(me, 'chat.stop')
  await other.click('Stop')
  assert.equal(await other.main(), 'Stopping…')
  const readings = () => other.requests.filter(({ name }) => name === 'chat.read').length
  const before = readings()
  resolve() // it knows of no message
  await other.until(() => readings() > before) // the page has taken it
  assert.equal(await other.main(), 'Stopping…')
  orca.end()
  await other.until(async () => await other.main() === 'Send')
  give()
  await wait(50)
  assert.equal(me.asked().length, 0)
})

test('New chat ends the message of this window that waits, also while the conversation is read in parts', async t => {
  const me = await begin(t, { answers: [['\u0001'.repeat(100_000), DONE].map((part, i) => i ? part : says(part))] })
  await me.send('a')
  await me.ended()
  let deaf = true
  const other = await me.window({ hold: async (name, input, value) => { if (deaf && name === 'chat.read' && !value.more) return 'lost' } })
  await other.until(async () => (await other.turns()).length === 1)
  const give = holdList(me)
  await other.send('b')
  await other.line(/Sending/)
  await other.discard()
  await me.until(async () => (await me.turns()).length === 0)
  deaf = false
  give()
  await other.until(async () => (await other.turns()).length === 0)
  assert.deepEqual([me.asked().length, await other.field(), await other.lines()], [1, 'b', ''])
})

test('New chat ends the message of another window that waits, also while the reply to an earlier one is missing', async t => {
  const me = await begin(t)
  const other = await me.window()
  me.box.hold = async name => { if (name === 'chat.send') await never }
  await me.send('a')
  await me.last(({ foot }) => /120 tokens/.test(foot))
  await other.last(({ foot }) => /120 tokens/.test(foot))
  const give = holdList(me)
  await other.send('b')
  await other.line(/Sending/)
  await wait(100)
  await me.discard()
  for (const one of [me, other]) await one.until(async () => (await one.turns()).length === 0)
  give()
  await wait(100)
  assert.equal(me.asked().length, 1)
})

for (const how of ['Stop', 'New chat']) test(`${how} ends the message of this window also when it hears late of one that another window had stopped`, async t => {
  const me = await begin(t)
  await me.send('One')
  await me.ended()
  const { promise, resolve } = Promise.withResolvers()
  let late
  const other = await me.window({ hold: async (name, input, value) => {
    if (name !== 'chat.read') return
    if (late) await never
    if (!value.waiting) return
    late = true
    await promise
  } })
  await other.until(async () => (await other.turns()).length === 1)
  const give = holdList(me)
  await me.send('b')
  await me.until(() => late)
  await me.click('Stop')
  await me.until(async () => await me.main() === 'Send')
  await other.send('a')
  await me.line(/Sending/) // the worker has it
  resolve()
  await wait(100)
  if (how === 'Stop') await other.click('Stop')
  else await other.discard()
  await wait(300) // well before the request for the list ends by itself
  assert.doesNotMatch(await me.lines(), /Sending/)
  give()
  await wait(100)
  assert.equal(me.asked().length, 1)
  assert.equal((await me.turns()).length, how === 'Stop' ? 1 : 0)
})

test('the answer to a message is said also when the conversation before it is still read in parts', async t => {
  const me = await begin(t, { answers: [[says('\u0001'.repeat(100_000)), DONE], [says('Two'), DONE]] })
  await me.send('a')
  await me.ended()
  let held = true
  const other = await me.window({ hold: async (name, input, value) => { if (held && name === 'chat.read' && input.length) return 'lost' } })
  await other.until(async () => (await other.turns()).length === 1)
  await listen(other)
  await other.send('b')
  await me.last(({ text, foot }) => text === 'Two' && /120 tokens/.test(foot))
  held = false
  await other.last(({ text }) => text === 'Two')
  await wait(100)
  assert.equal((await heardBy(other)).filter(text => /answers/.test(text)).join(), 'gemma3:4b answers. The answer is complete.')
})

test('Undo in the field of one server brings back nothing that was typed for another one', async t => {
  const far = await another(t, { models: TWO() })
  const me = await begin(t, { servers: [{ name: 'Far', address: far.url }] })
  await me.page.focus('.chat textarea')
  await me.page.keyboard.type('for Far only')
  await me.page.$eval('.chat textarea', node => node.select())
  await me.page.keyboard.press('Backspace')
  assert.equal(await me.field(), '')
  await select(me, local(me))
  await me.until(async () => await me.text('.chat h1') === 'This computer')
  assert.equal(await me.page.evaluate(() => document.activeElement.name), 'message')
  await me.page.evaluate(() => document.execCommand('undo'))
  assert.equal(await me.field(), '')
})

test('a message whose reply was lost counts as being sent until its turn has arrived', async t => {
  const me = await begin(t, { answers: [[says('\u0001'.repeat(100_000)), says('\u0001'.repeat(100_000)), DONE], [says('Two'), never]] })
  await me.send('a')
  await me.ended()
  const parts = []
  let held = true
  const other = await me.window({ hold: async (name, input, value) => {
    if (name === 'chat.send') return 'lost'
    if (name !== 'chat.read') return
    if (value.taken) parts.push(value.more)
    if (held && !value.more) return 'lost'
    if (held && !value.taken && input.length) return 'lost'
  } })
  await other.until(async () => (await other.turns()).length === 1)
  await other.send('b')
  await other.until(() => parts.includes(true))
  await wait(100)
  assert.deepEqual([await other.main(), /Sending/.test(await other.lines())], ['Stop', true])
  held = false
  await other.last(({ text }) => text === 'Two')
  assert.deepEqual([await other.main(), await other.lines()], ['Stop', ''])
})

test('New chat while a message or Regenerate waits keeps the text and sends nothing', async t => {
  const me = await begin(t)
  for (const wish of ['send', 'again']) {
    await me.fill('first')
    await me.enter()
    await me.until(async () => (await me.turns()).length === 1)
    await me.ended()
    const count = me.asked().length
    const give = holdList(me)
    if (wish === 'send') await me.send('second')
    else await me.click('Regenerate')
    await me.line(/Sending/)
    await me.discard()
    await me.until(async () => (await me.turns()).length === 0)
    give()
    await wait(100)
    assert.deepEqual([await me.field(), await me.lines()], [wish === 'send' ? 'second' : '', ''])
    assert.equal(me.asked().length, count)
  }
})

test('New chat is said at once, sent again only when Orca refused it, and not when its reply was lost', async t => {
  const me = await begin(t)
  await me.send('Hi')
  await me.ended()
  const orca = refuse(me, 'chat.new')
  await me.discard()
  await me.line(/being discarded/)
  await me.until(() => orca.refused.length > 2)
  orca.end()
  await me.until(async () => (await me.turns()).length === 0 && await me.lines() === '')
  await me.send('Hi')
  await me.until(async () => (await me.turns()).length === 1)
  await me.ended()
  const before = me.sent('chat.new')
  me.box.hold = name => name === 'chat.new' ? 'lost' : undefined
  await me.discard()
  await me.until(async () => (await me.turns()).length === 0 && await me.lines() === '')
  await wait(100)
  assert.equal(me.sent('chat.new'), before + 1)
})

// How an answer arrives

const parts = (count, ms, at) => function * () {
  for (let i = 1; i <= count; i++) {
    yield ms
    at.push(Date.now())
    yield says(` ${i}`)
  }
  yield DONE
}
// When the page first showed each number of the answer.
const watch = page => page.evaluate(() => {
  window.seen = []
  const look = () => {
    const count = document.querySelector('.turn:last-child .text')?.textContent.trim().split(' ').length ?? 0
    while (window.seen.length < count) window.seen.push(Date.now())
  }
  new MutationObserver(look).observe(document.querySelector('#app'), { childList: true, characterData: true, subtree: true })
})
const numbers = count => Array.from({ length: count }, (_, i) => i + 1).join(' ')

test('the text is at most a second behind, whole and there once, also when Orca refused the page for a while', async t => {
  const at = []
  const me = await begin(t, { timings: undefined, speed: 1, answers: [{ script: parts(30, 100, at) }, { script: parts(30, 100, []) }] })
  await watch(me.page)
  await me.send('count')
  assert.equal((await me.ended()).text, numbers(30))
  const seen = await me.page.evaluate(() => window.seen)
  const late = at.map((time, i) => seen[i] - time)
  assert.equal(late.length, 30)
  assert.ok(Math.max(...late) <= 1000, `${late}`)
  await me.send('again')
  await me.until(async () => (await me.turns()).length === 2)
  await wait(700)
  const orca = refuse(me, 'chat.read')
  await wait(1000)
  orca.end()
  await me.until(async () => (await me.turns())[1].text === numbers(30))
  assert.ok(orca.refused.length > 2)
})

test('an answer whose first text comes after many requests without news is shown', async t => {
  const answer = byHand()
  const me = await begin(t, { answers: [answer] })
  await me.send('Hi')
  await me.last(({ foot }) => foot === 'The model has not answered yet. One that is not in memory is loaded first.')
  const before = me.sent('chat.read')
  await me.until(() => me.sent('chat.read') > before + 3)
  answer.give({ message: { thinking: 'secret' }, done: false })
  await me.last(({ foot }) => foot === 'Thinking…')
  answer.give({ message: { content: '' }, done: true }, 'end')
  assert.deepEqual(await me.ended(), { said: 'Hi', model: 'gemma3:4b', text: '', foot: 'The model gave no answer.', buttons: ['Regenerate'] })
  assert.doesNotMatch(await me.page.content(), /secret/)
})

test('two pages follow an answer beside a pull for a minute, and Orca refuses nothing', async t => {
  const at = []
  const pull = function * () { for (let i = 1; i < 700; i++) { yield { status: 'pulling', digest: 'sha256:a', total: 700, completed: i }; yield 100 } }
  const me = await begin(t, { timings: undefined, speed: 1, orca: fakeOrca({ limit: 120 }), answers: [{ script: parts(1200, 50, at) }], behavior: { pull } })
  const other = await me.window()
  const { orca } = me.box
  const opened = Date.now()
  assert.ok((await orca.request('model.pull', { ...local(me), server: 'This computer', model: 'three' })).ok)
  let most = 0
  for (const view of [me.box, other.view]) {
    const mine = { open: 0 }
    const { request } = orca
    orca.request = (name, input, options) => {
      if (name !== 'chat.read' || options.panel !== (view === me.box ? 'panel' : 'window 2')) return request.call(orca, name, input, options)
      most = Math.max(most, ++mine.open)
      return request.call(orca, name, input, options).finally(() => { mine.open-- })
    }
  }
  for (const { page } of [me, other]) await watch(page)
  await me.send('count')
  await wait(Math.max(0, opened + 10_000 - Date.now()))
  const early = orca.refused.length
  await me.until(() => at.length > 0)
  while (at.length < 1200) await wait(500)
  await me.last(({ foot }) => /tokens/.test(foot))
  await other.last(({ foot }) => /tokens/.test(foot))
  assert.equal(orca.refused.length, early, orca.refused.slice(early).join())
  assert.equal(most, 1)
  for (const { page } of [me, other]) {
    const seen = await page.evaluate(() => window.seen)
    const late = Math.max(...at.map((time, i) => seen[i] - time))
    assert.ok(late <= 2000, `${late} ms`)
  }
  t.diagnostic(`${orca.most()} messages in 10 s`)
})

test('the place that is read stays while text arrives, and at the end the view follows', async t => {
  const answer = byHand()
  const long = `${Array.from({ length: 60 }, (_, i) => `line ${i}`).join('\n\n')}`
  const me = await begin(t, { answers: [answer], height: 400 })
  await me.send('Hi')
  answer.give(long)
  await me.last(({ text }) => /line 59/.test(text))
  const place = () => me.page.$eval('.talk', view => ({ top: view.scrollTop, left: Math.round(view.scrollHeight - view.scrollTop - view.clientHeight) }))
  assert.ok((await place()).left < 2)
  answer.give(`\n\n${long}\n\nsecond`)
  await me.last(({ text }) => /second/.test(text))
  assert.ok((await place()).left < 2)
  await me.page.$eval('.talk', view => { view.scrollTop = 300 })
  await wait(50)
  answer.give(`\n\n${long}\n\nthird`)
  await me.last(({ text }) => /third/.test(text))
  assert.equal((await place()).top, 300)
  answer.give(DONE, 'end')
  await me.ended()
  assert.equal((await place()).top, 300)
})

test('the end of the conversation stays in view when the field grows and when the panel gets narrower', async t => {
  const answer = byHand()
  const me = await begin(t, { answers: [answer], height: 400, width: 400 })
  await me.send('Hi')
  answer.give(Array.from({ length: 40 }, (_, i) => `line ${i} ${'word '.repeat(40)}`).join('\n\n'))
  await me.last(({ text }) => /line 39/.test(text))
  const left = () => me.page.$eval('.talk', view => Math.round(view.scrollHeight - view.scrollTop - view.clientHeight))
  const settled = () => me.page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  await me.fill('one\ntwo\nthree\nfour')
  await settled()
  assert.ok(await left() < 2, 'with a longer field')
  const { scrollHeight: wide } = await me.page.$eval('.talk', ({ scrollHeight }) => ({ scrollHeight }))
  await me.page.setViewport({ width: 280, height: 400 })
  await settled()
  assert.ok(await me.page.$eval('.talk', view => view.scrollHeight) > wide + 24, 'the text needs more lines')
  assert.ok(await left() < 2, 'at 280')
  answer.give('\n\nthe last line')
  await me.last(({ text }) => /the last line/.test(text))
  assert.ok(await left() < 2, 'with more text')
  await me.page.$eval('.talk', view => { view.scrollTop = 100 })
  await settled()
  await me.fill('one')
  await me.page.setViewport({ width: 300, height: 400 })
  await settled()
  assert.ok(await left() > 100, 'what is read further up stays')
})

// The browser tells of a scroll at the next frame only. By then the end can be somewhere else, and the page can have been drawn.
const TURNS = {
  'the field grows': () => {
    const field = document.querySelector('.chat textarea')
    field.value = 'one\ntwo\nthree\nfour'
    field.dispatchEvent(new Event('input', { bubbles: true }))
  },
  'the panel gets narrower': () => { document.body.style.width = '280px' }
}
const HEARS = { 'hears of a scroll': () => document.querySelector('.talk').dispatchEvent(new Event('scroll')), 'is drawn': () => window.panel.render() }
const PLACES = {
  'who is at the end': [undefined, view => view.scrollTop, true],
  'who has just come back to the end': [view => { view.scrollTop = 0 }, view => { view.scrollTop = view.scrollHeight }, true],
  'who has just left the end': [undefined, view => { view.scrollTop -= 200 }, false],
  'who reads further up': [view => { view.scrollTop -= 200 }, view => view.scrollTop, false]
}
for (const [who, [before, now, stays]] of Object.entries(PLACES)) for (const [what, turn] of Object.entries(TURNS)) for (const [how, hear] of Object.entries(HEARS)) {
  if (what === 'the panel gets narrower' && /just/.test(who)) continue // both within one frame cannot be told apart
  test(`${who} ${stays ? 'stays there' : 'is not taken there'} when ${what} and the page ${how} before the next frame`, async t => {
    const answer = byHand()
    const me = await begin(t, { answers: [answer], height: 400, width: 400, reach: ['render'] })
    const inView = (run, turn, hear) => me.page.$eval('.talk', async (view, ...steps) => {
      const [run, turn, hear] = steps.map(step => step && new Function('view', `return (${step})(view)`))
      const end = () => view.scrollHeight - view.clientHeight
      run(view)
      const before = end()
      turn?.(view)
      if (turn && end() < before + 24) return NaN // the end did not move
      hear?.(view)
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
      return Math.round(view.scrollHeight - view.scrollTop - view.clientHeight)
    }, ...[run, turn, hear].map(step => step && String(step)))
    await me.send('Hi')
    answer.give(Array.from({ length: 40 }, (_, i) => `line ${i} ${'word '.repeat(40)}`).join('\n\n'))
    await me.last(({ text }) => /line 39/.test(text))
    if (before) await inView(before)
    const left = await inView(now, turn, hear)
    assert.ok(stays ? left < 2 : left > 100, `${left} are out of view`)
    answer.give('\n\nthe last line')
    await me.last(({ text }) => /the last line/.test(text))
    const then = await inView(view => view.scrollTop)
    assert.ok(stays ? then < 2 : then > 100, `${then} are out of view after more text`)
  })
}

// `step` does something to the view and waits until the page has heard of it.
async function long(t, words) {
  const answer = byHand()
  const me = await begin(t, { answers: [answer], height: 400, width: 400, reach: ['render'] })
  const settled = () => me.page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  await me.send('Hi')
  answer.give(Array.from({ length: 40 }, (_, i) => `line ${i} ${'word '.repeat(words)}`).join('\n\n'))
  await me.last(({ text }) => /line 39/.test(text))
  await settled()
  const left = () => me.page.$eval('.talk', view => Math.round(view.scrollHeight - view.scrollTop - view.clientHeight))
  return { ...me, settled, left, step: async (does, ...more) => {
    const value = await me.page.$eval('.talk', does, ...more)
    await settled()
    return value
  }, more: async () => {
    answer.give('\n\nthe last line')
    await me.last(({ text }) => /the last line/.test(text))
    return left()
  } }
}

test('who scrolls up as far as the end reaches is not taken back by the next drawing', async t => {
  const { step, left, more } = await long(t, 0)
  await step(view => { view.scrollTop -= 24 })
  await step(() => window.panel.render())
  assert.equal(await left(), 24)
  assert.ok(await more() > 24)
})

test('who scrolls down past the earlier end after the field has grown, and not to the end, is not taken there', async t => {
  const { step, left } = await long(t, 0)
  await step(view => { view.scrollTop -= 200 })
  await step(view => {
    const field = document.querySelector('.chat textarea')
    field.value = 'one\ntwo\nthree\nfour'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    view.scrollTop = view.scrollHeight - view.clientHeight - 26
    view.dispatchEvent(new Event('scroll'))
  })
  assert.equal(await left(), 26)
})

test('who sees the end because the panel gets higher stays there when it gets lower again', async t => {
  const { box, step, left, more } = await long(t, 0)
  await step(view => { view.scrollTop = 0 })
  const over = await left()
  assert.ok(over > 24)
  const { promise, resolve } = Promise.withResolvers()
  box.hold = () => promise // no news, so no drawing comes in between
  await wait(100)
  await step(async (view, over) => {
    const { style } = document.body
    for (const height of [`${400 + over}px`, '']) {
      style.height = height
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
    }
  }, over)
  assert.ok(await left() < 2)
  resolve()
  assert.ok(await more() < 2)
})

test('who reads further up is not taken to the end when a narrower panel moves the lines to where the end was', async t => {
  const { step, left } = await long(t, 40)
  await step(view => { view.scrollTop -= 200 })
  await step(view => {
    const end = view.scrollHeight - view.clientHeight
    document.body.style.width = '280px'
    if (view.scrollHeight - view.clientHeight < end + 100) throw new Error('the text needs no more lines')
    view.scrollTop = end // where the browser moves the view to depends on the fonts
    view.dispatchEvent(new Event('scroll'))
  })
  assert.ok(await left() > 24)
})

const listen = ({ page }) => page.evaluate(() => {
  window.heard = []
  new MutationObserver(() => window.heard.push(document.querySelector('#said').textContent)).observe(document.querySelector('#said'), { childList: true, characterData: true, subtree: true })
})
const heardBy = ({ page }) => page.evaluate(() => window.heard)

test('an answer that begins and ends between two readings is said, and one that is discarded, too', async t => {
  const me = await begin(t, { answers: [[says('Hello'), DONE], [{ error: 'broken' }], [says('Some'), never]] })
  await listen(me)
  let wanted = 0
  me.box.hold = async (name, input, value) => {
    if (name === 'chat.read' && value.turns.at(-1)?.answer.state === 'writing' && wanted < 2) return 'lost' // so that only the end arrives
  }
  await me.send('One')
  await me.ended()
  await me.until(async () => (await heardBy(me)).includes('gemma3:4b answers. The answer is complete.'))
  wanted = 1
  await me.click('Regenerate')
  await me.until(async () => (await heardBy(me)).includes('gemma3:4b answers. The answer failed.'))
  wanted = 2
  await me.click('Regenerate')
  await me.last(({ text }) => text === 'Some')
  await me.discard()
  await me.until(async () => (await heardBy(me)).at(-1) === 'The chat was discarded.')
  // What was there before the page is not said.
  me.ollama.behavior.chat = [says('Hello'), DONE]
  await me.send('Two')
  await me.ended()
  await me.box.reload()
  await me.last(({ text }) => text === 'Hello')
  assert.doesNotMatch(await me.page.$eval('#said', node => node.textContent), /answer/)
})

for (const long of [false, true]) test(`each answer that came between two readings is said${long ? ', also when they come in parts' : ''}`, async t => {
  const me = await begin(t, { answers: [[says(long ? '\u0001'.repeat(100_000) : 'Some'), DONE], [says('Other'), DONE]] })
  const other = await me.window()
  await listen(me)
  let deaf = true
  me.box.hold = async (name, input) => { if (deaf && name === 'chat.read' && input.version !== null && !input.turns) return 'lost' }
  for (const text of ['One', 'Two']) {
    await other.send(text)
    await other.until(async () => (await other.turns()).at(-1)?.said === text)
    await other.ended()
  }
  deaf = false
  await me.until(async () => (await me.turns()).length === 2)
  const each = 'gemma3:4b answers. The answer is complete.'
  assert.ok((await heardBy(me)).join(' ').replaceAll('\u00a0', '').trim().endsWith(`${each} ${each}`), JSON.stringify(await heardBy(me)))
  if (!long) return
  // A window that opens later says nothing of them.
  const late = await me.window({ script: `new MutationObserver(() => (window.heard ??= []).push(document.querySelector('#said')?.textContent)).observe(document, { childList: true, characterData: true, subtree: true })` })
  await late.until(async () => (await late.turns()).length === 2)
  assert.ok(!(await heardBy(late)).some(text => /answers/.test(text)))
})

test('answers of a changed server that ended before its chat was opened again are not said', async t => {
  const far = await another(t, { ...https(TOKEN), models: TWO() })
  const me = await begin(t, { servers: [{ name: 'Far', address: far.url, token: TOKEN }] })
  const { id, dest } = me.at[0]
  await me.send('Hi')
  await me.ended()
  await me.click('Back to the lists')
  const other = await me.window()
  const input = { kind: 'address', name: 'Far', address: far.url }
  await me.box.worker.servers.save({ id, dest, input, token: null, chat: true })
  await me.box.worker.servers.save({ id, dest, input, token: TOKEN, chat: true })
  await other.until(async () => (await other.turns()).length === 0 && await other.has('.chat textarea') && /gemma/.test(await other.model()))
  await other.send('One')
  await other.until(async () => (await other.turns()).length === 1)
  await other.ended()
  await listen(me)
  await me.click('Chat')
  await me.until(async () => (await me.turns()).at(-1)?.said === 'One')
  await wait(100)
  assert.ok(!(await heardBy(me)).some(text => /answers/.test(text)), JSON.stringify(await heardBy(me)))
})

test('an answer that ended while another window began the next one is said to have ended', async t => {
  const answer = byHand()
  const answers = [answer, [says('Other'), never]]
  const me = await begin(t, { answers })
  const other = await me.window()
  await listen(me)
  await me.send('One')
  answer.give('Some')
  for (const one of [me, other]) await one.last(({ text }) => text === 'Some')
  let deaf = true
  me.box.hold = async (name, input, value) => {
    if (deaf && name === 'chat.read' && value.turns.at(-1)?.id === input.answer && value.turns.at(-1).answer.state !== 'writing') return 'lost'
  }
  answer.give(DONE, 'end')
  await other.ended()
  await other.send('Two')
  await other.last(({ text }) => text === 'Other')
  deaf = false
  await me.last(({ text }) => text === 'Other')
  assert.equal((await heardBy(me)).at(-1).trim(), 'The answer is complete. gemma3:4b answers.')
  // The same with one that was asked for again, whose end nobody kept.
  await other.click('Stop')
  await other.ended()
  await me.ended()
  answers.push([says('Again'), never], [says('Once more'), never])
  await me.click('Regenerate')
  for (const one of [me, other]) await one.last(({ text }) => text === 'Again')
  me.box.hold = async (name, input, value) => { if (name === 'chat.read' && value.turns.at(-1)?.answer.id === input.answer) return 'lost' }
  await other.click('Stop')
  await other.ended()
  await other.click('Regenerate')
  await me.last(({ text }) => text === 'Once more')
  assert.equal((await heardBy(me)).at(-1).trim(), 'The answer ended. gemma3:4b answers.')
  // The same with a chat that was discarded for another one.
  me.box.hold = async (name, input, value) => { if (name === 'chat.read' && !value.turns.length && value.chat !== input.chat && input.answer) return 'lost' }
  answers.push([says('Third'), never])
  await other.discard()
  await other.until(async () => !(await other.turns()).length)
  await other.send('Three')
  await me.last(({ text }) => text === 'Third')
  assert.equal((await heardBy(me)).at(-1).trim(), 'The chat was discarded. gemma3:4b answers.')
})

test('a screen reader hears the beginning and the end of an answer, once each, and none of its text', async t => {
  const answer = byHand()
  const me = await begin(t, { answers: [answer] })
  await listen(me)
  await me.send('Hi')
  for (const text of ['alpha ', 'beta ', 'gamma']) {
    answer.give(text)
    await me.last(({ text: shown }) => shown.includes(text.trim()))
  }
  answer.give(DONE, 'end')
  await me.ended()
  const heard = await heardBy(me)
  assert.equal(heard.filter(text => /gemma3:4b answers/.test(text)).length, 1)
  assert.equal(heard.filter(text => /answer is complete/.test(text)).length, 1)
  assert.doesNotMatch(heard.join(), /alpha|beta|gamma\b/)
  assert.equal(await me.page.evaluate(() => document.querySelector('.talk').closest('[aria-live], [role="status"], [role="log"]')), null)
})

test('what the person wrote is shown as typed, and Copy takes the Markdown of the answer', async t => {
  const me = await begin(t, { answers: [[{ message: { thinking: 'hidden' }, done: false }, says('# Head\n\n- **one**'), DONE]] })
  await me.send('**bold** <b>x</b>')
  assert.equal((await me.ended()).said, '**bold** <b>x</b>')
  assert.equal(await me.page.$('.said :is(b, strong)'), null)
  await me.page.evaluate(() => {
    const { execCommand } = document
    document.execCommand = name => { window.copiedText = document.activeElement.value; return execCommand.call(document, name) }
  })
  await me.click('Copy')
  assert.equal(await me.page.evaluate(() => window.copiedText), '# Head\n\n- **one**')
  assert.equal(await me.page.evaluate(() => document.activeElement.innerText), 'Copied')
  assert.equal(await me.page.$$eval('textarea', nodes => nodes.length), 1)
  await me.until(async () => (await me.turns())[0].buttons[0] === 'Copy')
  await me.page.evaluate(() => { document.execCommand = () => false })
  await me.click('Copy')
  await me.waitFor('#toasts', /could not be copied/)
  assert.equal((await me.turns())[0].buttons[0], 'Copy')
})

test('a long conversation is shown whole after the page was made anew', async t => {
  const wide = '\u0001'.repeat(256 * 1024)
  const me = await begin(t, { answers: [[...Array.from({ length: 16 }, () => says(wide.slice(0, 16 * 1024))), DONE]], width: 700 })
  await me.send('control')
  await me.ended()
  me.ollama.behavior.chat = [says('x'.repeat(250_000)), DONE]
  for (let i = 0; i < 6; i++) {
    await me.fill(`message ${i} ${'y'.repeat(20_000)}`)
    await me.enter()
    await me.until(async () => await me.page.$$eval('.turn', nodes => nodes.length) === i + 2)
    await me.until(async () => await me.main() === 'Send')
  }
  const { promise, resolve } = Promise.withResolvers()
  me.box.hold = async (name, input) => { if (name === 'chat.read' && input.length) await promise }
  await me.box.reload()
  // An answer that is there in part only is not offered as the whole one.
  await me.until(async () => { const [first] = await me.turns(); return first?.text && !first.buttons.includes('Copy') })
  resolve()
  await me.until(() => me.page.$$eval('.turn .text', nodes => nodes.length === 7 && nodes.slice(1).every(node => node.textContent.length === 250_000)))
  assert.equal(await me.page.$eval('.turn .text', node => node.textContent.length), 256 * 1024)
  assert.ok((await me.turns()).every(({ buttons }) => buttons.includes('Copy')))
})

test('5,000 messages and answers are shown whole', { timeout: 60_000 }, async t => {
  const me = await begin(t)
  const { orca } = me.box
  const { request } = orca
  const turns = Array.from({ length: 5000 }, (_, i) => ({ id: `t${i}`, text: 'b', answer: { id: `a${i}`, model: 'gemma3:4b', state: 'complete', offset: 0, text: 'a', thinking: false, reason: null, stats: null } }))
  // In the parts that the worker gives, see tests/chat.test.mjs.
  orca.request = async (name, input, options) => {
    if (name !== 'chat.read') return request.call(orca, name, input, options)
    if (input.version !== null) return unheard(name, input, options)
    const from = Math.max(0, input.turns - 1)
    const news = await request.call(orca, name, input, options)
    return { ...news, from, turns: turns.slice(from, from + 1990), more: from + 1990 < 5000 }
  }
  await me.box.reload()
  await me.until(() => me.page.$$eval('.turn', nodes => nodes.length === 5000 && nodes.every(node => node.querySelector('.said p').textContent === 'b' && node.querySelector('.text').textContent === 'a')))
})

// Closed and opened again

// The panel is closed in this window, which its worker notices, and opened again.
const shut = async me => {
  await me.page.goto('about:blank')
  await me.until(() => me.box.worker.state.pages() === 0)
}
const reopen = me => me.page.goto('http://panel.test/')

test('an answer goes on while the panel is closed, and is there whole when it is opened again', async t => {
  const answer = byHand()
  const me = await begin(t, { answers: [answer] })
  await me.send('Hi')
  answer.give('Some')
  await me.last(({ text }) => text === 'Some')
  await shut(me)
  answer.give(' more', DONE, 'end')
  await me.until(() => me.box.worker.state.about('local').state && me.ollama.stats.active === 0)
  await reopen(me)
  assert.deepEqual(await me.last(({ buttons }) => buttons.length === 2), { said: 'Hi', model: 'gemma3:4b', text: 'Some more', foot: '120 tokens 30.0 tokens/s 6.2 s', buttons: ['Copy', 'Regenerate'] })
  assert.equal(me.asked().length, 1)
})

test('a Stop that Orca had not taken goes with the page, and the answer can be stopped when it is opened again', async t => {
  const me = await begin(t, { answers: [[says('Some'), never]] })
  await me.send('Hi')
  await me.last(({ text }) => text === 'Some')
  const orca = refuse(me, 'chat.stop')
  await me.click('Stop')
  await me.until(() => orca.refused.length > 1)
  await shut(me)
  orca.end()
  await wait(100)
  assert.equal(me.box.orca.statusBar.at(-1).text, '1')
  await reopen(me)
  await me.last(({ text, foot }) => text === 'Some' && foot === '')
  assert.equal(await me.main(), 'Stop')
  await me.click('Stop')
  await me.last(({ foot }) => foot === 'Stopped')
})

test('a message whose list cannot be read is not sent, says why and stays in the field', async t => {
  const me = await begin(t)
  me.ollama.behavior['/api/tags'] = { status: 500, body: { error: 'the disk is full' } }
  await me.send('Hi')
  await me.line(/the disk is full/)
  assert.equal(await me.field(), 'Hi')
  assert.deepEqual(await me.turns(), [])
  delete me.ollama.behavior['/api/tags']
  await me.box.worker.state.refresh('local')
  await me.until(async () => await me.main() === 'Send')
  await me.enter()
  await me.ended()
  assert.equal(me.asked().length, 1)
})

test('a stopped answer is asked for again, with and without text', async t => {
  const me = await begin(t, { answers: [[never], [says('Some'), never], [says('Whole'), DONE]] })
  await me.send('Hi')
  await me.last(({ foot }) => /has not answered yet/.test(foot))
  await me.click('Stop')
  assert.equal((await me.last(({ foot }) => foot === 'Stopped')).text, '')
  await me.click('Regenerate')
  await me.last(({ text }) => text === 'Some')
  await me.click('Stop')
  await me.last(({ foot }) => foot === 'Stopped')
  await me.click('Regenerate')
  await me.last(({ text }) => text === 'Whole')
  assert.equal((await me.turns()).length, 1)
  assert.deepEqual(me.asked().map(({ messages }) => messages), Array(3).fill([{ role: 'user', content: 'Hi' }]))
})

// The right server and view

test('another server that is selected elsewhere brings its own conversation and field, and the first text comes back', async t => {
  const far = await another(t, { models: [model('far:1b')], behavior: { chat: [says('from far'), DONE] } })
  const me = await begin(t, { servers: [{ name: 'Far', address: far.url }] })
  const { id, dest } = me.at[0]
  await select(me, local(me))
  await me.until(async () => await me.model() === 'gemma3:4b')
  await me.send('Hi')
  await me.ended()
  await me.write('kept')
  await select(me, { serverId: id, dest })
  await me.until(async () => await me.text('.chat h1') === 'Far' && await me.model() === 'far:1b')
  assert.equal(await me.field(), '')
  assert.deepEqual(await me.turns(), [])
  assert.equal(await me.page.evaluate(() => document.activeElement.name), 'message')
  await me.page.keyboard.type('to far')
  await me.enter()
  await me.last(({ text }) => text === 'from far')
  assert.equal(far.requests.filter(({ path }) => path === '/api/chat').at(-1).body.messages[0].content, 'to far')
  await select(me, local(me))
  await me.until(async () => await me.text('.chat h1') === 'This computer')
  assert.equal(await me.field(), 'kept')
  assert.equal((await me.turns())[0].said, 'Hi')
})

test('a changed token or address takes the text and the conversation from every window, also after a lost reply', async t => {
  const far = await another(t, { ...https(TOKEN), models: TWO() })
  const me = await begin(t, { servers: [{ name: 'Far', address: far.url, token: TOKEN }] })
  const { serverId, dest } = { serverId: me.at[0].id, dest: me.at[0].dest }
  const other = await me.window()
  await me.send('Hi')
  await me.ended()
  await me.write('mine')
  await other.write('theirs')
  me.box.orca.request = (request => (name, ...rest) => name === 'chat.send' ? Promise.reject(Object.assign(new Error('unavailable'), { code: 'unavailable' })) : request.call(me.box.orca, name, ...rest))(me.box.orca.request)
  await me.enter()
  await me.box.worker.servers.save({ id: serverId, dest, input: { kind: 'address', name: 'Far', address: far.url }, token: 'Another-Token-456', chat: true })
  for (const one of [me, other]) await one.until(async () => await one.field() === '' && (await one.turns()).length === 0)
  assert.equal(far.requests.filter(({ path }) => path === '/api/chat').length, 1)
})

test('Chat with a model of a server that was changed since the page knew its chat', async t => {
  const far = await another(t, { ...https(TOKEN), models: TWO() })
  const me = await begin(t, { servers: [{ name: 'Far', address: far.url, token: TOKEN }], reach: ['openChat', 'selectedServer'] })
  const { id, dest } = me.at[0]
  await me.send('Hi')
  await me.ended()
  await me.write('left')
  await me.click('Back to the lists')
  await me.box.worker.servers.save({ id, dest, input: { kind: 'address', name: 'Far', address: far.url }, token: 'Another-Token-456', chat: true })
  const { to } = me.box.worker.servers.get(id, dest)
  const { promise, resolve } = Promise.withResolvers()
  me.box.hold = async name => { if (name === 'chat.read') await promise }
  await me.until(() => me.page.evaluate(to => window.panel.selectedServer()?.to === to, to))
  await me.page.evaluate(() => window.panel.openChat('qwen3:8b'))
  await me.until(() => me.has('.chat textarea'))
  assert.deepEqual([await me.field(), await me.turns()], ['', []])
  await me.write('new')
  resolve()
  await me.until(async () => await me.model() === 'qwen3:8b')
  await wait(100)
  assert.deepEqual([await me.model(), await me.field(), await me.lines()], ['qwen3:8b', 'new', ''])
})

test('a text whose fate is unknown goes with a new token also when the plugin was started again', async t => {
  const far = await another(t, { ...https(TOKEN), models: TWO() })
  const me = await begin(t, { servers: [{ name: 'Far', address: far.url, token: TOKEN }] })
  const { id, dest } = me.at[0]
  const { orca } = me.box
  const { request } = orca
  orca.request = unheard
  await me.send('Hi')
  await wait(50)
  await me.box.worker.servers.save({ id, dest, input: { kind: 'address', name: 'Far', address: far.url }, token: 'Another-Token-456' })
  orca.request = request
  await me.box.restart(FAST)
  await me.until(async () => await me.field() === '')
  assert.equal(far.requests.filter(({ path }) => path === '/api/chat').length, 0)
})

test('a new name leaves the chat, the text and the conversation', async t => {
  const far = await another(t, { models: TWO() })
  const me = await begin(t, { servers: [{ name: 'Far', address: far.url }] })
  const { id, dest } = me.at[0]
  await me.send('Hi')
  await me.ended()
  await me.write('kept')
  await me.box.worker.servers.save({ id, dest, input: { kind: 'address', name: 'Near', address: far.url } })
  await me.until(async () => await me.text('.chat h1') === 'Near')
  assert.deepEqual([await me.field(), (await me.turns()).length], ['kept', 1])
  await me.enter()
  await me.until(async () => (await me.turns()).length === 2)
})

test('what is typed before the conversation is there stays', async t => {
  const me = await begin(t, { into: false })
  const { promise, resolve } = Promise.withResolvers()
  me.box.hold = async name => { if (name === 'chat.read') await promise }
  await me.until(() => me.has('#app [data-key="chat"]'))
  await me.click('Chat')
  await me.until(() => me.has('.chat textarea'))
  await me.write('early')
  await me.enter() // nobody knows yet what it would be sent to
  await me.line(/still being read/)
  me.box.hold = undefined
  resolve()
  await me.until(async () => await me.model() === 'gemma3:4b')
  assert.deepEqual([await me.field(), me.asked().length], ['early', 0])
  assert.equal(await me.lines(), '')
  await me.enter()
  await me.ended()
  assert.deepEqual([me.asked()[0].messages[0].content, await me.lines()], ['early', ''])
})

for (const skipped of [false, true]) test(`a list of servers that is behind the conversation does not take what was typed since${skipped ? ', also when it is about a change that the page never heard of' : ''}`, async t => {
  const far = await another(t, { ...https(TOKEN), models: TWO() })
  const me = await begin(t, { servers: [{ name: 'Far', address: far.url, token: TOKEN }], reach: ['talks', 'selectedServer'] })
  const { id, dest } = me.at[0]
  const change = token => me.box.worker.servers.save({ id, dest, input: { kind: 'address', name: 'Far', address: far.url }, token, chat: true })
  const { to } = me.box.worker.servers.get(id, dest)
  const { promise, resolve } = Promise.withResolvers()
  const behind = []
  let deaf = skipped
  me.box.hold = async (name, input, value) => {
    if (deaf && name === 'chat.read' && value.to !== to) return 'lost'
    if (name !== 'list' || input.kind !== 'servers') return
    const its = value.items.find(one => one.id === id).to
    if (its === to) return // from before the first change
    behind.push(its)
    await promise
  }
  await me.write('old')
  await change('Another-Token-456')
  const second = me.box.worker.servers.get(id, dest).to
  await me.until(() => behind.at(-1) === second) // on its way to the page
  if (!skipped) await me.until(async () => await me.field() === '')
  await change(TOKEN)
  deaf = false
  const third = me.box.worker.servers.get(id, dest).to
  assert.equal(new Set([to, second, third]).size, 3)
  await me.until(() => me.page.evaluate((id, third) => { // the page has read the third one
    const { to, chat } = window.panel.talks.get(id)
    return to === third && chat !== null
  }, id, third))
  assert.equal(await me.field(), '')
  await me.write('new')
  resolve()
  await me.until(() => me.page.evaluate(third => { // the page has the newest list
    const { to, state } = window.panel.selectedServer()
    return to === third && state === 'running'
  }, third))
  assert.equal(await me.field(), 'new')
  await me.until(async () => await me.model() === 'gemma3:4b')
  await me.enter()
  await me.ended()
  assert.equal(me.sent('chat.send'), 1)
  assert.equal(far.requests.filter(({ path }) => path === '/api/chat').at(-1).body.messages[0].content, 'new')
})

test('the way back into a chat over an older list of servers does not take what was typed since', async t => {
  const far = await another(t, { ...https(TOKEN), models: TWO() })
  const me = await begin(t, { servers: [{ name: 'Far', address: far.url, token: TOKEN }], reach: ['selectedServer'] })
  const { id, dest } = me.at[0]
  const { get, save } = me.box.worker.servers
  const change = () => save({ id, dest, input: { kind: 'address', name: 'Far', address: far.url }, token: TOKEN, chat: true })
  const shown = () => me.page.evaluate(() => window.panel.selectedServer())
  let held
  let heard // the destination that the last reading told of
  await me.write('old')
  const { to } = get(id, dest)
  me.box.hold = async (name, input, value) => {
    if (name === 'chat.read' && value.to !== to && value.to === get(id, dest).to && !held) return 'lost'
    if (name === 'chat.read') heard = value.to
    if (held && name === 'list' && input.kind === 'servers' && value.items.find(one => one.id === id).to !== held) await never
  }
  await change()
  const second = get(id, dest).to
  await me.until(async () => { const server = await shown(); return server.to === second && server.state === 'running' })
  held = second
  await change()
  await me.until(() => heard === get(id, dest).to)
  await wait(100)
  await me.write('new')
  assert.equal((await shown()).to, second)
  await me.click('Back to the lists')
  await me.click('Chat')
  await wait(300)
  assert.equal(await me.field(), 'new')
})

test('a late reading of the conversation with an earlier token is not shown', async t => {
  const far = await another(t, { ...https(TOKEN), models: TWO() })
  const me = await begin(t, { servers: [{ name: 'Far', address: far.url, token: TOKEN }], reach: ['selectedServer'] })
  const other = await me.window()
  const { id, dest } = me.at[0]
  const { get, save } = me.box.worker.servers
  const { promise, resolve } = Promise.withResolvers()
  let late
  me.box.hold = async (name, input, value) => {
    if (name !== 'chat.read') return
    if (late !== undefined && value.to !== late) await never
    if (!value.turns.length) return
    late = value.to
    await promise
  }
  await other.until(async () => await other.model() === 'gemma3:4b') // it has read the conversation, so it can send
  await other.send('earlier')
  await me.until(() => late !== undefined)
  await other.ended() // the token cannot be changed while the server answers
  await save({ id, dest, input: { kind: 'address', name: 'Far', address: far.url }, token: TOKEN, chat: true })
  await me.until(async () => (await me.page.evaluate(() => window.panel.selectedServer())).to === get(id, dest).to)
  const reads = () => me.box.requests.filter(({ name }) => name === 'chat.read').length
  const before = reads()
  resolve()
  await me.until(() => reads() > before) // the page asks again when it has taken the late one
  assert.deepEqual([await me.turns(), await me.lines()], [[], '']) // this window had no message on its way
})

test('the lines about encryption and Remote are there where they belong', async t => {
  const models = [...TWO(), model('z:cloud', { remote_host: 'https://ollama.com:443', remote_model: 'z' })]
  const me = await begin(t, { models })
  assert.equal(await me.lines(), '')
  await me.pick('z:cloud')
  await me.line(/^Messages to this model leave the server, with the conversation so far\.$/)
  await me.pick('gemma3:4b')
  await me.until(async () => await me.lines() === '')
  assert.equal(me.asked().length, 0)
})

for (const [address, warns] of [['http://127.example.com:11434', true], ['http://192.0.2.7:11434', true], ['http://localhost:1', false], ['http://127.9.9.9:1', false], ['http://[::1]:1', false], ['https://192.0.2.7', false]]) {
  test(`${address} ${warns ? 'is' : 'is not'} called unencrypted`, async t => {
    const me = await begin(t, { into: false, reach: ['unencrypted'] })
    assert.equal(await me.page.evaluate(address => window.panel.unencrypted({ kind: 'address', address }), address), warns)
    assert.equal(await me.page.evaluate(address => window.panel.unencrypted({ kind: 'ssh', address }), address), false)
  })
}

test('a server that is away keeps its conversation readable, says so and gets nothing', async t => {
  const far = await another(t, { models: TWO() })
  const me = await begin(t, { servers: [{ name: 'Far', address: far.url }] })
  await me.send('Hi')
  await me.ended()
  await far.close()
  await me.until(async () => /Far: Not answering/.test(await me.text('.talk')))
  assert.equal((await me.turns())[0].text, 'Hello there')
  await me.send('More')
  await me.line(/Far is not running, so nothing was sent/)
  assert.equal(await me.field(), 'More')
  assert.equal((await me.turns()).length, 1)
})

test('a window shows again what it showed, and the end of the plugin is said only to a page that saw the chat', async t => {
  const me = await begin(t, { answers: [[says('Some'), never]] })
  await me.send('Hi')
  await me.last(({ text }) => text === 'Some')
  await me.box.reload()
  await me.last(({ text }) => text === 'Some')
  await me.box.restart(FAST)
  await me.line(/chat ended, because the plugin was started again/)
  assert.deepEqual(await me.turns(), [])
  await me.box.reload()
  await me.until(() => me.has('#app [data-key="chat"]'), 'no lists')
  assert.equal(await me.has('.chat'), false)
  await me.click('Chat')
  await wait(100)
  assert.equal(await me.lines(), '')
})

test('the chat view asks for no progress of operations, and the lists do again', async t => {
  const me = await begin(t, { behavior: { pull: [{ status: 'pulling', digest: 'sha256:a', total: 9, completed: 1 }, ...Array.from({ length: 200 }, (_, i) => [{ status: 'pulling', digest: 'sha256:a', total: 900, completed: i }, 20]).flat(), never] } })
  const running = () => me.requests.filter(({ name, input }) => name === 'list' && input.kind === 'running').length
  const before = running()
  assert.ok((await me.box.orca.request('model.pull', { ...local(me), server: 'This computer', model: 'three' })).ok)
  await wait(300)
  assert.equal(running(), before)
  await me.click('Back to the lists')
  await me.until(() => running() > before)
})

// Look

test('everything that is needed is in view at 280 by 400, and only the conversation scrolls', async t => {
  const me = await begin(t, { width: 280, height: 400, answers: [[says(Array.from({ length: 80 }, (_, i) => `line ${i}`).join('\n\n')), DONE]] })
  await me.send('Hi')
  await me.ended()
  const inView = () => me.page.evaluate(() => ['.chat-head', '.chat textarea', '.chat-field button'].filter(one => {
    const { top, bottom, left, right } = document.querySelector(one).getBoundingClientRect()
    return !(top >= 0 && left >= 0 && bottom <= innerHeight && right <= innerWidth)
  }))
  assert.deepEqual(await inView(), [])
  assert.ok(await me.page.$eval('.talk', node => node.clientHeight > 80 && node.scrollHeight > node.clientHeight))
  assert.deepEqual(await wide(me.page), [])
  const low = await me.page.$eval('.chat textarea', node => node.offsetHeight)
  await me.fill(Array.from({ length: 30 }, (_, i) => `${i}`).join('\n'))
  const high = await me.page.$eval('.chat textarea', node => [node.offsetHeight, node.scrollHeight > node.clientHeight])
  assert.ok(high[0] > low && high[0] <= 400 / 3 && high[1], `${low} ${high}`)
  assert.deepEqual(await inView(), [])
})

test('a long reason leaves the field in view, and the button keeps the focus while a message goes out', async t => {
  const me = await begin(t, { width: 280, height: 400, answers: [[says('Some'), never]] })
  me.ollama.behavior['/api/tags'] = { status: 500, body: { error: 'x'.repeat(2000) } }
  await me.fill(Array.from({ length: 30 }, (_, i) => `${i}`).join('\n'))
  await me.enter()
  await me.line(/xxx/)
  assert.deepEqual(await me.page.evaluate(() => ['.chat-head', '.talk', '.chat textarea', '.chat-field button'].filter(one => {
    const { top, bottom, height } = document.querySelector(one).getBoundingClientRect()
    return !(top >= 0 && bottom <= innerHeight && height > 20)
  })), [])
  assert.deepEqual(await wide(me.page), [])
  const give = holdList(me)
  await me.page.focus('.chat-field button')
  await me.page.keyboard.press('Enter')
  await me.line(/Sending/)
  await me.page.evaluate(() => { window.pressed = document.activeElement })
  give()
  await me.last(({ text }) => text === 'Some')
  assert.equal(await me.page.evaluate(() => document.activeElement === window.pressed && window.pressed.innerText), 'Stop')
})

test('the chat view can be read and used in both themes, at three widths, with the keyboard', async t => {
  const text = '# Sorting\n\nUse **quicksort**, or *not*, `both`:\n\n1. Pick\n   - the middle\n2. Split\n\n```js\nconst a = 1\n```\n\n> It is not stable.\n\nSee [this](https://example.com/sort).'
  const me = await begin(t, { answers: [[says(text), DONE], [says('Half'), { error: 'the runner ran out of memory' }], [says('Some'), never]] })
  for (const one of ['a', 'b']) {
    await me.send(one)
    await me.until(async () => (await me.turns()).at(-1)?.said === one)
    await me.ended()
  }
  await me.send('c')
  await me.last(({ text }) => text === 'Some')
  await readable(me.page, 'while an answer is written')
  await me.page.keyboard.press('Escape')
  await me.last(({ foot }) => foot === 'Stopped')
  await named(me.page, 'the chat view')
  for (const width of [280, 400, 700]) {
    await me.page.setViewport({ width, height: 640 })
    assert.deepEqual(await wide(me.page), [], `${width}`)
    await readable(me.page, `at ${width}`)
    await picture(me.page, `chat-${width}`)
  }
  const stops = await tabThrough(me.page)
  assert.deepEqual(stops.filter(({ ring }) => !ring), [])
  assert.deepEqual(stops.map(({ name }) => name).filter(name => ['Back to the lists', 'Model', 'New chat', 'Conversation', 'this', 'Regenerate', 'Message', 'Send'].includes(name)),
    ['Back to the lists', 'Model', 'New chat', 'Conversation', 'this', 'Regenerate', 'Message', 'Send'])
})

// Ways in, and what the lists say

test('the whole way by keyboard, and back to where it began', async t => {
  const me = await begin(t, { into: false, answers: [[says('Some'), never], [says('Other'), DONE]] })
  const focused = () => me.page.evaluate(() => {
    const { activeElement: node } = document
    return node === document.body ? 'nothing' : node.getAttribute('aria-label') ?? node.closest('label')?.getAttribute('aria-label') ?? node.innerText
  })
  const press = key => me.page.keyboard.press(key)
  const back = async name => {
    for (let i = 0; await focused() !== name; i++) {
      assert.ok(i < 20, `${name} is never reached`)
      await me.page.keyboard.down('Shift')
      await press('Tab')
      await me.page.keyboard.up('Shift')
    }
  }
  await me.page.focus('#app [data-key="chat"]')
  await press('Enter')
  await me.until(async () => await me.has('.chat') && await me.model() === 'gemma3:4b')
  assert.equal(await focused(), 'Message')
  await back('Model')
  await me.page.keyboard.type('qwen')
  await me.until(async () => await me.model() === 'qwen3:8b')
  assert.equal(await focused(), 'Model')
  while (await focused() !== 'Message') await press('Tab')
  await me.page.keyboard.type('Hi')
  await press('Tab')
  assert.equal(await focused(), 'Send')
  await press('Enter')
  await me.last(({ text }) => text === 'Some')
  assert.equal(await focused(), 'Stop')
  await press('Enter')
  await me.last(({ foot }) => foot === 'Stopped')
  assert.equal(await focused(), 'Send')
  await back('Copy')
  await press('Enter')
  await me.until(async () => await focused() === 'Copied')
  while (await focused() !== 'Regenerate') await press('Tab')
  await press('Enter')
  await me.last(({ text, foot }) => text === 'Other' && /120 tokens/.test(foot))
  assert.equal(await focused(), 'Message') // the button is gone while the answer is written
  assert.deepEqual(me.asked().map(({ model }) => model), ['qwen3:8b', 'qwen3:8b'])
  await back('Back to the lists')
  await press('Enter')
  await me.until(async () => !await me.has('.chat'))
  assert.equal(await me.page.evaluate(() => document.activeElement.dataset.key), 'chat')
})

test('Chat of a model selects it, and the conversation and the selection stay', async t => {
  const me = await begin(t)
  await me.send('Hi')
  await me.ended()
  await me.click('Back to the lists')
  await me.click('Actions for qwen3:8b')
  await me.click('Chat', '.menu')
  await me.until(async () => await me.has('.chat') && await me.model() === 'qwen3:8b')
  assert.equal((await me.turns()).length, 1)
  await me.send('Again')
  await me.last(({ said }) => said === 'Again')
  await me.ended()
  await me.click('Back to the lists')
  await me.click('Chat')
  await me.until(async () => await me.has('.chat') && await me.model() === 'qwen3:8b')
  await me.send('More')
  await me.last(({ said }) => said === 'More')
  await me.ended()
  assert.deepEqual(me.asked().map(({ model }) => model), ['gemma3:4b', 'qwen3:8b', 'qwen3:8b'])
})

test('a model that cannot chat has no way in, and one that does not say so has both', async t => {
  const me = await begin(t, { models: [model('a:1b', { capabilities: ['embedding'] }), model('b:1b', { capabilities: ['completion'] }), model('c:1b')], into: false })
  for (const [name, has] of [['a:1b', false], ['b:1b', true], ['c:1b', true]]) {
    await me.click(`Actions for ${name}`)
    assert.equal((await me.text('.menu')).split('\n').includes('Chat'), has, name)
    await me.page.keyboard.press('Escape')
  }
  await me.click('Chat')
  await me.until(async () => await me.has('.chat') && await me.model() === 'b:1b')
  assert.deepEqual(await me.page.$$eval('.chat option', nodes => nodes.map(node => node.text)), ['b:1b', 'c:1b'])
})

test('a server without a chat model says so, and a conversation is reached while its lists cannot be read', async t => {
  const me = await begin(t, { answers: [[says('Some'), never]] })
  await me.send('Hi')
  await me.last(({ text }) => text === 'Some')
  await me.click('Back to the lists')
  me.ollama.behavior['/api/tags'] = { status: 500, body: { error: 'the disk is full' } }
  await me.box.reload()
  await me.waitFor('main', /the disk is full/)
  await me.click('Chat')
  await me.last(({ text }) => text === 'Some')
  await me.click('Stop')
  await me.last(({ foot }) => foot === 'Stopped')
  await me.click('Back to the lists')
  delete me.ollama.behavior['/api/tags']
  for (const one of me.ollama.models) one.capabilities = ['embedding']
  await me.box.worker.state.refresh('local')
  await me.waitFor('main', /gemma3:4b/)
  await me.click('Chat')
  await me.line(/no model that can chat/)
  assert.equal((await me.turns()).length, 1)
})

test('the row of a server says that it answers, also when another one is selected', async t => {
  const far = await another(t, { models: TWO() })
  const me = await begin(t, { servers: [{ name: 'Far', address: far.url }], answers: [[says('Some'), never]] })
  await select(me, local(me))
  await me.until(async () => await me.text('.chat h1') === 'This computer' && await me.model() === 'gemma3:4b')
  await me.send('Hi')
  await me.last(({ text }) => text === 'Some')
  await me.click('Back to the lists')
  const rows = () => me.page.$$eval('.server', nodes => nodes.map(node => /Answering/.test(node.innerText)))
  await me.until(async () => String(await rows()) === 'true,false')
  await select(me, { serverId: me.at[0].id, dest: me.at[0].dest })
  await me.until(async () => await me.page.$eval('.server.chosen .server-name', node => node.innerText) === 'Far')
  assert.deepEqual(await rows(), [true, false])
})

test('a change of a server and its removal say that the chat ends, also when it began while they were open', async t => {
  const far = await another(t, { models: TWO() })
  const me = await begin(t, { servers: [{ name: 'Far', address: far.url }], into: false })
  const other = await me.second()
  const there = { ...other, ...talker(other, far) }
  await there.until(() => there.has('#app [data-key="chat"]'), 'no Chat')
  await there.click('Chat')
  await there.until(async () => await there.has('.chat') && await there.model() === 'gemma3:4b')
  const menu = async entry => {
    await me.click('Actions for Far')
    await me.click(entry, '.menu')
  }
  await menu('Remove')
  assert.doesNotMatch(await me.text('dialog'), /chat/i)
  await there.send('Hi')
  await there.ended()
  await me.waitFor('dialog', /chat/i)
  await me.click('Cancel', 'dialog')
  await menu('Edit')
  await me.waitFor('dialog', /chat/i)
  await there.write('kept?')
  await me.page.$eval('dialog input[name="address"]', (node, port) => {
    node.value = `http://localhost:${port}`
    node.dispatchEvent(new Event('input', { bubbles: true }))
  }, new URL(far.url).port)
  await me.click('Save server', 'dialog')
  await me.until(async () => !await me.has('dialog'))
  await there.until(async () => await there.field() === '' && (await there.turns()).length === 0)
})

test('a removal or another address that is confirmed before the page tells of a chat changes nothing', async t => {
  const far = await another(t, { models: TWO() })
  const me = await begin(t, { servers: [{ name: 'Far', address: far.url }], into: false })
  const { id, dest } = me.at[0]
  const other = await me.second()
  const there = { ...other, ...talker(other, far) }
  await there.until(() => there.has('#app [data-key="chat"]'), 'no Chat')
  await there.click('Chat')
  await there.until(async () => await there.has('.chat') && await there.model() === 'gemma3:4b')
  for (const [entry, press] of [['Remove', 'Remove server'], ['Edit', 'Save server']]) {
    await me.click('Actions for Far')
    await me.click(entry, '.menu')
    await me.until(() => me.has('dialog'))
    assert.doesNotMatch(await me.text('dialog'), /chat/i)
    const { promise, resolve } = Promise.withResolvers()
    me.box.hold = async (name, input) => { if (name === 'list' && input.kind === 'servers') await promise }
    await there.send('Hi')
    await there.ended()
    if (entry === 'Edit') await me.page.$eval('dialog input[name="address"]', (node, port) => {
      node.value = `http://localhost:${port}`
      node.dispatchEvent(new Event('input', { bubbles: true }))
    }, new URL(far.url).port)
    await me.click(press, 'dialog')
    await me.waitFor('body', /chat .*began|began .*chat/i)
    assert.deepEqual([me.box.worker.servers.get(id, dest).url, (await there.turns()).length], [new URL(far.url).origin, 1])
    me.box.hold = undefined
    resolve()
    if (entry === 'Remove') { // the question is gone, and one that is asked now names the chat
      await me.until(async () => !await me.has('dialog'))
      await wait(100)
      await me.click('Actions for Far')
      await me.click(entry, '.menu')
    }
    await me.waitFor('dialog', /ends the chat with this server|The chat with it ends/)
    await me.page.keyboard.press('Escape')
    await me.until(async () => !await me.has('dialog'))
    await there.discard()
    await there.until(async () => (await there.turns()).length === 0)
    await wait(100)
  }
})

test('Delete says that it has to wait for the answer of the model', async t => {
  const me = await begin(t, { answers: [[says('Some'), never]] })
  await me.send('Hi')
  await me.last(({ text }) => text === 'Some')
  await me.click('Back to the lists')
  await me.click('Actions for gemma3:4b')
  await me.click('Delete', '.menu')
  await me.until(async () => /has to wait for the answer of gemma3:4b/.test(await me.page.evaluate(() => document.body.innerText)))
  assert.equal(me.ollama.requests.filter(({ path }) => path === '/api/delete').length, 0)
})

for (const [which, place, found] of [['2,000th', 1999, true], ['2,001st', 2000, false]]) test(`of 2,001 models only the ${which} can chat`, async t => {
  const models = Array.from({ length: 2001 }, (_, i) => model(`m${String(i).padStart(4, '0')}:1b`, { capabilities: [i === place ? 'completion' : 'embedding'] }))
  const me = await begin(t, { models, into: found })
  if (found) {
    assert.equal(await me.model(), 'm1999:1b')
    assert.equal(await me.page.$$eval('.chat option', nodes => nodes.length), 1)
    return
  }
  await me.waitFor('[data-key="models"]', /first 2,000/)
  assert.equal(await me.has('#app [data-key="chat"]'), false)
})
