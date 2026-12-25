// The answer of a model as elements. Only what is listed here is made, and every text goes into a text node.
// Both steps look at each character a few times at most, however many marks begin and never end.

const MOST_LEVELS = 8 // of quotes and lists. What lies deeper is shown as it was written.
const FENCE = /^( {0,3})(`{3,}(?!`)|~{3,}(?!~))([^`]*)$/s
const HEADING = /^ {0,3}(#{1,6})(?:\s+(.*))?$/s
const BREAK = /^ {0,3}([-*_])\s*(?:\1\s*){2,}$/
const QUOTE = /^ {0,3}>[ \t]?/
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])(\s.*)?$/s
const indent = line => line.length - line.trimStart().length

// A tab is as wide as four spaces, and code keeps it. So it goes with three marks that count as white space, too.
const markdown = text => blocks(text.replace(/\r\n?/g, '\n').replaceAll('\v', ' ').replaceAll('\t', '\t\v\v\v').split('\n'), 0)
const cut = (line, width) => line.slice(width).replace(/^\v+/, rest => ' '.repeat(rest.length)) // what is left of a tab

function blocks(lines, level) {
  const made = []
  let words = [] // the lines of a paragraph
  const paragraph = () => {
    if (words.length) made.push(el('p', {}, inner(words.join('\n'))))
    words = []
  }
  const deeper = level < MOST_LEVELS
  const begins = line => FENCE.test(line) || HEADING.test(line) || BREAK.test(line) || QUOTE.test(line)

  // The items of a list that begins at `from`. Gives where it ends.
  function list(from) {
    const kind = line => /\d/.test(ITEM.exec(line)[2])
    const ordered = kind(lines[from])
    const outer = indent(lines[from])
    const items = []
    let at = from
    let blank = [] // the lines without a text before this one
    while (at < lines.length) {
      const line = lines[at]
      if (!line.trim()) {
        blank.push(line)
        at++
        continue
      }
      const own = ITEM.test(line) && !BREAK.test(line) && indent(line) < outer + 2
      if (own && indent(line) >= outer && kind(line) === ordered) {
        const [, space, mark, rest = ''] = ITEM.exec(line)
        items.push({ inset: space.length + mark.length + 1, lines: [cut(rest, 1)] })
      } else if (indent(line) >= outer + 2) { // it belongs to the item, also when its mark is wider than that
        const { inset, lines } = items.at(-1)
        for (const one of [...blank, line]) lines.push(cut(one, Math.min(indent(one), inset)))
      } else if (!blank.length && !own && !begins(line)) items.at(-1).lines.push(line)
      else break
      blank = []
      at++
    }
    const start = Number.parseInt(lines[from].trimStart(), 10)
    made.push(el(ordered ? 'ol' : 'ul', ordered && start !== 1 ? { start: String(start) } : {}, items.map(({ lines }) => {
      const inside = blocks(lines, level + 1)
      return el('li', {}, inside[0]?.localName === 'p' ? [[...inside[0].childNodes], inside.slice(1)] : inside)
    })))
    return at
  }

  for (let at = 0; at < lines.length;) {
    const line = lines[at]
    const fence = FENCE.exec(line)
    const heading = HEADING.exec(line)
    if (fence) {
      paragraph()
      const [, space, mark, about] = fence
      const code = []
      const ends = text => text.trim().length >= mark.length && indent(text) < 4 && [...new Set(text.trim())].join('') === mark[0]
      while (++at < lines.length && !ends(lines[at])) code.push(cut(lines[at], Math.min(indent(lines[at]), space.length)))
      made.push(codeBlock(code.join('\n').replaceAll('\t\v\v\v', '\t'), about.trim().split(/\s/)[0]))
      at++
    } else if (!line.trim()) {
      paragraph()
      at++
    } else if (heading) {
      paragraph()
      made.push(el(`h${Math.min(6, heading[1].length + 2)}`, {}, inner((heading[2] ?? '').replace(/\s#+\s*$|^#+\s*$/, ''))))
      at++
    } else if (BREAK.test(line)) {
      paragraph()
      made.push(el('hr'))
      at++
    } else if (deeper && QUOTE.test(line)) {
      paragraph()
      const quoted = []
      for (; at < lines.length && QUOTE.test(lines[at]); at++) quoted.push(cut(lines[at], QUOTE.exec(lines[at])[0].length))
      made.push(el('blockquote', {}, blocks(quoted, level + 1)))
    } else if (deeper && ITEM.test(line)) {
      paragraph()
      at = list(at)
    } else {
      words.push(line.trimStart())
      at++
    }
  }
  paragraph()
  return made
}

const SPECIAL = /[\\`*_[\]!<\n]/g
const SPACE = /^\s?$/
const WORD = /[\p{L}\p{N}]/u
const PLAIN = /[!-/:-@[-`{-~]/ // what a backslash makes plain
const TARGET = /\(\s*(<[^<>\n]*>|[^\s()<>]+(?:\([^\s()<>]*\)[^\s()<>]*)*)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/y
const AUTO = /<(https?:\/\/[^\s<>]+)>/iy

// A complete address of the web, or nothing.
function webAddress(text) {
  if (!/^https?:\/\//i.test(text)) return
  try { return new URL(text).href } catch {}
}

function openLink(event) {
  event.preventDefault()
  openPage(event.currentTarget.href)
}

const link = (address, nodes) => el('a', { href: address, title: address, onclick: openLink }, nodes)

// Text beside text becomes one.
function put(nodes, node) {
  if (typeof node === 'string' && typeof nodes.at(-1) === 'string') nodes[nodes.length - 1] += node
  else if (node !== '') nodes.push(node)
}

// The forms within a text. A mark that can begin something opens a frame, and what ends it takes the frames that opened since
// along. The marks of those were plain text.
function inner(written) {
  const text = written.replace(/[\t\v]/g, ' ')
  const frames = [{ mark: '', nodes: [] }]
  const open = {} // where the last frame of `*`, `**`, `_` and `__` is
  const brackets = [] // where those of `[` and `![` are
  const add = node => put(frames.at(-1).nodes, node)
  const begin = mark => frames.push({ mark, nodes: [] }) - 1

  // Gives what is in the frame at `from`, without its mark.
  function end(from) {
    const [first, ...more] = frames.splice(from)
    for (const mark in open) if (open[mark] >= from) delete open[mark]
    while (brackets.at(-1) >= from) brackets.pop()
    for (const { mark, nodes } of more) for (const node of [mark, ...nodes]) put(first.nodes, node)
    return first.nodes
  }

  // The runs of backticks by their length, the last one first.
  const ticks = {}
  for (const { 0: { length }, index } of [...text.matchAll(/`+/g)].reverse()) (ticks[length] ??= []).push(index)

  // What stands at `at`. Gives where it ends.
  const forms = {
    '\n'(at) {
      add(el('br'))
      return at + 1
    },
    '\\'(at) {
      const plain = PLAIN.test(text[at + 1] ?? '')
      add(plain ? text[at + 1] : '\\')
      return at + (plain ? 2 : 1)
    },
    '`'(at) {
      const [{ length }] = /`+/.exec(text.slice(at, at + 1000))
      const all = ticks[length] ?? []
      while (all.at(-1) <= at) all.pop()
      if (!all.length) {
        add('`'.repeat(length))
        return at + length
      }
      const code = text.slice(at + length, all.at(-1)).replaceAll('\n', ' ')
      add(el('code', {}, code.startsWith(' ') && code.endsWith(' ') && /[^ ]/.test(code) ? code.slice(1, -1) : code))
      return all.at(-1) + length
    },
    '*': emphasis,
    _: emphasis,
    '['(at) {
      brackets.push(begin('['))
      return at + 1
    },
    '!'(at) {
      if (text[at + 1] !== '[') {
        add('!')
        return at + 1
      }
      brackets.push(begin('!['))
      return at + 2
    },
    ']'(at) {
      const from = brackets.pop()
      TARGET.lastIndex = at + 1
      const [whole, target] = (from !== undefined && TARGET.exec(text)) || []
      const address = target && webAddress(target.replace(/^<|>$/g, ''))
      if (!address) {
        add(']')
        return at + 1
      }
      const nodes = end(from)
      add(link(address, nodes.length ? nodes : [address]))
      brackets.length = 0
      return at + 1 + whole.length
    },
    '<'(at) {
      AUTO.lastIndex = at
      const [whole, target] = AUTO.exec(text) ?? []
      const address = target && webAddress(target)
      add(address ? link(address, [target]) : '<')
      if (address) brackets.length = 0 // no link is in another one
      return at + (address ? whole.length : 1)
    }
  }

  function emphasis(at) {
    const char = text[at]
    let size = 1
    while (text[at + size] === char) size++
    const [before, after] = [text[at - 1] ?? '', text[at + size] ?? '']
    const begins = !SPACE.test(after) && !(char === '_' && WORD.test(before))
    const ends = !SPACE.test(before) && !(char === '_' && WORD.test(after))
    let left = size > 3 ? 0 : size
    const marks = () => [char + char, char].filter(mark => mark.length <= left && mark in open).sort((a, b) => open[b] - open[a])
    for (let mark; ends && ([mark] = marks()) && mark;) {
      add(el(mark.length > 1 ? 'strong' : 'em', {}, end(open[mark])))
      left -= mark.length
    }
    for (const mark of begins ? [char + char, char] : []) {
      if (left < mark.length) continue
      open[mark] = begin(mark)
      left -= mark.length
    }
    add(char.repeat(size > 3 ? size : left))
    return at + size
  }

  for (let at = 0; at < text.length;) {
    SPECIAL.lastIndex = at
    const next = SPECIAL.exec(text)?.index ?? text.length
    add(text.slice(at, next))
    at = next < text.length ? forms[text[next]](next) : next
  }
  return end(0)
}

const codeBlock = (code, language) => el('div', { class: 'code' },
  el('div', { class: 'code-head' }, el('span', {}, language), copyButton(code, { from: node => node.closest('.code').querySelector('code') })),
  el('pre', { tabindex: '0', role: 'region', 'aria-label': [TEXT.chat.code, language].filter(Boolean).join(' ') }, el('code', {}, code)))
