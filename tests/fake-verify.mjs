// Plays the system's own certificate check. The first argument names a file whose content is the
// answer: ok, refused, hang, or 'ok, but failed' for a program that says OK and then fails. What it
// was asked is added to `<file>.log`.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { text } from 'node:stream/consumers'

const [file, ...args] = process.argv.slice(2)
const mac = args[0] === 'verify-cert'
const certificates = mac
  ? args.flatMap((arg, i) => arg === '-c' ? [readFileSync(args[i + 1], 'utf8')] : [])
  : (await text(process.stdin)).trim().split('\n')
appendFileSync(`${file}.log`, `${JSON.stringify({ host: mac ? args[args.indexOf('-s') + 1] : null, count: certificates.length })}\n`)
writeFileSync(`${file}.runs`, JSON.stringify({ pid: process.pid, folder: mac ? dirname(args[2]) : null }))
const answer = readFileSync(file, 'utf8').trim()
if (answer === 'hang') setInterval(() => {}, 1000)
else if (mac) {
  console.log('---\nCertificate Transparency (CT) status: \u001b[31mnot verified\u001b[0m')
  if (answer === 'ok') process.exit()
  console.error('Cert Verify Result: CSSMERR_TP_NOT_TRUSTED')
  process.exitCode = 1
} else {
  console.log(answer.startsWith('ok') ? 'OK' : 'NotTimeValid, UntrustedRoot')
  if (answer === 'ok, but failed') process.exitCode = 1
}
