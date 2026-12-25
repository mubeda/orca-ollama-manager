// Puts the panel's style and scripts into one file, panel/ollama.html, because Orca's browser clients load nothing else.
// With --check it writes nothing and fails when that file is not what the sources give.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const file = name => new URL(`../panel/${name}`, import.meta.url)
const read = name => readFileSync(file(name), 'utf8').replaceAll('\r\n', '\n')
const SCRIPTS = ['core.js', 'servers.js', 'models.js', 'operations.js', 'local.js', 'markdown.js', 'chat.js', 'start.js']

const style = read('style.css').replace(/<\/style/gi, '<\\/style')
const script = SCRIPTS.filter(name => existsSync(file(name))).map(read).join('\n').replace(/<\/script/gi, '<\\/script')
const page = read('index.html')
  .replace('<!-- style -->', () => `<style>\n${style}</style>`)
  .replace('<!-- script -->', () => `<script type="module">\n${script}</script>`)

if (!process.argv.includes('--check')) writeFileSync(file('ollama.html'), page)
else if (!existsSync(file('ollama.html')) || read('ollama.html') !== page) {
  console.error('panel/ollama.html is not up to date. Run: node tools/build.mjs')
  process.exit(1)
}
