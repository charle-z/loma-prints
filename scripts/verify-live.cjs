const { readFileSync } = require('node:fs')
const assert = require('node:assert/strict')
const base = 'https://2ta1ij7mll.execute-api.us-east-1.amazonaws.com'
const site = 'dist/lambda/site'
async function match(path) {
  const response = await fetch(base + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
  assert.equal(response.status, 200, path)
  const local = readFileSync(site + (path === '/' ? '/index.html' : path))
  assert(Buffer.from(await response.arrayBuffer()).equals(local), 'Unexpected bytes at ' + path)
  return response.headers
}
async function run() {
  const headers = await match('/')
  const csp = headers.get('content-security-policy') || ''
  for (const rule of [
    "script-src 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'none'",
    "base-uri 'none'",
    "default-src 'none'",
  ]) {
    assert(
      csp
        .split(';')
        .map((d) => d.trim())
        .includes(rule),
      'Policy changed: ' + rule,
    )
  }
  assert(!/unsafe-inline|unsafe-eval/.test(csp))
  assert(headers.has('strict-transport-security'))
  assert.equal(headers.get('x-content-type-options'), 'nosniff')
  assert.equal(headers.get('referrer-policy'), 'no-referrer')
  assert.equal(
    headers.get('permissions-policy'),
    'camera=(), microphone=(), geolocation=(), payment=()',
  )
  const sources =
    readFileSync(site + '/index.html', 'utf8').match(/\/assets\/[\w-]+\.(?:css|js)\b/g) || []
  assert.equal(sources.length, 2)
  for (const path of sources) await match(path)
  console.log('Live page, security headers, script and stylesheet match the local release.')
}
run().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
