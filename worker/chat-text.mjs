// Filters for a text that arrives in parts. Each gives at once what is certain, and holds back no more than an end that can
// still become what it looks for.
import { MASK } from './ollama.mjs'

const OPEN = '<think>'
const CLOSE = '</think>'

// The length of the longest end of `text` that begins `mark` without being all of it.
function begun(text, mark) {
  let size = Math.min(text.length, mark.length - 1)
  while (size && !mark.startsWith(text.slice(-size))) size--
  return size
}

// Takes out what a model writes between the marks at the start of its answer. Later marks are text of the answer.
export function hideThinking() {
  let place = 'before' // the first word, then 'inside' the marks, 'behind' them, and in the 'text'
  let held = ''
  return {
    add(part) {
      let rest = held + part
      let text = ''
      let hidden = 0 // bytes
      const hide = size => {
        hidden += Buffer.byteLength(rest.slice(0, size))
        rest = rest.slice(size)
      }
      held = ''
      if (place === 'before') {
        const word = rest.trimStart()
        text = rest.slice(0, rest.length - word.length)
        rest = word
        if (rest.startsWith(OPEN)) {
          place = 'inside'
          rest = rest.slice(OPEN.length)
        } else if (OPEN.startsWith(rest)) {
          held = rest
          return { text, hidden }
        } else place = 'text'
      }
      if (place === 'inside') {
        const end = rest.indexOf(CLOSE)
        if (end < 0) {
          hide(rest.length - begun(rest, CLOSE))
          held = rest
          return { text, hidden }
        }
        hide(end)
        rest = rest.slice(CLOSE.length)
        place = 'behind'
      }
      if (place === 'behind') {
        hide(rest.length - rest.trimStart().length)
        if (rest) place = 'text'
      }
      return { text: text + rest, hidden }
    },
    end: () => place === 'before' ? held : ''
  }
}

// Writes the mask in place of a token.
export function hideToken(token) {
  let held = ''
  return {
    add(part) {
      if (!token) return part
      const parts = (held + part).split(token)
      const last = parts.pop()
      const sure = last.length - begun(last, token)
      held = last.slice(sure)
      return [...parts, last.slice(0, sure)].join(MASK)
    },
    end: () => held
  }
}
