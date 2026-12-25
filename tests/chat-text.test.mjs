import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hideThinking, hideToken } from '../worker/chat-text.mjs'

// The same text whole, cut in two after every character, and in single characters.
const cuts = text => [[text], ...[...text].slice(1).map((_, i, all) => [[...text].slice(0, i + 1).join(''), all.slice(i).join('')]), [...text]]

function think(parts) {
  const filter = hideThinking()
  let [text, hidden] = ['', 0]
  for (const part of parts) {
    const now = filter.add(part)
    text += now.text
    hidden += now.hidden
  }
  return { text: text + filter.end(), hidden }
}

function mask(token, parts, seen = () => {}) {
  const filter = hideToken(token)
  let text = ''
  for (const part of parts) seen(text += filter.add(part))
  return text + filter.end()
}

test('thinking text at the start is hidden wherever the parts are cut', () => {
  for (const [text, shown, hidden] of [
    ['<think>hidden</think>visible', 'visible', 6],
    [' \n<think>hidden</think>\n\nvisible', ' \nvisible', 8],
    ['<think></think>visible', 'visible', 0],
    ['<think>a < b </ c </think>x</think>', 'x</think>', 11],
    ['<think>é€😀</think>x', 'x', 9],
    ['In HTML <think>is no mark</think>', 'In HTML <think>is no mark</think>', 0],
    ['<thin', '<thin', 0],
    ['<thinking>x', '<thinking>x', 0],
    ['<think>hidden', '', 6],
    ['<think>hidden</thi', '', 6],
    ['', '', 0]
  ]) for (const parts of cuts(text)) assert.deepEqual(think(parts), { text: shown, hidden }, JSON.stringify(parts))
})

test('white space before the first word is given at once', () => {
  const filter = hideThinking()
  for (let i = 0; i < 3; i++) assert.deepEqual(filter.add(' \n'), { text: ' \n', hidden: 0 })
})

test('a token is masked wherever the parts are cut, and no beginning of it is given before that is known', () => {
  for (const [token, text, shown] of [
    ['secret', 'a secret b', 'a [token] b'],
    ['secret', 'secretsecret', '[token][token]'],
    ['aab', 'aaab', 'a[token]'],
    ['aab', 'aabaab aa', '[token][token] aa'],
    ['secret', 'secre', 'secre'],
    [undefined, 'secret', 'secret']
  ]) for (const parts of cuts(text)) {
    const seen = given => assert.ok(shown.startsWith(given), `${given} is not how ${shown} begins`) // nothing is taken back
    assert.equal(mask(token, parts, seen), shown, JSON.stringify(parts))
  }
})

test('a text that ends at a beginning of the token ends before it', () => {
  for (const parts of cuts('a secre')) {
    const filter = hideToken('secret')
    assert.equal(parts.map(filter.add).join(''), 'a ')
  }
})

test('the marks are found first, also when the token is a part of one', () => {
  const both = (token, parts) => {
    const [thinking, secret] = [hideThinking(), hideToken(token)]
    return parts.map(part => secret.add(thinking.add(part).text)).join('') + secret.add(thinking.end()) + secret.end()
  }
  for (const parts of cuts('<think>hidden</think>visible')) assert.equal(both('think', parts), 'visible')
  for (const parts of cuts('<thin')) assert.equal(both('thin', parts), '<[token]')
})
