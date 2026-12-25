// How an answer is shown: its forms of Markdown, and nothing else.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { open, wide } from './panel.mjs'

const MADE = ['h3', 'h4', 'h5', 'h6', 'p', 'br', 'ul', 'ol', 'li', 'blockquote', 'hr', 'em', 'strong', 'code', 'pre', 'a']

async function shown(t, options) {
  const box = await open(t, { reach: ['markdown'], ...options })
  await box.page.evaluate(() => {
    const node = document.createElement('div')
    node.className = 'text'
    node.id = 'shown'
    const main = document.createElement('main') // one of its own, because the next drawing empties that of the panel
    main.style.cssText = 'position: fixed; inset: 0'
    main.append(node)
    document.body.append(main)
    // The elements as a small text form. A code block is told by its language and its code.
    const form = node => node.nodeType === 3 ? node.data
      : node.className === 'code' ? `<pre ${node.querySelector('span').textContent}>${node.querySelector('code').textContent}</>`
        : `<${[node.localName, node.getAttribute('href'), node.getAttribute('start')].filter(Boolean).join(' ')}>${[...node.childNodes].map(form).join('')}</>`
    window.form = text => window.panel.markdown(text).map(form).join('')
    window.put = text => {
      node.replaceChildren()
      for (const child of window.panel.markdown(text)) node.append(child)
    }
  })
  return { ...box, form: text => box.page.evaluate(text => window.form(text), text), put: text => box.page.evaluate(text => window.put(text), text) }
}

test('each form of Markdown is shown', async t => {
  const { form } = await shown(t)
  for (const [text, wanted] of [
    ['# A\n\ntext', '<h3>A</><p>text</>'],
    ['## B ##\n###### C', '<h4>B</><h6>C</>'],
    ['a\nb', '<p>a<br></>b</>'],
    ['- a\n  - b\n- c', '<ul><li>a<ul><li>b</></></><li>c</></>'],
    ['3. a\n4. b', '<ol 3><li>a</><li>b</></>'],
    ['1. a\n\n   more\n\n2. b\n\nend', '<ol><li>a<p>more</></><li>b</></><p>end</>'],
    ['> - a\n> - b', '<blockquote><ul><li>a</><li>b</></></>'],
    ['~~~js\na\n  b\n\nc\n~~~\nd', '<pre js>a\n  b\n\nc</><p>d</>'],
    ['- a\n  ```\n  x\n  ```\n- b', '<ul><li>a<pre >x</></><li>b</></>'],
    ['**a *b* c**', '<p><strong>a <em>b</> c</></>'],
    ['` `` `, ` a` and `  `', '<p><code>``</>, <code> a</> and <code>  </></>'],
    ['- a\n  ```\n  b\n\n    \n\n  c\n  ```', '<ul><li>a<pre >b\n\n  \n\nc</></></>'],
    ['`a * b * c`', '<p><code>a * b * c</></>'],
    ['```\na * b * c\n```', '<pre >a * b * c</>'],
    ['snake_case_name', '<p>snake_case_name</>'],
    ['2 * 3 * 4', '<p>2 * 3 * 4</>'],
    ['\\*a\\*', '<p>*a*</>'],
    ['---', '<hr></>'],
    ['[a **b**](https://e.com/x_(y))', '<p><a https://e.com/x_(y)>a <strong>b</></></>'],
    ['| a | b |', '<p>| a | b |</>'],
    ['[see <https://e.com/a>](https://e.com/b)', '<p>[see <a https://e.com/a>https://e.com/a</>](https://e.com/b)</>'],
    ['```make\nall:\n\techo ok\t#\n```', '<pre make>all:\n\techo ok\t#</>'],
    ['- a\n\t- b\n\n\t  ```\n\t  \tx\n\t  ```', '<ul><li>a<ul><li>b<pre >\tx</></></></></>'],
    ['a\tb', '<p>a    b</>'],
    ['', '']
  ]) assert.equal(await form(text), wanted, text)
})

test('markup and other links are text, also cut at every character', async t => {
  const { page, form, put, box } = await shown(t, { script: 'window.ran = 0' })
  const texts = [
    '<img src=x onerror="ran++"> <script>ran++</script> <b>x</b> `<b>y</b>`\n```\n<script>ran++</script>\n```',
    '[a](javascript:ran++) ![b](data:text/html,x) [c](//example.com) [d](/path) [e](JavaScript:ran++) [f](mailto:a@b) [g](file:///x) [h](orca:x) [i](no address) [j](https:x) [k](https://)'
  ]
  assert.equal(await form(texts[1]), `<p>${texts[1]}</>`)
  const bad = await page.evaluate((texts, made) => {
    const known = { a: ['href', 'title'], ol: ['start'] }
    const found = []
    for (const text of texts) {
      for (let end = 0; end <= text.length; end++) {
        window.put(text.slice(0, end))
        const shown = document.querySelector('#shown')
        for (const node of shown.querySelectorAll('*')) {
          if (node.closest('.code')) continue
          if (!made.includes(node.localName) || node.getAttributeNames().some(name => !known[node.localName]?.includes(name))) found.push([end, node.outerHTML])
        }
        if (shown.querySelector('img, script, b, a')) found.push([end, shown.innerHTML])
      }
    }
    return found
  }, texts, MADE)
  assert.deepEqual(bad, [])
  await put(texts[0])
  assert.match(await page.$eval('#shown', node => node.textContent), /<img src=x onerror="ran\+\+"> <script>/)
  assert.equal(await page.evaluate(() => window.ran), 0)
  assert.deepEqual(box.outside, [])
})

test('an image is a link, with its text or its address', async t => {
  const { form, box } = await shown(t)
  assert.equal(await form('![a cat](https://example.com/cat.png)'), '<p><a https://example.com/cat.png>a cat</></>')
  assert.equal(await form('![](https://example.com/cat.png)'), '<p><a https://example.com/cat.png>https://example.com/cat.png</></>')
  assert.deepEqual(box.outside, [])
})

test('a code block without an end is code until its end arrives', async t => {
  const { form } = await shown(t)
  assert.equal(await form('```\nopen **x**\n# y'), '<pre >open **x**\n# y</>')
  assert.equal(await form('```\nopen **x**\n```\n# y'), '<pre >open **x**</><h3>y</>')
})

test('a link asks Orca, by a click and by Return, and its address can be read before that', async t => {
  const { page, put, click, text, waitFor } = await shown(t)
  await put('See [the *page*](https://example.com/a?b=c).')
  assert.equal(await page.$eval('#shown a', node => node.title), 'https://example.com/a?b=c')
  assert.equal(await page.evaluate(() => window.opened), undefined)
  await page.click('#shown a')
  await page.waitForFunction(() => window.opened?.length === 1)
  await page.focus('#shown a')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => window.opened?.length === 2)
  assert.deepEqual(await page.evaluate(() => window.opened), Array(2).fill('https://example.com/a?b=c'))
  assert.equal(page.url(), 'http://panel.test/')
  await page.evaluate(() => { window.opens = { opened: false } })
  await page.click('#shown a')
  await waitFor('#toasts', /could not be opened/)
})

test('marks that never end and words without an end are drawn and laid out within a second, or within five on a machine of GitHub', async t => {
  const { page } = await shown(t)
  const limit = process.env.GITHUB_ACTIONS ? 5000 : 1000 // they took up to 2.1 seconds for the longest list, most of it the browser's layout
  const all = await page.evaluate(() => ['*', '_', '[', '![', '`', '>', '> ', '- ', '**a', '[a](', '*a* ', '` `` ', '- a\n', '[a](https://e.com) ', '1. ', '#\n', '<https://', '\n', 'w', 'Ä', '永', ['[a](', ' '], ['[a](', '\t'], ['', '~', '`'], ['` ', 'x', '`'], ['- a\n  ```\n  b\n', '\n', '  c\n  ```']].map(unit => {
    const [before, one, after] = Array.isArray(unit) ? unit : ['', unit]
    const text = before + one.repeat(256 * 1024 / new TextEncoder().encode(one).length) + (after ?? '')
    const start = performance.now()
    window.put(text) // with the elements in the page, as an answer has them
    document.querySelector('#shown').getBoundingClientRect() // lays it out
    return [unit, Math.round(performance.now() - start)]
  }))
  for (const [unit, ms] of all) if (ms > 1000) t.diagnostic(`${JSON.stringify(unit)} took ${ms} ms, more than the second of the specification`)
  assert.deepEqual(all.filter(([, ms]) => ms > limit), [])
})

test('only the code block scrolls to the side at 280 pixels, and the keyboard reaches it', async t => {
  const { page, put } = await shown(t, { width: 280 })
  await put(`${'w'.repeat(200)}\n\n- ${'v'.repeat(200)}\n\n\`\`\`\n${'c'.repeat(200)}\n\`\`\`\n\n\`${'d'.repeat(200)}\``)
  assert.deepEqual(await wide(page), [])
  assert.deepEqual(await page.$$eval('#shown, #shown *', nodes => nodes.filter(node => node.scrollWidth > node.clientWidth && getComputedStyle(node).display !== 'inline').map(node => node.localName)), ['pre'])
  await page.focus('#shown pre')
  assert.equal(await page.evaluate(() => document.activeElement.localName), 'pre')
})

test('Copy takes the code of its own block, and says when the browser refuses', async t => {
  const { page, put, waitFor } = await shown(t)
  const same = 'x'.repeat(40)
  await put(`\`\`\`\n${same}A\n\`\`\`\n\n\`\`\`\n${same}B\n\`\`\``)
  await page.click('#shown .code:nth-child(2) button')
  assert.deepEqual(await page.$$eval('#shown .code button', nodes => nodes.map(node => node.innerText)), ['Copy', 'Copied'])
  await put('```js\none()\n```\n\n```py\ntwo()\n  three()\n```')
  await page.evaluate(() => document.addEventListener('copy', () => { window.copiedText = getSelection().toString() }))
  const label = () => page.$$eval('#shown .code button', nodes => nodes.map(node => node.innerText))
  await page.click('#shown .code:nth-child(2) button')
  assert.equal(await page.evaluate(() => window.copiedText), 'two()\n  three()')
  assert.deepEqual(await label(), ['Copy', 'Copied'])
  await page.evaluate(() => { document.execCommand = () => false })
  await page.click('#shown .code:nth-child(1) button')
  await waitFor('#toasts', /text is selected/)
  assert.equal(await page.evaluate(() => getSelection().toString()), 'one()')
  assert.equal((await label())[0], 'Copy')
})
