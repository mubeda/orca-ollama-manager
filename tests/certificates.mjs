// Certificates for the tests, made with `openssl` when they run. Nothing here is trusted anywhere.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { isIP } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

function openssl(args, cwd) {
  try {
    return execFileSync('openssl', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000 })
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('These tests need the program "openssl" in PATH.')
    throw new Error(`openssl ${args[0]} failed: ${error.stderr}`)
  }
}

function make({ subject, names, ca = false, issuer }) {
  const folder = mkdtempSync(join(tmpdir(), 'ollama-manager-cert-'))
  try {
    const write = (name, text) => writeFileSync(join(folder, name), text)
    write('ext', [
      '[req]', 'distinguished_name = dn', 'prompt = no', '[dn]', `CN = ${subject}`, '[ext]',
      `basicConstraints = critical,CA:${ca ? 'TRUE' : 'FALSE'}`,
      ca ? 'keyUsage = critical,keyCertSign,cRLSign' : 'extendedKeyUsage = serverAuth',
      ...names ? [`subjectAltName = ${names.map(name => `${isIP(name) ? 'IP' : 'DNS'}:${name}`).join(',')}`] : []
    ].join('\n'))
    openssl(['ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', 'key.pem'], folder)
    openssl(['req', '-new', '-key', 'key.pem', '-out', 'request.pem', '-config', 'ext'], folder)
    const signer = issuer ? ['-CA', 'ca.pem', '-CAkey', 'ca-key.pem', '-set_serial', String(Date.now())] : ['-signkey', 'key.pem']
    if (issuer) { write('ca.pem', issuer.cert); write('ca-key.pem', issuer.key) }
    openssl(['x509', '-req', '-in', 'request.pem', '-days', '30', '-sha256', '-extfile', 'ext', '-extensions', 'ext', '-out', 'cert.pem', ...signer], folder)
    return { key: readFileSync(join(folder, 'key.pem'), 'utf8'), cert: readFileSync(join(folder, 'cert.pem'), 'utf8') }
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

export const selfSigned = (...names) => make({ subject: 'Ollama Manager self-signed', names })

let authorities = 0

export function makeAuthority() {
  const authority = make({ subject: `Ollama Manager test authority ${++authorities}`, ca: true })
  return {
    cert: authority.cert,
    issue({ dns = [], ip = [] }) {
      const { key, cert } = make({ subject: 'Ollama Manager test server', names: [dns, ip].flat(), issuer: authority })
      return { key, cert: cert + authority.cert }
    }
  }
}
