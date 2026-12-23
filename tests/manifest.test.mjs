import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const path = name => fileURLToPath(new URL(`../${name}`, import.meta.url))
const manifest = JSON.parse(readFileSync(path('orca-plugin.json'), 'utf8'))

function sizeOf(name) {
  const data = readFileSync(path(name))
  assert.equal(data.toString('latin1', 1, 4), 'PNG', name)
  return { width: data.readUInt32BE(16), height: data.readUInt32BE(20), bytes: statSync(path(name)).size }
}

test('every file that the manifest names is there', () => {
  for (const name of [manifest.main, manifest.icon, manifest.cover.path, ...manifest.contributes.panels.map(({ entry }) => entry)]) assert.ok(existsSync(path(name)), name)
})

test('the icon and the cover have the sizes that Orca takes', () => {
  const icon = sizeOf(manifest.icon)
  assert.equal(icon.width, icon.height)
  assert.ok(icon.width >= 128 && icon.bytes <= 256 * 1024, JSON.stringify(icon))
  const cover = sizeOf(manifest.cover.path)
  assert.equal(cover.width / cover.height, 1.6)
  assert.ok(cover.width >= 800 && cover.bytes <= 1024 * 1024, JSON.stringify(cover))
  assert.ok(manifest.cover.alt.length > 20)
})

test('the plugin asks for four capabilities and no others', () => {
  assert.deepEqual(manifest.capabilities.map(({ kind }) => kind).sort(), ['notifications:show', 'secrets:own', 'settings:own', 'storage:own'])
})

test('the script that changes what a computer trusts does nothing outside a machine of GitHub', () => {
  for (const more of [{}, { GITHUB_ACTIONS: 'true' }, { RUNNER_ENVIRONMENT: 'github-hosted' }, { GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'self-hosted' }]) {
    const env = { ...process.env, ...more }
    for (const name of ['GITHUB_ACTIONS', 'RUNNER_ENVIRONMENT']) if (!(name in more)) delete env[name]
    // Without PATH it could not run a program either, if it tried to.
    const { status, stdout, stderr } = spawnSync(process.execPath, [path('tests/trust-system.mjs')], { env: { ...env, PATH: '', Path: '' }, encoding: 'utf8', timeout: 60_000 })
    assert.deepEqual([status, stdout], [1, ''])
    assert.match(stderr, /^Nothing was changed\. This script runs only on a machine that GitHub made for one run\.\s*$/)
  }
})

test('the workflow runs on three systems, may only read, and takes no action that can change', () => {
  const text = readFileSync(path('.github/workflows/test.yml'), 'utf8').replaceAll('\r\n', '\n')
  assert.match(text, /^ +os: \[macos-latest, ubuntu-24\.04, windows-latest\]$/m)
  assert.equal(text.match(/^permissions:\n((?: .*\n)+)/m)?.[1], '  contents: read\n')
  assert.equal(text.match(/permissions:/g).length, 1)
  const uses = [...text.matchAll(/uses: (\S+)/g)].map(([, name]) => name)
  assert.ok(uses.length)
  for (const name of uses) assert.match(name, /^[\w-]+\/[\w-]+@[0-9a-f]{40}$/)
  assert.match(text, /^ +runs-on: \$\{\{ matrix\.os \}\}$/m)
  assert.deepEqual([...text.matchAll(/^ +- run: (.+)$/gm)].map(([, command]) => command), ['npm ci', 'npm test', 'node tests/trust-system.mjs'])
  // No other step is left out, and none may fail.
  assert.deepEqual([...text.matchAll(/^[ -]+(?:if|continue-on-error): .+$/gm)].map(([line]) => line.trim()), ["if: runner.os == 'Linux'"])
  assert.match(text, /^ +- name: .+\n +if: runner\.os == 'Linux'\n +run: ssh -V .+$/m)
})
