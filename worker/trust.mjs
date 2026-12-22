import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import https from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import tls from 'node:tls'
import { IDLE_MS, OllamaError, cancelled } from './ollama.mjs'
import { powershell } from './powershell.mjs'

export const BUNDLES = [
  '/etc/ssl/certs/ca-certificates.crt', '/etc/pki/tls/certs/ca-bundle.crt', '/etc/ssl/ca-bundle.pem', '/etc/ssl/cert.pem'
]

const NO_CHECK = 'This computer’s own certificate check could not be used, so the connection was refused.'
const OTHER_HOST = 'The certificate is for another host name.'
const untrusted = detail => `This computer does not trust the certificate of this server${detail ? ` (${detail})` : ''}.`

const WINDOWS_CHECK = `
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$c=@(foreach($l in @($input)){$l=$l.Trim();if($l){New-Object System.Security.Cryptography.X509Certificates.X509Certificate2(,[Convert]::FromBase64String($l))}})
$h=New-Object System.Security.Cryptography.X509Certificates.X509Chain
$h.ChainPolicy.RevocationMode='NoCheck'
[void]$h.ChainPolicy.ApplicationPolicy.Add((New-Object System.Security.Cryptography.Oid '1.3.6.1.5.5.7.3.1'))
for($i=1;$i -lt $c.Count;$i++){[void]$h.ChainPolicy.ExtraStore.Add($c[$i])}
if($h.Build($c[0])){'OK'}else{($h.ChainStatus|%{$_.Status}) -join ','}
`

const pem = der => `-----BEGIN CERTIFICATE-----\n${der.toString('base64').replace(/.{64}/g, '$&\n')}\n-----END CERTIFICATE-----\n`

// Asks the system whether it trusts a chain (DER, the server's own certificate first).
export function systemVerify({ platform = process.platform, program, timeoutMs = 6000 } = {}) {
  const mac = platform === 'darwin'
  const own = mac ? { program: '/usr/bin/security' } : powershell()
  program ??= [own.program]

  const ask = (args, signal, input) => new Promise(resolve => {
    const [command, ...before] = program
    const child = execFile(command, [...before, ...args], { env: own.env, timeout: timeoutMs, killSignal: 'SIGKILL', windowsHide: true, signal }, (error, output, errors) => {
      if (error?.killed) return resolve('This computer’s own certificate check did not answer in time, so the connection was refused.')
      if (error && typeof error.code !== 'number') return resolve(NO_CHECK)
      const answer = output.trim()
      if (!error && (mac || answer === 'OK')) return resolve(null)
      if (mac) return resolve(untrusted(/CSSMERR_TP_(\w+)/.exec(errors)?.[1]))
      resolve(!error && /^[A-Za-z, ]+$/.test(answer) ? untrusted(answer) : NO_CHECK)
    })
    child.stdin?.on('error', () => {})
    child.stdin?.end(input)
  })

  return async (host, chain, signal) => {
    if (!mac) {
      return ask(['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(WINDOWS_CHECK, 'utf16le').toString('base64')], signal,
        chain.map(der => `${der.toString('base64')}\n`).join(''))
    }
    const folder = await mkdtemp(join(tmpdir(), 'ollama-manager-'))
    try {
      const files = chain.map((_, i) => join(folder, `${i}.pem`))
      await Promise.all(files.map((file, i) => writeFile(file, pem(chain[i]))))
      return await ask(['verify-cert', ...files.flatMap(file => ['-c', file]), '-p', 'ssl', '-s', host, '-L'], signal)
    } finally {
      await rm(folder, { recursive: true, force: true })
    }
  }
}

function chainOf(certificate) {
  const chain = []
  const seen = new Set()
  for (let c = certificate; c?.raw && !seen.has(c.fingerprint256); c = c.issuerCertificate) {
    seen.add(c.fingerprint256)
    chain.push(c.raw)
  }
  return chain
}

async function authorities(bundles) {
  for (const file of bundles) {
    try {
      const text = await readFile(file, 'utf8')
      if (text.includes('-----BEGIN ')) return text
      break
    } catch (error) {
      if (error.code !== 'ENOENT') break
    }
  }
  throw new OllamaError('certificate', NO_CHECK)
}

// The only place of the plugin that opens a TLS socket. The HTTP client gets the socket after this
// computer said that it trusts the server, so nothing of a request can be sent before.
class CheckedAgent extends https.Agent {
  createConnection(options, ready) {
    this.open(options).then(socket => {
      // The request can have been cancelled since the check passed, and then nobody would close this.
      if (!options.cancel?.aborted) return ready(null, socket)
      socket.destroy()
      ready(cancelled())
    }, ready)
  }

  async open({ host, port, servername, cancel }) {
    const { platform, verify, bundles, lookup } = this.options.trust
    const asks = platform === 'darwin' || platform === 'win32'
    const settings = { host, port, servername: servername || undefined, lookup, ALPNProtocols: ['http/1.1'], rejectUnauthorized: !asks }
    if (!asks) settings.ca = await authorities(bundles)
    if (cancel?.aborted) throw cancelled()
    const socket = tls.connect(settings)
    const over = new AbortController()
    let give
    try {
      await new Promise((resolve, reject) => {
        give = reject
        cancel?.addEventListener('abort', give, { once: true })
        socket.on('error', give)
        socket.on('close', give)
        socket.on('secureConnect', () => asks ? check(socket, host, verify, over.signal).then(resolve, reject) : resolve())
      })
      return socket
    } catch (error) {
      socket.destroy()
      throw reason(error, asks ? undefined : socket.authorizationError)
    } finally {
      over.abort() // ends the system's program when nobody waits for it any more
      cancel?.removeEventListener('abort', give)
      socket.off('close', give)
      if (!socket.destroyed) socket.off('error', give)
    }
  }
}

async function check(socket, host, verify, signal) {
  const certificate = socket.getPeerCertificate(true)
  if (tls.checkServerIdentity(host, certificate)) throw new OllamaError('certificate', OTHER_HOST)
  const refusal = await verify(host, chainOf(certificate), signal).catch(() => NO_CHECK)
  if (refusal !== null) throw new OllamaError('certificate', refusal)
}

function reason(error, refused) {
  if (error instanceof OllamaError) return error
  if (error?.code === 'ERR_TLS_CERT_ALTNAME_INVALID') return new OllamaError('certificate', OTHER_HOST)
  if (refused) return new OllamaError('certificate', untrusted(error.message))
  if (error?.code?.startsWith('ERR_SSL_')) return new OllamaError('unreachable', `No https connection could be made with this server (${error.code}).`)
  return error instanceof Error ? error : new OllamaError('lost', 'The connection was closed.')
}

export function createTlsAgent({ platform = process.platform, verify, bundles = BUNDLES, keepAlive = true, lookup } = {}) {
  verify ??= systemVerify({ platform })
  return new CheckedAgent({ keepAlive, maxSockets: 1, maxCachedSessions: 0, timeout: IDLE_MS, trust: { platform, verify, bundles, lookup } })
}
