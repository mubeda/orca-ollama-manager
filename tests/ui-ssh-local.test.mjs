import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { model } from './fake-ollama.mjs'
import { fakeSsh } from './fake-ssh.mjs'
import { TOKEN, another, named, open, picture, readable, tabThrough, wide } from './panel.mjs'

// The panel, an Ollama that is reached over the stand-in for `ssh`, and a person's SSH configuration.
async function withSsh(t, { hosts, saved = [], ...options } = {}) {
  const far = await another(t, { version: '0.40.25', models: [model('far-model')] })
  const ssh = fakeSsh({ hosts })
  const home = mkdtempSync(join(tmpdir(), 'ollama-manager-home-'))
  mkdirSync(join(home, '.ssh'))
  writeFileSync(join(home, '.ssh', 'config'), 'Host gpu-box workstation\n  User alice\nHost *.example\n')
  const servers = saved.map(({ port = far.port, ...input }) => ({ kind: 'ssh', port: String(port), ...input }))
  const panel = await open(t, { ssh: { program: ssh.program, home }, servers, ...options })
  t.after(() => {
    ssh.remove()
    rmSync(home, { recursive: true, force: true })
  })
  const { page, click, until, row } = panel
  return {
    ...panel, far, ssh, home,
    connections: () => ssh.runs().filter(({ query }) => !query),
    async addSsh() {
      await click('Add server')
      await page.click('[name="kind"][value="ssh"]')
    },
    fields: () => page.$$eval('dialog .field', all => all.filter(node => node.checkVisibility()).map(node => node.dataset.key)),
    focused: () => page.evaluate(() => document.activeElement.name || document.activeElement.innerText),
    choose: async name => {
      await until(() => row(name))
      await page.evaluate(name => [...document.querySelectorAll('.server-main')].find(node => node.querySelector('.server-name').innerText === name).click(), name)
    }
  }
}

test('the form for an SSH server suggests hosts, starts nothing by itself, and saves host, user, SSH port and Ollama port', async t => {
  const { page, box, far, ssh, connections, addSsh, fields, type, value, row, until, waitFor } = await withSsh(t)
  await addSsh()
  assert.deepEqual(await fields(), ['kind', 'host', 'port', 'name'])
  assert.equal(await value('port'), '11434')
  assert.deepEqual(await until(async () => {
    const names = await page.$eval('[name="host"]', node => [...node.list?.options ?? []].map(({ value }) => value))
    return names.length && names
  }), ['gpu-box', 'workstation'])
  await type('host', 'alice@gpu-box:2222')
  await type('port', String(far.port))
  assert.equal(ssh.runs().length, 0)
  await page.keyboard.press('Enter')
  await waitFor('#toasts', /alice@gpu-box:2222 is saved/)
  await until(async () => /Running/.test(await row('gpu-box')))
  const { kind, sshHost, sshUser, sshPort, port } = box.worker.servers.list()[1]
  assert.deepEqual({ kind, sshHost, sshUser, sshPort, port }, { kind: 'ssh', sshHost: 'gpu-box', sshUser: 'alice', sshPort: 2222, port: far.port })
  assert.ok(connections().length)
})

test('what is typed stays when the kind is changed, and only the chosen kind is sent', async t => {
  const { page, box, click, type, value, addSsh, fields, until, waitFor, dialog } = await withSsh(t)
  await addSsh()
  await type('host', 'gpu-box')
  await type('name', 'Box')
  await page.click('[name="kind"][value="address"]')
  assert.deepEqual(await fields(), ['kind', 'address', 'name', 'token'])
  await type('address', 'https://127.0.0.1:1')
  await type('token', TOKEN)
  await page.click('[name="kind"][value="ssh"]')
  assert.deepEqual([await value('host'), await value('name')], ['gpu-box', 'Box'])
  await click('Test connection')
  await waitFor('.result', /\w+/)
  const last = name => box.requests.findLast(request => request.name === name).input
  assert.deepEqual([last('server.test').input.kind, 'token' in last('server.test')], ['ssh', false])
  await page.click('[name="kind"][value="address"]')
  assert.deepEqual([await value('address'), await value('token')], ['https://127.0.0.1:1', TOKEN])
  await click('Save server')
  await until(async () => !await dialog())
  assert.deepEqual([last('server.save').input, last('server.save').token], [{ kind: 'address', address: 'https://127.0.0.1:1', name: 'Box' }, TOKEN])
})

test('a wrong SSH host or port is named beside its field, which gets the focus, and no process starts', async t => {
  const { page, ssh, click, type, addSsh, waitFor, focused } = await withSsh(t)
  await addSsh()
  for (const [field, wrong, reason, right] of [
    ['host', '-oProxyCommand=x', /\w+/, 'gpu-box'], ['host', 'gpu-box;$(id)', /only contain/, 'gpu-box'], ['port', '70000', /1 to 65535/, '11434']
  ]) {
    await type(field, wrong)
    await click('Save server')
    await waitFor(`[data-key="${field}"] .error`, reason)
    assert.equal(await focused(), field)
    await type(field, right)
    assert.equal(await page.$('.error'), null)
  }
  assert.equal(ssh.runs().length, 0)
})

test('an error goes with what it is about, and a form that is being saved keeps its kind', async t => {
  const { page, box, far, click, type, addSsh, waitFor, until, dialog } = await withSsh(t, { saved: [{ host: 'gpu-box' }] })
  await addSsh()
  await type('host', 'alice@gpu-box')
  const refused = async () => {
    await click('Save server')
    await waitFor('[data-key="name"] .error', /already in use/) // the name that was made from the host
  }
  await refused()
  await type('host', 'alice@gpu-box:2222')
  assert.equal(await page.$('.error'), null)
  await refused()
  await page.click('[name="kind"][value="address"]')
  assert.equal(await page.$('.error'), null)
  await page.click('[name="kind"][value="ssh"]')

  await type('name', 'Box')
  await type('host', 'gpu-box')
  await type('port', String(far.port))
  await click('Save server')
  await waitFor('[data-key="host"] .error', /already listed/)
  await type('port', '1')
  assert.equal(await page.$('.error'), null, 'the port makes it another server')
  const answer = Promise.withResolvers()
  box.hold = name => name === 'server.save' && answer.promise
  await click('Save server')
  await until(() => page.$('[name="kind"][value="address"]:disabled'))
  assert.equal(await page.$('[name="kind"][value="ssh"]:disabled'), null)
  answer.resolve()
  await until(async () => !await dialog())
})

test('Test connection over SSH shows the version, or the reason with its command, and saves nothing', async t => {
  const { page, orca, far, click, type, addSsh, waitFor, text } = await withSsh(t, { hosts: { strange: { refuse: 'unknown' } } })
  await addSsh()
  await type('host', 'gpu-box')
  await type('port', String(far.port))
  await click('Test connection')
  await waitFor('.result', /Ollama 0\.40\.25 answers/)
  await type('host', 'strange')
  assert.equal(await page.$('.result p'), null)
  await click('Test connection')
  await waitFor('.result', /does not know the host key of strange/)
  assert.match(await text('.result code'), /^ssh .*strange/)
  await page.evaluate(() => addEventListener('copy', () => { window.copied = getSelection().toString() }))
  await click('Copy', '.result')
  assert.equal(await page.evaluate(() => window.copied), await text('.result code'))
  await waitFor('.result button', /Copied/)
  await waitFor('.result button', /Copy$/)
  assert.equal(orca.data.storage.size, 0)
})

test('a saved SSH server is changed in the same form, which offers no other kind', async t => {
  const { box, far, edit, type, value, fields, click, until, dialog } = await withSsh(t, { saved: [{ host: 'alice@gpu-box:2222', name: 'Box', port: 1 }] })
  await edit('Box')
  assert.deepEqual([await value('host'), await value('port'), await value('name')], ['alice@gpu-box:2222', '1', 'Box'])
  assert.deepEqual(await fields(), ['host', 'port', 'name'])
  await type('port', String(far.port))
  await click('Save server')
  await until(async () => !await dialog())
  assert.equal(box.worker.servers.list()[1].port, far.port)
})

test('Not connected shows the reason and the command, and Connect tries again without losing the focus', async t => {
  const { page, ssh, far, choose, row, waitFor, text, connections, focused, until, sent } = await withSsh(t, {
    hosts: { 'gpu-box': { refuse: 'unknown' } }, saved: [{ host: 'gpu-box' }]
  })
  assert.match(await row('gpu-box'), /Not connected/)
  assert.equal(ssh.runs().length, 0)
  await choose('gpu-box')
  await waitFor('.empty', /gpu-box: Not connected[^]*does not know the host key of gpu-box[^]*Connect/)
  assert.match(await text('.empty code'), /^ssh .*gpu-box/)
  await page.evaluate(() => addEventListener('copy', () => { window.copied = getSelection().toString() }))
  await page.click('.command button')
  assert.equal(await page.evaluate(() => window.copied), await text('.empty code'))
  assert.equal(await text('#said'), 'Copied')

  const { length } = connections()
  const answer = Promise.withResolvers()
  far.behavior['/api/version'] = { until: answer.promise }
  ssh.set({}) // the person has accepted the key
  await page.focus('[data-key="connect"]')
  await page.keyboard.press('Enter')
  await waitFor('.empty', /gpu-box: Connecting…/)
  assert.match(await row('gpu-box'), /Connecting…/)
  assert.equal(await page.$('.empty code'), null)
  assert.equal(await page.evaluate(() => document.activeElement.dataset.key), 'connect')
  await page.keyboard.press('Enter') // does nothing
  answer.resolve()
  await waitFor('.model', /far-model/)
  assert.ok(await page.evaluate(() => document.activeElement.closest('[data-key^="content"]')), await focused())
  assert.deepEqual([connections().length, sent('connect')], [length + 1, 1])
})

test('Copied stays for its time while the page changes, and never brings an old command back', async t => {
  const { page, box, ssh, choose, waitFor, text, click, until } = await withSsh(t, { hosts: { 'gpu-box': { refuse: 'unknown' } }, saved: [{ host: 'gpu-box' }] })
  await choose('gpu-box')
  await waitFor('.empty code', /^ssh gpu-box/)
  await click('Copy')
  await waitFor('.command button', /Copied/)
  await box.worker.servers.save({ id: null, dest: null, input: { kind: 'address', name: 'Other', address: '127.0.0.1:1' } })
  await until(() => page.$$eval('.server', rows => rows.length === 3))
  assert.match(await text('.command button'), /Copied/)
  ssh.set({ hosts: { 'gpu-box': { refuse: 'denied' } } })
  const over = Promise.withResolvers()
  box.hold = name => name === 'state' && over.promise // the page misses that it connects
  await click('Connect')
  await until(() => /accepted no SSH key/.test(box.worker.state.selected().reason))
  box.hold = undefined
  over.resolve('lost')
  await waitFor('.empty', /accepted no SSH key/)
  const shown = await text('.empty code')
  assert.notEqual(shown, 'ssh gpu-box')
  await wait(2100)
  assert.equal(await text('.empty code'), shown)
  assert.match(await text('.command button'), /Copy$/)

  await page.evaluate(() => { document.execCommand = () => false })
  await click('Copy')
  assert.match(await text('#said'), /selected\. Copy it with the keyboard/)
})

test('Connect in the menu of another server selects it, so that its reason and command are seen', async t => {
  const { menu, click, text, waitFor, connections } = await withSsh(t, { hosts: { 'gpu-box': { refuse: 'unknown' } }, saved: [{ host: 'gpu-box' }] })
  assert.deepEqual(await menu('gpu-box'), ['Connect', 'Edit', 'Remove'])
  await click('Connect', '[role="menu"]')
  await waitFor('.empty', /does not know the host key of gpu-box/)
  assert.match(await text('.server:has([aria-current="true"])'), /gpu-box/)
  assert.equal(connections().length, 1)
})

test('the menu of a server closes when it would offer something else', async t => {
  const { page, box, far, at, menu, until, row } = await withSsh(t, { saved: [{ host: 'gpu-box' }] })
  const answer = Promise.withResolvers()
  far.behavior['/api/version'] = { until: answer.promise }
  assert.deepEqual(await menu('gpu-box'), ['Connect', 'Edit', 'Remove'])
  box.worker.state.check(at[0].id)
  await until(async () => /Connecting…/.test(await row('gpu-box')) && !await page.$('.menu'))
  assert.deepEqual(await menu('gpu-box'), ['Edit', 'Remove'])
  answer.resolve()
  await until(async () => /Running/.test(await row('gpu-box')) && !await page.$('.menu'))
  assert.deepEqual(await menu('gpu-box'), ['Check again', 'Edit', 'Remove'])
})

test('where SSH works and Ollama does not run, the panel says what to do on that computer', async t => {
  const { choose, waitFor, text } = await withSsh(t, { saved: [{ host: 'gpu-box', port: 1 }], hosts: { 'gpu-box': { refuse: 'refused' } } })
  await choose('gpu-box')
  await waitFor('.empty', /gpu-box: Not answering[^]*SSH works[^]*Check that Ollama runs on that computer[^]*Try again/)
  assert.doesNotMatch(await text('.empty'), /switched on/)
})

test('the SSH parts fit every width, can be read in both themes, and have names and a visible focus', async t => {
  const long = `gpu-${'x'.repeat(50)}`
  const { page, choose, waitFor, addSsh, click } = await withSsh(t, { hosts: { [long]: { refuse: 'changed' } }, saved: [{ host: `alice@${long}:2222` }] })
  await choose(long)
  await waitFor('.empty', /has changed/)
  const look = async name => {
    for (const width of [280, 320, 700]) {
      await page.setViewport({ width, height: 720 })
      assert.deepEqual(await wide(page), [], `${name}, ${width}`)
    }
    await page.setViewport({ width: 320, height: 720 })
    await readable(page, name)
    await named(page, name)
    await picture(page, name)
  }
  await look('ssh-not-connected')
  await addSsh()
  await page.type('[name="host"]', long)
  await click('Test connection')
  await waitFor('.result', /has changed/)
  await look('ssh-form')
  const seen = await tabThrough(page)
  assert.deepEqual(seen.map(({ name }) => name), ['Save server', 'Close', 'kind', 'host', 'port', 'name', 'Copy', 'Test connection']) // from the button that was pressed
  assert.ok(seen.every(({ ring, inside }) => ring && inside), JSON.stringify(seen))
})
