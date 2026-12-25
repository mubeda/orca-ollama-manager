// The conversations of the worker, with stand-ins for Orca and for Ollama.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { setImmediate as pause } from 'node:timers/promises'
import { DONE, model, says } from './fake-ollama.mjs'
import { createChats } from '../worker/chat.mjs'
import { canonicalName } from '../worker/ollama.mjs'
import { count, fakeOrca } from './fake-orca.mjs'
import { FAST, TOKEN, add, another, authority, paths, running, setup, tlsAgent, until } from './plugin.mjs'

// The version is the first one that has the message, which the page waits for.
const taken = async asked => {
  const { version, model, worker, ...answer } = await asked
  if (answer.ok) assert.ok(Number.isInteger(version))
  return answer
}

const chats = far => far.requests.filter(({ path }) => path === '/api/chat').map(({ body }) => body)

// Follows the conversation of a server as a page does.
function follow(page, server) {
  const has = { worker: null, chat: null, version: null, turns: [] }
  const read = async (more = {}) => {
    const last = has.turns.at(-1)
    const news = await page.ask('chat.read', { ...server, worker: has.worker, chat: has.chat, version: has.version, turns: has.turns.length, answer: last?.answer.id ?? null, length: last?.answer.text.length ?? 0, sent: null, ...more })
    assert.notEqual(news.ok, false, JSON.stringify(news.error))
    if (news.worker !== has.worker || news.chat !== has.chat) has.turns = []
    has.turns.length = Math.min(has.turns.length, news.from + news.turns.length)
    news.turns.forEach((turn, i) => {
      const old = has.turns[news.from + i]
      const { offset, ...answer } = turn.answer
      has.turns[news.from + i] = { ...old, ...turn, answer: { ...answer, text: (offset ? old.answer.text.slice(0, offset) : '') + answer.text } }
    })
    Object.assign(has, { worker: news.worker, to: news.to, chat: news.chat, version: news.more ? null : news.version, model: news.model, waiting: news.waiting, taken: news.taken })
    return news.more ? read(more) : has
  }
  const at = () => ({ ...server, to: has.to, chat: has.chat })
  const mark = () => has.waiting?.id ?? has.turns.at(-1)?.answer.id ?? null
  const wish = (name, more = {}) => page.ask(name, { ...at(), mark: mark(), id: randomUUID(), model: has.model, remote: false, ...more })
  return {
    has, read, at, mark,
    now: () => read({ version: null }),
    pick: model => taken(page.ask('chat.model', { ...at(), model })),
    send: (text, more) => taken(wish('chat.send', { text, ...more })),
    again: more => taken(wish('chat.regenerate', more)),
    discard: more => page.ask('chat.new', { ...at(), mark: has.turns.at(-1)?.answer.id ?? null, waiting: has.waiting ? [has.waiting.id] : [], ...more }),
    stop: id => page.ask('chat.stop', { ...server, ids: [id ?? mark()] }),
    ended: () => until(async () => (await read({ version: null })).turns.at(-1)?.answer.state !== 'writing' && !has.waiting && has)
  }
}

// A server that runs, with two chat models, and a page that has read its empty conversation.
async function begin(t, { chat, token, ...more } = {}) {
  const made = await setup(t, more)
  const far = await another(t, { models: [model('gemma3:4b'), model('qwen3:8b')], behavior: { chat }, ...token && { tls: authority.issue({ ip: ['127.0.0.1'] }), token } })
  const { id: serverId, dest } = await add(made.page, { address: far.url }, token && { token })
  const server = { serverId, dest }
  await made.page.server(running)
  const talk = follow(made.page, server)
  await talk.now()
  assert.deepEqual(await talk.pick('gemma3:4b'), { ok: true })
  await talk.now()
  return { ...made, far, server, talk }
}
const refused = async (asked, kind) => {
  const { ok, error } = await asked
  assert.equal(ok, false)
  assert.equal(error.kind, kind, error.message)
}

test('a message goes to the model after its list was read, and the answer is kept with its numbers', async t => {
  const { far, talk } = await begin(t)
  const lists = paths(far, '/api/tags')
  assert.deepEqual(await talk.send('Hi'), { ok: true })
  await talk.ended()
  assert.equal(paths(far, '/api/tags'), lists + 1)
  assert.deepEqual(chats(far), [{ model: 'gemma3:4b', messages: [{ role: 'user', content: 'Hi' }], stream: true }])
  const [{ text, answer }] = talk.has.turns
  assert.equal(text, 'Hi')
  assert.deepEqual({ ...answer, id: undefined }, { id: undefined, model: 'gemma3:4b', state: 'complete', text: 'Hello there', thinking: false, reason: null, stats: { tokens: 120, perSecond: 30, seconds: 6.2 } })
})

test('another model gets the whole conversation, and each answer keeps its model', async t => {
  const { far, talk } = await begin(t)
  await talk.send('One')
  await talk.ended()
  await talk.pick('qwen3:8b')
  await talk.now()
  await talk.send('Two')
  await talk.ended()
  assert.deepEqual(chats(far)[1], { model: 'qwen3:8b', messages: [{ role: 'user', content: 'One' }, { role: 'assistant', content: 'Hello there' }, { role: 'user', content: 'Two' }], stream: true })
  assert.deepEqual(talk.has.turns.map(({ answer }) => answer.model), ['gemma3:4b', 'qwen3:8b'])
})

test('what the page did not know of is refused, and nothing is sent or changed', async t => {
  const { far, talk } = await begin(t)
  await talk.send('One')
  await talk.ended()
  const before = JSON.stringify(talk.has)
  for (const ask of [more => talk.send('Two', more), more => talk.again(more)]) {
    await refused(ask({ mark: 'another' }), 'went-on')
    await refused(ask({ chat: 'another' }), 'went-on')
    await refused(ask({ to: 'another' }), 'moved')
    await refused(ask({ dest: 'another' }), 'moved')
    await refused(ask({ model: 'qwen3:8b' }), 'model')
    await refused(ask({ remote: true }), 'remote')
  }
  assert.equal(chats(far).length, 1)
  await talk.now()
  assert.deepEqual(JSON.parse(JSON.stringify(talk.has)).turns, JSON.parse(before).turns)
})

test('Stop ends the request and keeps the text, and the next message is taken', async t => {
  const { far, talk } = await begin(t, { chat: [says('Some'), new Promise(() => {})] })
  await talk.send('One')
  await until(async () => (await talk.now()).turns[0]?.answer.text === 'Some')
  await talk.stop('an earlier one')
  assert.deepEqual([(await talk.now()).turns[0].answer.state, far.stats.active], ['writing', 1])
  const start = performance.now()
  await talk.stop()
  await until(() => far.stats.active === 0)
  assert.ok(performance.now() - start < 2000)
  await talk.ended()
  assert.equal(talk.has.turns[0].answer.state, 'stopped')
  far.behavior.chat = [says('More'), DONE]
  assert.deepEqual(await talk.send('Two'), { ok: true })
  await talk.ended()
  assert.deepEqual(chats(far)[1].messages.map(({ content }) => content), ['One', 'Some', 'Two'])
})

for (const [name, wish, kind] of [['Stop', talk => talk.stop(), 'cancelled'], ['New chat', talk => talk.discard(), 'cancelled']]) {
  test(`${name} while the list is on its way sends no chat request`, async t => {
    const { far, talk } = await begin(t)
    const held = Promise.withResolvers()
    far.behavior['/api/tags'] = { until: held.promise }
    const sent = talk.send('One')
    await until(async () => (await talk.now()).waiting)
    await wish(talk)
    await refused(sent, kind)
    delete far.behavior['/api/tags']
    held.resolve()
    await talk.now()
    assert.deepEqual([talk.has.turns, talk.has.waiting, chats(far)], [[], null, []])
  })
}

test('New chat ends the answer, empties the conversation and keeps the model', async t => {
  const { far, talk } = await begin(t, { chat: [says('Some'), new Promise(() => {})] })
  const { chat } = talk.has
  await talk.send('One')
  await until(async () => (await talk.now()).turns[0]?.answer.text === 'Some')
  assert.equal(far.stats.active, 1)
  await refused(talk.discard({ mark: null }), 'went-on')
  const start = performance.now()
  assert.deepEqual(await talk.discard(), { ok: true })
  await until(() => far.stats.active === 0)
  assert.ok(performance.now() - start < 2000)
  await talk.now()
  assert.deepEqual([talk.has.turns, talk.has.model, talk.has.chat === chat], [[], 'gemma3:4b', false])
})

for (const token of [undefined, TOKEN]) test(`a server that closes its connection after the list gets the message once, over ${token ? 'HTTPS' : 'HTTP'}`, async t => {
  const { far, talk } = await begin(t, { token })
  far.behavior['/api/tags'] = { close: true }
  assert.deepEqual(await talk.send('One'), { ok: true })
  await talk.ended()
  assert.deepEqual([talk.has.turns[0].answer.state, chats(far).length], ['complete', 1])
})

test('an answer without a text, and what a model thought, are not sent again', async t => {
  const { far, talk } = await begin(t, { chat: [{ message: { thinking: 'hidden' }, done: false }, { error: 'broken' }] })
  for (const text of ['One', 'Two']) {
    await talk.send(text)
    await talk.ended()
  }
  assert.deepEqual(chats(far)[1].messages, [{ role: 'user', content: 'One' }, { role: 'user', content: 'Two' }])
})

test('Regenerate puts an answer of the selected model in the place of the last one', async t => {
  const { far, talk } = await begin(t, { chat: [{ error: 'broken' }] })
  await talk.send('One')
  await talk.ended()
  assert.equal(talk.has.turns[0].answer.state, 'failed')
  await talk.pick('qwen3:8b')
  await talk.now()
  far.behavior.chat = undefined
  assert.deepEqual(await talk.again(), { ok: true })
  await talk.ended()
  assert.deepEqual(chats(far)[1], { model: 'qwen3:8b', messages: [{ role: 'user', content: 'One' }], stream: true })
  assert.deepEqual(talk.has.turns.map(({ text, answer }) => [text, answer.text, answer.model]), [['One', 'Hello there', 'qwen3:8b']])
})

for (const [what, parts, kept] of [
  ['many parts', Array(30).fill('€'.repeat(5000)), '€'.repeat(Math.floor(256 * 1024 / 3))],
  ['one line', ['a' + '€'.repeat(100_000)], 'a' + '€'.repeat(Math.floor((256 * 1024 - 1) / 3))],
  ['white space only', Array(30).fill(' '.repeat(10_000)), ' '.repeat(256 * 1024)]
]) test(`an answer that is too long is ended and keeps 256 KB: ${what}`, async t => {
  const { far, talk } = await begin(t, { chat: [...parts.map(says), Promise.withResolvers().promise] })
  await talk.send('One')
  await talk.ended()
  const { answer } = talk.has.turns[0]
  assert.equal(answer.state, 'failed')
  assert.match(answer.reason, /too long/)
  assert.ok(answer.text === kept, `${answer.text.length} characters`)
  await until(() => far.stats.active === 0)
})

const thinks = thinking => ({ message: { thinking }, done: false })
for (const [what, first, part] of [
  ['a field of its own', [], () => thinks('€'.repeat(100_000))],
  ['between marks', [says('<think>')], () => says('€'.repeat(100_000))]
]) test(`thinking text ends an answer only beyond 1 MB, in ${what}`, async t => {
  const rest = 1024 * 1024 - 3 * 300_000
  const { far, talk } = await begin(t, { chat: [...first, ...Array.from({ length: 3 }, part), what.startsWith('a') ? thinks('a'.repeat(rest)) : says('a'.repeat(rest)), says(first.length ? '</think>yes' : 'yes'), DONE] })
  await talk.send('One')
  await talk.ended()
  assert.deepEqual([talk.has.turns[0].answer.state, talk.has.turns[0].answer.text], ['complete', 'yes'])
  far.behavior.chat = [...first, ...Array.from({ length: 3 }, part), part(), Promise.withResolvers().promise]
  await talk.send('Two')
  await talk.ended()
  const { state, text, reason } = talk.has.turns[1].answer
  assert.deepEqual([state, text], ['failed', ''])
  assert.match(reason, /too long/)
  await until(() => far.stats.active === 0)
})

test('a conversation of nearly 2 MB takes what stays below, refuses what passes, and is asked again and read whole', async t => {
  const { far, talk, orca } = await begin(t, { chat: [says('a'.repeat(200_000)), DONE] })
  let left = 2 * 1024 * 1024
  for (; left > 240_000; left -= 240_000) {
    assert.deepEqual(await talk.send('b'.repeat(40_000)), { ok: true })
    await talk.ended()
  }
  far.behavior.chat = [says('c'), DONE]
  while (left > 50_001) {
    assert.deepEqual(await talk.send('b'.repeat(50_000)), { ok: true })
    left -= 50_001
    await talk.ended()
  }
  await refused(talk.send('b'.repeat(left + 1)), 'too-long')
  assert.deepEqual(await talk.send('b'.repeat(left)), { ok: true })
  await talk.ended()
  await refused(talk.send('b'), 'too-long')
  assert.deepEqual(await talk.again(), { ok: true })
  await talk.ended()
  const { turns } = talk.has
  Object.assign(talk.has, { worker: null, chat: null, version: null, turns: [] })
  await talk.now()
  assert.deepEqual(talk.has.turns, turns)
  assert.ok(Math.max(...orca.sizes.filter(({ name }) => name === 'chat.read').map(({ size }) => size)) <= 512 * 1024)
})

test('256 KB of control characters that arrive at once come whole within a second', async t => {
  const held = Promise.withResolvers()
  const { talk } = await begin(t, { timings: undefined, chat: [says('a'), held.promise, ...Array(16).fill(says('\u0001'.repeat(16 * 1024 - 1))), DONE] })
  await talk.send('One')
  await until(async () => (await talk.now()).turns[0]?.answer.text === 'a')
  const start = Date.now()
  held.resolve()
  while (talk.has.turns[0].answer.state !== 'complete') await talk.read()
  assert.equal(talk.has.turns[0].answer.text.length, 1 + 16 * (16 * 1024 - 1))
  assert.ok(Date.now() - start <= 1000, `${Date.now() - start} ms`)
})

test('the token of a server is in no part of a conversation, wherever it is cut', async t => {
  const { far, talk } = await begin(t, { token: TOKEN, tlsAgent })
  const seen = []
  for (let cut = 1; cut < TOKEN.length; cut++) {
    const held = Promise.withResolvers()
    far.behavior.chat = [says(`a ${TOKEN.slice(0, cut)}`), held.promise, says(`${TOKEN.slice(cut)} b`), { error: `no ${TOKEN}` }]
    assert.deepEqual(await (cut === 1 ? talk.send('One') : talk.again()), { ok: true })
    const { answer } = (await until(async () => (await talk.now()).turns[0].answer.text && talk.has)).turns[0]
    assert.equal(answer.text, 'a ')
    held.resolve()
    await talk.ended()
    seen.push(...talk.has.turns.map(({ answer: { text, reason } }) => `${text}|${reason}`))
  }
  assert.deepEqual([...new Set(seen)], ['a [token] b|no [token]'])
  far.behavior.chat = [says(`a ${TOKEN.slice(0, 6)}`), Promise.withResolvers().promise]
  await talk.send('Two')
  await until(async () => (await talk.now()).turns[1]?.answer.text)
  await talk.stop()
  await talk.now()
  assert.deepEqual([talk.has.turns[1].answer.text, talk.has.turns[1].answer.state], ['a ', 'stopped'])
  const { messages } = chats(far).at(-1)
  assert.equal(messages[1].content, 'a [token] b')
  assert.ok(!JSON.stringify(chats(far)).includes(TOKEN))
})

test('a token that was added and removed again does not bring back the earlier name of the server, which stays the same one', async t => {
  const { page, worker, orca } = await setup(t, { tlsAgent })
  const far = await another(t, { tls: authority.issue({ ip: ['127.0.0.1'] }), models: [model('gemma3:4b')] })
  let at = await add(page, { address: far.url })
  const input = { kind: 'address', name: 'Far', address: far.url }
  const first = at.dest
  const names = [worker.servers.get(at.id, at.dest).to]
  for (const token of ['first-token', 'second-token', null, 'first-token', null]) {
    at = await page.ask('server.save', { id: at.id, dest: at.dest, input, token, chat: true })
    assert.ok(at.ok, JSON.stringify(at.error))
    names.push(worker.servers.get(at.id, at.dest).to)
  }
  assert.equal(new Set(names).size, 6)
  assert.equal(at.dest, first) // a pull that was cancelled can still be resumed
  await worker.close()
  const again = await setup(t, { tlsAgent, orca: fakeOrca({ data: orca.data }) })
  assert.equal(again.worker.servers.get(at.id, at.dest).to, names.at(-1))
})

for (const [name, change] of [
  ['is not in the list any more', far => { far.models.splice(0, 1) }],
  ['cannot chat any more', far => { far.models[0].capabilities = ['embedding'] }]
]) test(`a model that ${name} gets nothing, by the list that is read now`, async t => {
  const { far, talk } = await begin(t)
  change(far)
  await refused(talk.send('One'), name.startsWith('is') ? 'missing' : 'no-chat')
  await talk.now()
  assert.deepEqual([talk.has.turns, talk.has.waiting, chats(far)], [[], null, []])
})

test('a conversation that is discarded already counts as discarded, and the next one stays', async t => {
  const { talk } = await begin(t)
  assert.ok((await talk.send('One')).ok)
  await talk.ended()
  const { chat } = talk.has
  const seen = { chat, mark: talk.has.turns.at(-1).answer.id }
  assert.deepEqual(await talk.discard(), { ok: true })
  await talk.now()
  assert.ok((await talk.send('Two')).ok)
  assert.deepEqual(await talk.discard(seen), { ok: true })
  await talk.ended()
  assert.deepEqual(talk.has.turns.map(({ text }) => text), ['Two'])
})

for (const back of [false, true]) test(`another model that is selected while the list is on its way refuses the message${back ? ', also when the first one is selected again' : ''}`, async t => {
  const { far, talk, open, server } = await begin(t)
  const second = follow(open(), server)
  await second.now()
  const held = Promise.withResolvers()
  far.behavior['/api/tags'] = { until: held.promise }
  const sent = talk.send('One')
  await until(async () => (await second.now()).waiting)
  assert.deepEqual(await second.pick('qwen3:8b'), { ok: true })
  if (back) assert.deepEqual(await second.pick('gemma3:4b'), { ok: true })
  delete far.behavior['/api/tags']
  held.resolve()
  await refused(sent, 'model')
  assert.equal(chats(far).length, 0)
})

for (const comes of [false, true]) test(`the only page is closed while the list is on its way${comes ? ', and another one opens' : ''}: no chat request`, async t => {
  const { far, talk, open, page, server } = await begin(t)
  const held = Promise.withResolvers()
  far.behavior['/api/tags'] = { until: held.promise }
  const sent = talk.send('One').catch(() => {})
  await until(async () => (await talk.now()).waiting)
  page.closeWindow()
  await until(() => far.stats.active === 0)
  if (comes) open()
  delete far.behavior['/api/tags']
  held.resolve()
  await sent
  const later = follow(open(), server)
  await later.now()
  assert.deepEqual([later.has.turns, later.has.waiting, chats(far)], [[], null, []])
})

test('an answer goes on without a page, and one that opens reads it whole', async t => {
  const held = Promise.withResolvers()
  const { far, talk, open, page, server, worker } = await begin(t, { chat: [says('Some'), held.promise, says(' more'), DONE] })
  await talk.send('One')
  await until(async () => (await talk.now()).turns[0]?.answer.text === 'Some')
  page.closeWindow()
  await until(() => worker.state.pages() === 0)
  await new Promise(resolve => setTimeout(resolve, 100))
  assert.equal(far.stats.active, 1)
  const before = far.requests.length
  held.resolve()
  await until(() => far.stats.active === 0)
  assert.equal(far.requests.length, before)
  const later = follow(open(), server)
  await later.ended()
  assert.deepEqual([later.has.turns[0].answer.text, later.has.turns[0].answer.state], ['Some more', 'complete'])
})

test('a read that waits hears of each change, and gets no text twice', { timeout: 10_000 }, async t => { // less than it waits for one
  const held = [Promise.withResolvers(), Promise.withResolvers()]
  const { talk, open, server } = await begin(t, { timings: { ...FAST, stateMs: 20_000 }, chat: [says('Some'), held[0].promise, says(' more'), held[1].promise, DONE] })
  const second = follow(open(), server)
  await second.now()
  let news = second.read()
  await talk.pick('qwen3:8b')
  assert.equal((await news).model, 'qwen3:8b')
  await talk.now()
  await talk.send('One')
  while (second.has.turns[0]?.answer.text !== 'Some') await second.read()
  news = second.read()
  held[0].resolve()
  assert.equal((await news).turns[0].answer.text, 'Some more')
  news = second.read()
  held[1].resolve()
  assert.equal((await news).turns[0].answer.state, 'complete')
  news = second.read()
  await talk.now()
  await talk.discard()
  assert.deepEqual((await news).turns, [])
})

test('what became of a message whose reply was lost is known, also after New chat', async t => {
  const { talk } = await begin(t)
  const id = randomUUID()
  assert.equal((await talk.read({ version: null, sent: id })).taken, false)
  await talk.send('One', { id })
  await talk.ended()
  assert.equal((await talk.read({ version: null, sent: id })).taken, true)
  await talk.discard()
  assert.equal((await talk.read({ version: null, sent: id })).taken, true)
})

test('after a restart the conversation is gone and the server is known by the same name', async t => {
  const { orca, worker, far, talk, server } = await begin(t)
  await talk.send('One')
  await talk.ended()
  const { to, chat, version } = talk.has
  await worker.close()
  const { page } = await setup(t, { orca: fakeOrca({ data: orca.data }) })
  await page.server(running)
  const later = follow(page, server)
  Object.assign(later.has, { ...talk.has, version })
  await later.read()
  assert.deepEqual([later.has.turns, later.has.to === to, later.has.chat === chat], [[], true, false])
  assert.equal(chats(far).length, 1)
})

test('nothing of a conversation is kept or logged', async t => {
  const { orca, far, talk } = await begin(t, { chat: [says('answerword'), { message: { thinking: 'thoughtword' } }, { error: 'about questionword' }] })
  await talk.send('questionword')
  await talk.ended()
  far.behavior.chat = ['{ brokenword\n']
  await talk.send('second questionword')
  await talk.ended()
  assert.equal(talk.has.turns.at(-1).answer.state, 'failed')
  const kept = JSON.stringify([[...orca.data.storage], [...orca.data.secrets], [...orca.data.settings], orca.log.lines, orca.notifications, orca.statusBar])
  for (const word of ['answerword', 'thoughtword', 'questionword', 'brokenword']) assert.ok(!kept.includes(word), word)
})

test('a page that was heard right before, and is closed while the list is on its way, does not count', async t => {
  const { far, talk, page, open, server } = await begin(t, { timings: { ...FAST, presentMs: 60_000, sureMs: 5000 } })
  const held = Promise.withResolvers()
  far.behavior['/api/tags'] = { until: held.promise }
  const sent = talk.send('One')
  await until(async () => (await talk.now()).waiting)
  page.close() // Orca does not say so
  delete far.behavior['/api/tags']
  held.resolve()
  await refused(sent, 'cancelled')
  const later = follow(open(), server)
  await later.now()
  assert.deepEqual([later.has.turns, chats(far)], [[], []])
})

test('a list that is older than what is known by now is not taken, and is read again', async t => {
  const { far, talk, page, server } = await begin(t)
  const held = Promise.withResolvers()
  const lists = paths(far, '/api/tags')
  far.behavior['/api/tags'] = { until: held.promise, body: { models: [...far.models] } }
  const sent = talk.send('One')
  await until(() => paths(far, '/api/tags') > lists)
  delete far.behavior['/api/tags']
  far.models.push(model('new'))
  await page.ask('select', server)
  await page.ask('refresh', server)
  await until(async () => (await page.list('models')).length === 3)
  const before = paths(far, '/api/tags')
  held.resolve()
  assert.deepEqual(await sent, { ok: true })
  assert.equal(paths(far, '/api/tags'), before + 1)
  assert.equal((await page.list('models')).length, 3)
})

test('New chat takes what the person saw waiting, and nothing that came later', async t => {
  const { far, talk, open, server } = await begin(t)
  await talk.send('One')
  await talk.ended()
  const hold = async (talk, text) => {
    const held = Promise.withResolvers()
    far.behavior['/api/tags'] = { until: held.promise }
    const sent = talk.send(text)
    sent.catch(() => {})
    await until(async () => (await talk.now()).waiting)
    delete far.behavior['/api/tags']
    return { sent, held, mark: talk.has.turns.at(-1).answer.id, waiting: [talk.has.waiting.id] }
  }
  const second = follow(open(), server)
  await second.now()
  const late = { mark: second.has.turns.at(-1).answer.id, waiting: [] }
  const two = await hold(talk, 'Two')
  await refused(second.discard(late), 'went-on') // it did not show the one that waits
  two.held.resolve()
  assert.deepEqual(await two.sent, { ok: true })
  await talk.ended()
  await refused(second.discard(late), 'went-on')
  const three = await hold(talk, 'Three')
  await talk.stop(three.waiting[0])
  await refused(three.sent, 'cancelled')
  assert.deepEqual(await talk.discard({ mark: three.mark, waiting: three.waiting }), { ok: true }) // it was not accepted
  await talk.now()
  assert.deepEqual(talk.has.turns, [])
})

test('an error that nobody expected is told and logged without its text', async () => {
  const logged = []
  const boom = () => { throw Object.assign(new TypeError('boom\n    at questionword (chat.mjs:127:43)'), { message: 'another' }) }
  const servers = { get: () => ({ id: 'a', to: 'b' }), changing: () => false }
  const state = { worker: 'w', about: () => ({ state: 'running' }), gone: () => new AbortController().signal, opened: () => new AbortController().signal, present: () => async () => true, changed() {}, clientFor: boom }
  const chats = createChats({ servers, state, timings: FAST, onError: ({ stack }) => logged.push(stack) })
  const at = { serverId: 'a', dest: 'd', to: 'b' }
  const { chat } = await chats.read({ ...at, version: null }, { signal: new AbortController().signal, window: 1 })
  await chats.model({ ...at, model: 'm' })
  await assert.rejects(chats.send({ ...at, chat, mark: null, id: '1', model: 'm', text: 'questionword' }, 1), { kind: 'failed', message: 'The answer failed unexpectedly.' })
  assert.deepEqual(logged, ['An unexpected TypeError in a chat, in send.'])
})

// An answer that has begun and goes on until `end`.
async function answering(t, more) {
  const held = Promise.withResolvers()
  const made = await begin(t, { chat: [says('Some'), held.promise, DONE], ...more })
  await made.talk.send('One')
  await until(async () => (await made.talk.now()).turns[0]?.answer.text === 'Some')
  return { ...made, end: async () => { held.resolve(); await made.talk.ended() } }
}

test('a model that answers is not deleted or unloaded, and everything else goes on', async t => {
  const { page, far, server, talk, end } = await answering(t)
  const [{ digest }] = far.models
  const about = { ...server, model: 'GEMMA3:4b', digest, server: (await page.server(running)).name }
  for (const name of ['model.delete', 'model.unload']) {
    const { ok, error } = await page.ask(name, about)
    assert.deepEqual([ok, error.message], [false, 'This has to wait for the answer of GEMMA3:4b.'])
  }
  assert.equal(paths(far, '/api/delete') + paths(far, '/api/generate'), 0)
  assert.ok((await page.ask('model.load', { ...about, model: 'gemma3:4b', keepAlive: '5m' })).ok)
  assert.ok((await page.ask('model.delete', { ...about, model: 'qwen3:8b', digest: far.models[1].digest })).ok)
  await end()
  assert.equal(talk.has.turns[0].answer.state, 'complete')
  assert.ok((await page.ask('model.delete', about)).ok)
})

for (const [name, change, kind] of [
  ['is gone', far => { far.models.shift() }, 'missing'],
  ['became Remote', far => { far.models[0].remote_model = 'big'; far.models[0].remote_host = 'https://ollama.com' }, 'remote'],
  ['is in a list that cannot be read', far => { far.behavior['/api/tags'] = { status: 500, body: { error: 'the disk is full' } } }],
  ['is on a server that went away', async (far, { page, worker, server: { serverId } }) => {
    await far.close()
    await worker.state.refresh(serverId)
    await page.server(({ state }) => state !== 'running' && state !== 'not-checked')
  }, 'away']
]) test(`Regenerate of a model that ${name} sends nothing, says why and keeps the last answer`, async t => {
  const made = await begin(t)
  const { far, talk } = made
  await talk.send('One')
  await talk.ended()
  const before = structuredClone(talk.has.turns)
  await change(far, made)
  const { ok, error } = await talk.again()
  assert.equal(ok, false)
  if (kind) assert.equal(error.kind, kind)
  assert.ok(error.message)
  await talk.now()
  assert.deepEqual([talk.has.turns, talk.has.waiting, chats(far).length], [before, null, 1])
})

test('a message waits for the deletion of its model', async t => {
  const { page, far, server, talk } = await begin(t)
  await talk.send('One')
  await talk.ended()
  far.behavior['/api/delete'] = { silent: true }
  const deleted = page.ask('model.delete', { ...server, model: 'gemma3:4b', digest: far.models[0].digest, server: (await page.server(running)).name })
  deleted.catch(() => {})
  await until(() => paths(far, '/api/delete'))
  for (const asked of [talk.send('Two'), talk.again()]) {
    const { error } = await asked
    assert.deepEqual([error.kind, error.message], ['busy', 'This has to wait for the deletion of gemma3:4b.'])
  }
  assert.equal(paths(far, '/api/chat'), 1)
})

test('a server that answers is not changed, and with a chat only by one who was told', async t => {
  const { page, far, server, talk, end } = await answering(t)
  const other = await another(t, { models: [model('gemma3:4b')] })
  const at = { id: server.serverId, dest: server.dest }
  const move = more => page.ask('server.save', { ...at, input: { kind: 'address', name: 'Far', address: other.url }, ...more })
  const remove = more => page.ask('server.remove', { ...server, ...more })
  for (const ask of [move, remove]) assert.match((await ask({ chat: true })).error.message, /the answer of gemma3:4b, or stop it first/)
  await end()
  for (const ask of [move, remove]) assert.equal((await ask()).error.field, 'chat')
  assert.ok((await page.ask('server.save', { ...at, input: { kind: 'address', name: 'New name', address: far.url } })).ok)
  const { to, chat } = await talk.now()
  assert.equal(talk.has.turns.length, 1)
  const saved = await move({ chat: true })
  assert.ok(saved.ok, JSON.stringify(saved.error))
  await refused(talk.send('Two'), 'moved')
  const later = follow(page, { serverId: saved.id, dest: saved.dest })
  await later.now()
  assert.deepEqual([later.has.turns, later.has.to === to, later.has.chat === chat], [[], false, false])
  await refused(page.ask('chat.send', { ...later.at(), to, mark: null, id: '1', model: 'gemma3:4b', remote: false, text: 'Two' }), 'moved')
  assert.equal(paths(other, '/api/chat'), 0)
  assert.equal(paths(far, '/api/chat'), 1)
})

test('the lists and the status bar say that a server answers, and no text of it raises a revision', async t => {
  const held = Promise.withResolvers()
  const { page, orca, talk } = await begin(t, { chat: [says('Some'), held.promise, ...Array(20).fill(says('word')), Promise.withResolvers().promise] })
  assert.deepEqual([(await page.server(running)).chatted, (await page.server(running)).answering], [false, null])
  await talk.send('One')
  const { chatted, answering, to } = await page.server(({ answering }) => answering)
  await talk.now()
  assert.deepEqual([chatted, answering, to], [true, { id: talk.mark(), model: 'gemma3:4b', is: 'registry.ollama.ai/library/gemma3:4b' }, talk.has.to])
  assert.equal((await page.server(() => true, 'local')).answering, null)
  await until(() => orca.statusBar.at(-1).text === '1')
  await until(async () => (await talk.now()).turns[0].answer.text === 'Some')
  const { revision } = await page.state()
  held.resolve()
  await until(async () => (await talk.now()).turns[0].answer.text.length === 84)
  assert.equal((await page.state()).revision, revision)
  await talk.stop()
  await until(() => orca.statusBar.at(-1).text === '')
})

test('each window is told whether it showed the chat last', async t => {
  const { page, open } = await setup(t)
  assert.equal((await page.state()).chat, false)
  await page.ask('chat.view', { shown: true })
  assert.equal((await page.state()).chat, true)
  assert.equal((await open().state()).chat, false)
})

test('a conversation of 5,000 turns comes whole, within what Orca takes', async t => {
  const life = new AbortController()
  t.after(() => life.abort())
  // Without a server and a connection, because 5,000 messages that each send the whole conversation take minutes.
  const own = () => ({ tags: async ({ when }) => { await when(0) }, place: () => null, close() {}, chat: async (asked, { onText }) => { onText('a') } })
  const chats = createChats({
    servers: { get: () => ({ id: 'a', to: 'b' }), changing: () => false }, timings: FAST,
    state: {
      worker: 'w', about: () => ({ state: 'running' }), gone: () => life.signal, opened: () => life.signal, present: () => async () => true, changed() {}, pages: () => 1,
      clientFor: async () => ({ own }), beginRead: () => ({}), publish: () => true, models: () => [{ is: canonicalName('m'), name: 'm', chat: true, remote: false }]
    }
  })
  const at = { serverId: 'a', dest: 'd', to: 'b' }
  const { chat } = await chats.read({ ...at, version: null }, { signal: life.signal, window: 1 })
  await chats.model({ ...at, model: 'm' })
  for (let i = 0; i < 5000; i++) {
    await chats.send({ ...at, chat, mark: i ? `${i - 1}` : null, id: `${i}`, model: 'm', text: 'b' }, 1)
    while (chats.answers().length) await pause()
  }
  const sizes = []
  const has = await follow({
    async ask(name, input) {
      const news = await chats.read(input, { signal: life.signal, window: 2 })
      sizes.push([Buffer.byteLength(JSON.stringify(news)), count(news)])
      return news
    }
  }, at).now()
  assert.deepEqual(has.turns.map(({ id, text, answer }) => [id, text, answer.text, answer.state]), Array.from({ length: 5000 }, (_, i) => [`${i}`, 'b', 'a', 'complete']))
  assert.equal(sizes.length, 3)
  assert.ok(sizes.every(([bytes, objects]) => bytes <= 1024 * 1024 && objects <= 10_000), JSON.stringify(sizes))
})
