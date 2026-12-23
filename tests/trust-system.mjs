// Changes for real what this computer trusts, and looks whether the plugin follows. It runs only on a machine that GitHub
// makes for one run and removes afterwards, and undoes only its last change: GitHub's own program on that machine reports
// to hosts that the same public authority signed, and a job whose end it cannot report is cancelled when its time is up.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import https from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import tls from 'node:tls'
import { createClient } from '../worker/ollama.mjs'
import { BUNDLES, createTlsAgent } from '../worker/trust.mjs'
import { makeAuthority } from './certificates.mjs'

if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted') {
  console.error('Nothing was changed. This script runs only on a machine that GitHub made for one run.')
  process.exit(1)
}

const PUBLIC = 'letsencrypt.org'
const folder = mkdtempSync(join(tmpdir(), 'ollama-manager-trust-'))
const run = (command, ...args) => execFileSync(command, args, { encoding: 'utf8', timeout: 120_000 })
const mark = cert => new X509Certificate(cert).fingerprint.replaceAll(':', '')
// Every one is tried, so that one that fails does not leave the others as they are.
const each = (certs, act) => {
  const errors = certs.flatMap(cert => { try { act(cert); return [] } catch (error) { return [error] } })
  if (errors.length) throw errors[0]
}
// What `restore` undoes. A root is noted before it is changed, so that a change that fails half way is undone, too.
const changed = new Set()
const fileOf = cert => {
  const file = join(folder, `${mark(cert)}.crt`)
  writeFileSync(file, cert)
  return file
}

// How each system is told whom to trust. Each change is read back.
const system = {
  darwin() {
    // Since macOS 15 the right and the first change are refused where nobody can answer a question. Then nothing here can
    // run, and the run says so without failing. Every other error fails, and so does a refusal of a later change.
    const refused = (act, words) => {
      try { act() } catch (error) {
        if (error.code || typeof error.status !== 'number' || !words.test(String(error.stderr))) throw error // a command that did not start, or did not end by itself, is no refusal
        return String(error.stderr).trim().replaceAll('\n', ' ')
      }
    }
    const right = refused(() => run('sudo', 'security', 'authorizationdb', 'write', 'com.apple.trust-settings.admin', 'allow'), /-60005/)
    if (right) console.log(`the right to change trust was not given: ${right}`)
    let first = true
    const set = (cert, result, value, host) => {
      const add = () => run('sudo', 'security', 'add-trusted-cert', '-d', '-r', result, '-p', 'ssl', ...host ? ['-s', host] : [], '-k', '/Library/Keychains/System.keychain', fileOf(cert))
      const no = first && refused(add, /authoriz/i)
      if (!first) add()
      first = false
      if (no) {
        console.log(`::warning title=The trust check did not run::macOS did not let the trust be changed without a person: ${no}`)
        process.exit(0)
      }
      const all = join(folder, 'settings.plist')
      run('security', 'trust-settings-export', '-d', all)
      const text = run('plutil', '-extract', `trustList.${mark(cert)}.trustSettings`, 'xml1', '-o', '-', all)
      assert.match(text, new RegExp(`<key>kSecTrustSettingsResult</key>\\s*<integer>${value}</integer>`))
      if (host) assert.match(text, new RegExp(`<string>${host}</string>`))
    }
    const listed = cert => {
      const all = join(folder, 'settings.plist')
      run('security', 'trust-settings-export', '-d', all)
      return run('plutil', '-convert', 'xml1', '-o', '-', all).includes(`<key>${mark(cert)}</key>`) // the whole list is read, so a failure is no "no"
    }
    return {
      trust: (cert, host) => set(cert, 'trustRoot', 1, host),
      distrust(certs, back) {
        if (back) assert.ok(!certs.some(listed), 'a root has a setting of its own, which could not be put back')
        for (const cert of certs) {
          if (back) changed.add(cert)
          set(cert, 'deny', 3)
        }
      },
      restore: () => each([...changed], cert => {
        run('sudo', 'security', 'remove-trusted-cert', '-d', fileOf(cert))
        assert.ok(!listed(cert))
      })
    }
  },
  linux() {
    const LIST = '/etc/ca-certificates.conf'
    const own = cert => `/usr/local/share/ca-certificates/${mark(cert)}.crt`
    const holds = cert => readFileSync(BUNDLES[0], 'utf8').replace(/\s/g, '').includes(cert.replace(/\s/g, ''))
    const write = text => {
      writeFileSync(join(folder, 'list'), text)
      run('sudo', 'cp', join(folder, 'list'), LIST)
    }
    let found // the list as it was
    const held = new Map()
    return {
      trust(cert) {
        run('sudo', 'cp', fileOf(cert), own(cert))
        run('sudo', 'update-ca-certificates')
        assert.ok(holds(cert))
      },
      distrust(certs, back) {
        const marks = certs.map(mark)
        found ??= readFileSync(LIST, 'utf8')
        if (back) for (const cert of certs) held.set(cert, holds(cert)) // Node's list can have one that this system never had
        write(readFileSync(LIST, 'utf8').split('\n').map(line => /^[^#!\s]/.test(line) && marks.includes(mark(readFileSync(`/usr/share/ca-certificates/${line}`))) ? `!${line}` : line).join('\n'))
        run('sudo', 'rm', '-f', ...certs.map(own))
        run('sudo', 'update-ca-certificates', '--fresh')
        for (const cert of certs) assert.ok(!holds(cert))
      },
      // Only for authorities of the system: one of the test's own is not in the list, its file is gone.
      restore() {
        if (found === undefined) return
        write(found)
        run('sudo', 'update-ca-certificates', '--fresh')
        for (const [cert, before] of held) assert.equal(holds(cert), before)
      }
    }
  },
  win32() {
    // The whole store is read, so a failure is no "no". Older systems print the hash with spaces.
    const has = (store, cert) => run('certutil', '-store', store).replace(/\s/g, '').toLowerCase().includes(mark(cert).toLowerCase())
    const add = (store, cert) => {
      run('certutil', '-f', '-addstore', store, fileOf(cert))
      assert.ok(has(store, cert))
    }
    return {
      trust: cert => add('Root', cert),
      distrust(certs, back) {
        for (const cert of certs) {
          if (back && !has('Disallowed', cert)) changed.add(cert) // one that was there before stays
          add('Disallowed', cert)
        }
      },
      restore: () => each([...changed], cert => {
        run('certutil', '-delstore', 'Disallowed', mark(cert))
        assert.ok(!has('Disallowed', cert))
      }),
      // It stays an authority, but for mail only.
      keepFromServers(cert) {
        const file = join(folder, 'purpose.inf')
        writeFileSync(file, '[Properties]\r\n9 = "{text}1.3.6.1.5.5.7.3.4"\r\n')
        run('certutil', '-f', '-repairstore', 'Root', mark(cert), file)
        const text = run('certutil', '-v', '-store', 'Root', mark(cert))
        const purposes = /ENHKEY_USAGE_PROP_ID[^]*?(?=_PROP_ID|$)/.exec(text)?.[0].match(/1\.3\.6\.1\.5\.5\.7\.3\.\d+/g)
        assert.deepEqual(purposes, ['1.3.6.1.5.5.7.3.4'], text)
      }
    }
  }
}[process.platform]()

// Answers as Ollama, keeps its connections, and counts what arrives after the handshake.
async function serve(authority) {
  const sockets = new Set()
  const server = Object.assign(tls.createServer(authority.issue({ dns: ['gpu-box.test', 'localhost', 'other.test'] }), socket => {
    socket.on('error', () => {})
    socket.on('data', data => {
      server.bytes += data.length
      socket.write('HTTP/1.1 200 OK\r\ncontent-length: 21\r\n\r\n{"version":"0.40.25"}')
    })
  }), { bytes: 0, taken: 0, async end() { await Promise.all([...sockets].map(socket => { socket.destroy(); return once(socket, 'close') })) } })
  server.on('connection', socket => {
    server.taken++
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  server.on('tlsClientError', () => {})
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return server
}

// The names of the test lead to this computer without a change to its list of hosts.
const lookup = (host, options, done) => options.all ? done(null, [{ address: '127.0.0.1', family: 4 }]) : done(null, '127.0.0.1', 4)
function clientOf(server, host = 'gpu-box.test') {
  const agent = createTlsAgent({ lookup })
  return createClient({ base: `https://${host}:${server.address().port}`, token: 'token-of-the-test', agent: () => agent })
}

const say = text => console.log(`ok   ${text}`)
async function accepts(client, text) {
  assert.equal(await client.version(), '0.40.25', text)
  say(text)
}
// The words for a check that said no. One that could not be made refuses with others.
const untrusted = error => {
  assert.match(error.message, /^This computer does not trust the certificate of this server/, error.stack)
  return true
}
async function refuses(client, server, text) {
  const before = server.bytes
  await assert.rejects(client.version(), untrusted, text)
  await server.end()
  assert.equal(server.bytes, before, text)
  say(`${text}, and nothing was sent`)
}

// Another authority stays trusted all the time, so a refusal is not only a check that has stopped working.
const other = makeAuthority()
const beside = await serve(other)
system.trust(other.cert)
const others = () => accepts(clientOf(beside), 'another authority is still accepted')

const first = makeAuthority()
const server = await serve(first)
const client = clientOf(server)
await refuses(client, server, 'an unknown authority is refused')
system.trust(first.cert)
await accepts(client, 'an authority of its own that this computer trusts is accepted')

if (process.platform === 'darwin') {
  const second = makeAuthority()
  const limited = await serve(second)
  system.trust(second.cert, 'localhost')
  await accepts(clientOf(limited, 'localhost'), 'an authority that is trusted for one host is accepted there')
  await refuses(clientOf(limited, 'other.test'), limited, 'an authority that is trusted for one host is refused for another one')
}

const { taken } = server
system.distrust([first.cert])
await accepts(client, 'the open connection goes on')
assert.equal(server.taken, taken)
await server.end()
await refuses(client, server, 'a new connection is refused after the trust was taken away, by the same agent')
assert.equal(server.taken, taken + 1)
await others()

if (system.keepFromServers) {
  const third = makeAuthority()
  const mail = await serve(third)
  system.trust(third.cert)
  await accepts(clientOf(mail), 'an authority without a limit of its purpose is accepted')
  system.keepFromServers(third.cert)
  await refuses(clientOf(mail), mail, 'an authority that is not for servers any more is refused')
  await others()
}

const LIMIT = 30_000 // for each question to the public site: a network that says nothing must not keep its roots from being put back
// With the list that comes with Node, which knows nothing of this computer.
async function chainByNode() {
  const socket = tls.connect({ host: PUBLIC, port: 443, servername: PUBLIC, ca: tls.rootCertificates })
  try {
    await once(socket, 'secureConnect', { signal: AbortSignal.timeout(LIMIT) })
    let last = socket.getPeerCertificate(true)
    while (last.issuerCertificate && last.issuerCertificate !== last) last = last.issuerCertificate
    return last
  } finally {
    socket.destroy()
  }
}
let given = 0 // requests that got a connection. One without it cannot send anything.
const open = () => new Promise((resolve, reject) => {
  const limit = AbortSignal.timeout(LIMIT) // as `cancel`, too: Node holds an abort back while the agent is still connecting
  https.get(`https://${PUBLIC}/`, { agent: createTlsAgent({ keepAlive: false }), signal: limit, cancel: limit }, response => { response.on('error', () => {}).resume(); resolve(response.statusCode) }) // an error without a listener would end the script before `finally`
    .on('socket', () => given++).on('error', reject)
})
const root = await chainByNode()
assert.ok(root.subject.O, 'the root of the public site names its organization')
const roots = tls.rootCertificates.filter(cert => new X509Certificate(cert).subject.split('\n').includes(`O=${root.subject.O}`))
assert.ok(roots.some(cert => new X509Certificate(cert).fingerprint256 === root.fingerprint256))
say(`${PUBLIC} is accepted, with status ${await open()}`)
assert.equal(given, 1)
try {
  system.distrust(roots, true) // all of them, because its certificate can lead to more than one
  await assert.rejects(open(), untrusted)
  assert.equal(given, 1)
  await chainByNode()
  await others()
} catch (error) {
  console.error(error) // here, because a failure of what follows would be the only one that is shown
  throw error
} finally {
  system.restore() // or this machine could not tell GitHub how the job ended
}
say(`${PUBLIC} is refused before anything was sent, after its ${roots.length} roots were marked as not trusted, although Node's own list has them`)
say(`${PUBLIC} is accepted again, with status ${await open()}`)
process.exit(0) // the kept connections would hold it
