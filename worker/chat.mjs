import { randomUUID } from 'node:crypto'
import { OllamaError, cancelled, canonicalName, cutText } from './ollama.mjs'
import { InputError } from './servers.mjs'
import { MOST_TEXT, PART, pause, unless } from './state.mjs'

export const MOST = { answer: 256 * 1024, thinking: 1024 * 1024, conversation: 2 * 1024 * 1024 }
const MOST_ID = 100

const refusal = (kind, message) => new OllamaError(kind, message)
const isText = (value, most = Infinity) => typeof value === 'string' && value !== '' && value.length <= most
const sizeOf = messages => messages.reduce((sum, { content }) => sum + Buffer.byteLength(content), 0)

// The start of a text that has at most so many bytes.
function within(text, bytes) {
  if (Buffer.byteLength(text) <= bytes) return text
  let end = 0
  for (const char of text) {
    bytes -= Buffer.byteLength(char)
    if (bytes < 0) break
    end += char.length
  }
  return text.slice(0, end)
}

// The kind of an error that nobody expected. Its message and its stack can hold text of a conversation.
const kindOf = error => [TypeError, RangeError, SyntaxError, ReferenceError].find(kind => error instanceof kind)?.name ?? 'error'

// The conversations, one for each server as it is reached now. They are in memory only, and no text of them goes to the log.
export function createChats({ servers, state, timings, blocked = () => {}, onError = () => {} }) {
  const worker = state.worker
  const entries = new Map()
  const readers = new Map() // the request of each window that waits for news
  const told = new Map() // when each window got its last answer
  const views = new Map() // whether each window shows the chat
  const taken = new Map() // the last message of each window that a server's conversation accepted
  const ended = new AbortController()

  const failed = (error, during) => {
    onError({ stack: `An unexpected ${kindOf(error)} in a chat, in ${during}.` })
    return 'The answer failed unexpectedly.'
  }
  // An `InputError` is about a field of a form, and a chat has none for these two.
  const safe = (name, run) => async (...asked) => {
    try { return await run(...asked) } catch (error) {
      if (error.kind) throw error
      if (!(error instanceof InputError)) throw refusal('failed', failed(error, name))
      throw { dest: refusal('moved', error.message), busy: refusal('busy', error.message) }[error.field] ?? error
    }
  }

  // Entries

  function entryOf({ id, to }) {
    if (!entries.has(id)) entries.set(id, { id, to, chat: randomUUID(), version: 1, model: null, picks: 0, turns: [], bell: Promise.withResolvers(), about: '' })
    return entries.get(id)
  }

  // Everything that changes a conversation ends here. The lists hear only of what they show.
  function tell(entry) {
    entry.version++
    entry.bell.resolve()
    entry.bell = Promise.withResolvers()
    const now = JSON.stringify(about(entry.id))
    if (now === entry.about) return
    entry.about = now
    state.changed()
  }

  function about(id) {
    const { turns, doing } = entries.get(id) ?? {}
    return { chatted: Boolean(turns?.length), answering: doing ? { id: doing.id, model: doing.model, is: canonicalName(doing.model) } : null }
  }

  // What a page names to say how far it is.
  const mark = ({ turns, doing }) => doing?.id ?? turns.at(-1)?.answer.id ?? null

  function find({ serverId, dest, to }) {
    const server = servers.get(serverId, dest)
    if (server.to !== to) throw refusal('moved', 'This server was changed or removed in the meantime.')
    return entryOf(server)
  }

  const wentOn = () => refusal('went-on', 'The conversation went on in the meantime.')

  // Sending

  function messagesOf(turns) {
    return turns.flatMap(({ text, answer }) => [{ role: 'user', content: text }, ...answer?.text.trim() ? [{ role: 'assistant', content: answer.text }] : []])
  }

  // Sends a message, or with `again` the last one once more. It ends when the message is accepted, and the answer goes on.
  async function put(asked, window, again) {
    const { serverId, dest, chat, id, model, remote, text } = asked
    const entry = find(asked)
    if (!isText(id, MOST_ID) || !isText(model, MOST_TEXT) || (!again && !(isText(text) && text.trim()))) throw new InputError('text', 'Enter a message.')
    if (entry.chat !== chat || entry.doing || mark(entry) !== (asked.mark ?? null) || (again && !entry.turns.length)) throw wentOn()
    const { picks } = entry
    const selected = () => entry.picks === picks && entry.model !== null && canonicalName(entry.model) === canonicalName(model)
    const another = () => refusal('model', 'Another model was selected in the meantime.')
    const away = () => refusal('away', 'The server is not running, so nothing was sent.')
    if (!selected()) throw another()
    if (state.about(serverId).state !== 'running') throw away()
    if (servers.changing(serverId)) throw refusal('busy', 'This server is being changed at the moment.')
    blocked({ serverId, model })
    const last = entry.turns.at(-1)
    const messages = messagesOf(again ? [...entry.turns.slice(0, -1), { text: last.text }] : [...entry.turns, { text }])
    if (!again && sizeOf(messages) > MOST.conversation) throw refusal('too-long', 'This conversation is too long for another message. Start a new chat.')

    const doing = entry.doing = { id, model, stop: new AbortController() }
    tell(entry)
    try {
      const signal = AbortSignal.any([doing.stop.signal, ended.signal, state.gone(serverId, dest), state.opened() ?? AbortSignal.abort()])
      const when = state.present()
      const own = doing.own = (await unless(signal, state.clientFor(serverId, dest))).own()
      for (;;) {
        let turn
        const models = await own.tags({ signal, when: async within => await when(within) && Boolean(turn = state.beginRead(serverId)) })
        // No earlier answer of a page counts here. What follows is one tick, up to the request.
        if (!await unless(signal, when(0)) || signal.aborted) throw cancelled()
        if (state.about(serverId).state !== 'running') throw away()
        const place = own.place()
        if (entry.turns.length && place !== entry.place) throw refusal('elsewhere', 'The SSH settings now lead this name to another machine. Start a new chat to write there.')
        // Something newer is known, so it is read again. The same connection does it, because another one can take longer than the
        // time between two readings of the list, and would then be too late each time.
        if (!state.publish(turn, 'models', models)) continue
        const found = state.models(serverId).find(({ is }) => is === canonicalName(model))
        if (!selected()) throw another()
        if (!found) throw refusal('missing', 'This model is no longer in the list.')
        if (found.chat === false) throw refusal('no-chat', 'This model cannot chat.')
        if (found.remote !== Boolean(remote)) throw refusal('remote', found.remote ? 'This model now passes messages on to another server.' : 'This model no longer passes messages on.')
        const answer = { id, model: found.name, state: 'writing', text: '', thinking: false, reason: null, stats: null }
        if (again) last.answer = answer
        else entry.turns.push({ id, text, answer })
        entry.place = place
        taken.set(`${window} ${serverId}`, id)
        if (place !== null) own.seal() // no other process gets the text
        doing.ran = write({ entry, doing, answer, own, messages })
        tell(entry)
        return { version: entry.version } // the first one that has the message
      }
    } catch (error) {
      doing.own?.close()
      if (entry.doing === doing) {
        entry.doing = undefined
        tell(entry)
      }
      throw error
    }
  }

  async function write({ entry, doing, answer, own, messages }) {
    let left = MOST.answer
    let thought = 0
    let long = false
    const tooLong = () => {
      long = true
      doing.stop.abort()
    }
    const end = state => Object.assign(answer, { state })
    try {
      const stats = await own.chat({ model: answer.model, messages }, {
        signal: doing.stop.signal,
        onText(text) {
          if (doing.stop.signal.aborted) return
          const part = within(text, left)
          answer.text += part
          left -= Buffer.byteLength(part)
          if (part !== text) tooLong()
          tell(entry)
        },
        onThinking(bytes) {
          thought += bytes
          if (thought > MOST.thinking) tooLong()
          if (answer.thinking) return
          answer.thinking = true
          tell(entry)
        }
      })
      Object.assign(end('complete'), { stats })
    } catch (error) {
      if (long) end('failed').reason = 'The answer was too long and was ended.'
      else if (doing.stop.signal.aborted) end('stopped')
      else end('failed').reason = error.kind ? error.message.slice(0, MOST_TEXT) : failed(error, 'an answer')
    }
    own.close()
    if (entry.doing === doing) entry.doing = undefined
    tell(entry)
  }

  function drop(entry) {
    entry.doing?.stop.abort()
    entry.doing?.own?.close()
    entry.doing = undefined
  }

  // Reading

  // What is new for a page that has `turns` turns, and of the last one `length` characters of the answer `answer`.
  function news(entry, { turns, answer, length }, window, sent) {
    const from = Math.max(0, Math.min(turns, entry.turns.length) - 1)
    const parts = []
    let left = PART.bytes
    let more = false
    for (let i = from; i < entry.turns.length && !more; i++) {
      const turn = entry.turns[i]
      const has = i < turns
      const { text, ...about } = turn.answer
      const offset = has && about.id === answer ? Math.min(length, text.length) : 0
      const part = { id: turn.id, ...!has && { text: turn.text }, answer: { ...about, offset, text: '' } }
      left -= Buffer.byteLength(JSON.stringify(part)) + 1
      if (parts.length && (left < 0 || parts.length >= PART.items)) {
        more = true
        break
      }
      const rest = text.slice(offset)
      part.answer.text = cutText(rest, left)
      left -= Buffer.byteLength(JSON.stringify(part.answer.text)) - 2
      more = part.answer.text.length < rest.length
      parts.push(part)
    }
    const { to, chat, version, model, doing } = entry
    return {
      worker, to, chat, version, model, waiting: doing && !doing.ran ? { id: doing.id, model: doing.model, after: entry.turns.at(-1)?.answer.id ?? null } : null,
      taken: isText(sent) && taken.get(`${window} ${entry.id}`) === sent, from, turns: parts, more
    }
  }

  async function read({ serverId, dest, sent, ...page }, { signal, window }) {
    const known = entryOf(servers.get(serverId, dest))
    const mine = new AbortController()
    readers.get(window)?.abort()
    readers.set(window, mine)
    const until = AbortSignal.any([signal, ended.signal, mine.signal])
    const follows = page.worker === worker && page.chat === known.chat
    if (follows && page.version !== null) {
      const over = new AbortController()
      const enough = pause(timings.stateMs, AbortSignal.any([until, over.signal])).then(() => true)
      while (known.version === page.version && !known.gone && !await Promise.race([known.bell.promise, enough]));
      over.abort()
      await pause((told.get(window) ?? -Infinity) + timings.gapMs * Math.max(state.pages(), 1) - performance.now(), until)
    }
    if (until.aborted) throw cancelled()
    readers.delete(window)
    const entry = entryOf(servers.get(serverId, dest)) // it can be another one by now
    const count = value => Number.isSafeInteger(value) && value > 0 ? value : 0
    const same = page.worker === worker && page.chat === entry.chat
    told.set(window, performance.now())
    return news(entry, same ? { turns: count(page.turns), answer: page.answer, length: count(page.length) } : { turns: 0 }, window, sent)
  }

  const working = id => [...entries.values()].filter(({ id: own, doing }) => doing && (id === undefined || own === id))

  return {
    about,
    view: (window, shown) => { views.set(window, shown === true) },
    shown: window => views.get(window) ?? false,
    read: safe('read', read),
    send: safe('send', (asked, window) => put(asked, window, false)),
    regenerate: safe('regenerate', (asked, window) => put(asked, window, true)),
    // With `first` only while none is selected.
    model: safe('model', async ({ model, first, ...at }) => {
      const entry = find(at)
      if (!isText(model, MOST_TEXT)) throw new InputError('model', 'Choose a model.')
      if (!(first && entry.model !== null) && entry.model !== model) {
        entry.model = model
        entry.picks++
        tell(entry)
      }
      return { worker, version: entry.version, model: entry.model }
    }),
    // `ids` are what the page knows of as on its way. Only one of them can still be.
    stop: safe('stop', async ({ serverId, ids }) => {
      const { doing } = entries.get(serverId) ?? {}
      if (!doing || ![ids].flat().includes(doing.id)) return
      doing.stop.abort()
      await doing.ran
    }),
    // `waiting` are the messages that the person saw as not accepted yet. One can have been accepted or refused since.
    discard: safe('discard', async ({ chat, mark: seen, waiting, ...at }) => {
      const entry = find(at)
      if (entry.chat !== chat) return // another window discarded it already
      if (![seen ?? null, waiting ?? null].flat().includes(mark(entry))) throw wentOn()
      drop(entry)
      Object.assign(entry, { chat: randomUUID(), turns: [], place: undefined })
      tell(entry)
    }),
    answers: id => working(id).map(({ id, doing }) => ({ id: doing.id, serverId: id, model: doing.model })),
    writes: (id, model) => working(id).some(({ doing }) => canonicalName(doing.model) === canonicalName(model)),
    busy(id) {
      const [entry] = working(id)
      return entry && `the answer of ${entry.doing.model}, or stop it first`
    },
    // The list of servers was written. `moved` has another destination or token now, or is gone.
    sync(moved) {
      const entry = entries.get(moved)
      if (!entry) return
      drop(entry)
      entry.gone = true
      entries.delete(moved)
      entry.bell.resolve()
    },
    async close() {
      ended.abort()
      const all = working().map(({ doing }) => doing)
      for (const { stop, own } of all) {
        stop.abort()
        own?.close()
      }
      await unless(AbortSignal.timeout(1000), Promise.all(all.map(({ ran }) => ran))).catch(() => {})
    }
  }
}
