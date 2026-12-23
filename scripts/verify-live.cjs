const { readFileSync } = require('node:fs')
const { createHash } = require('node:crypto')
const assert = require('node:assert/strict')
const base = 'https://2ta1ij7mll.execute-api.us-east-1.amazonaws.com'
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const approved = require('./approved-page.json')

function localFiles() {
  const site = 'dist/lambda/site'
  const html = readFileSync(site + '/index.html')
  const paths = html.toString().match(/\/assets\/[\w-]+\.(?:css|js)\b/g) || []
  assert.equal(paths.length, 2)
  return Object.fromEntries([
    ['/', sha(html)],
    ...paths.map((p) => [p, sha(readFileSync(site + p))]),
  ])
}

function verifyHeaders(headers, path) {
  const type = path === '/' ? 'html' : path.endsWith('.js') ? 'javascript' : 'css'
  const expected = {
    'content-type': 'text/' + type + '; charset=utf-8',
    'cache-control': path === '/' ? 'public, max-age=0' : 'public, max-age=31536000, immutable',
    'strict-transport-security': 'max-age=31536000; includeSubDomains',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'cross-origin-opener-policy': 'same-origin',
    'cross-origin-resource-policy': 'same-origin',
    'origin-agent-cluster': '?1',
    'x-frame-options': 'SAMEORIGIN',
    'x-permitted-cross-domain-policies': 'none',
    'x-dns-prefetch-control': 'off',
    'x-download-options': 'noopen',
    'x-xss-protection': '0',
  }
  for (const [name, value] of Object.entries(expected))
    assert(headers.get(name) === value, 'Changed header ' + name + ' on ' + path)
  const csp = headers.get('content-security-policy') || ''
  assert(sha(csp) === approved.csp, 'Changed content security policy on ' + path)
  const transport = [
    'accept-ranges',
    'date',
    'content-length',
    'etag',
    'last-modified',
    'apigw-requestid',
    'connection',
    'keep-alive',
    'transfer-encoding',
    'content-encoding',
  ]
  for (const key of headers.keys())
    assert(
      Object.hasOwn(expected, key) ||
        key === 'content-security-policy' ||
        transport.includes(key),
      'Additional header on ' + path,
    )
}

async function run() {
  const mode = process.argv[2]
  if (mode === '--manifest') return console.log(JSON.stringify(localFiles(), null, 2))
  if (mode !== '--published')
    assert.deepEqual(
      localFiles(),
      approved.files,
      'Review the built page against the approved release',
    )
  if (mode === '--offline') return
  for (const [path, digest] of Object.entries(approved.files)) {
    assert(path === '/' || /^\/assets\/[\w-]+\.(css|js)$/.test(path))
    const response = await fetch(base + path, {
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    })
    assert.equal(response.status, 200, path)
    verifyHeaders(response.headers, path)
    assert(
      sha(Buffer.from(await response.arrayBuffer())) === digest,
      'Changed content on ' + path,
    )
  }
  console.log(
    'Published page, script, stylesheet and security headers match the approved release.',
  )
}
run().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
