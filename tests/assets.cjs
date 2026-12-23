const assert = require('node:assert/strict')
const { readFileSync, readdirSync } = require('node:fs')
const { SSMClient } = require('@aws-sdk/client-ssm')
process.env.SANDBOX_URL = 'https://sandbox.invalid/v1'
const { handler } = require('../dist/api/cloud')
SSMClient.prototype.send = async () => ({
  Parameter: {
    Type: 'SecureString',
    Value: JSON.stringify({
      PAY_PUBLIC: 'pub_stagtest_sample',
      PAY_PRIVATE: 'prv_stagtest_sample',
      PAY_INTEGRITY: 'stagtest_integrity_sample',
    }),
  },
})
async function verify() {
  process.chdir('dist/lambda')
  const files = readdirSync('site', { recursive: true }).filter((f) => /\.(webp|woff2)$/.test(f))
  assert(files.some((x) => x.endsWith('woff2')) && files.some((x) => x.endsWith('webp')))
  for (const name of files) {
    const path = '/' + name.replaceAll('\\', '/')
    const res = await handler(
      {
        version: '2.0',
        rawPath: path,
        routeKey: '$default',
        requestContext: {
          http: { method: 'GET', path, protocol: 'HTTP/1.1', sourceIp: '127.0.0.1' },
        },
        headers: { host: 'example.org' },
      },
      {},
    )
    assert.equal(res.statusCode, 200, path)
    if (path.endsWith('.webp'))
      assert.equal(res.headers['cache-control'], 'public, max-age=86400')
    assert.equal(res.isBase64Encoded, true, path)
    assert(Buffer.from(res.body, 'base64').equals(readFileSync('site' + path)), path)
  }
  console.log('Binary assets verified through the Lambda adapter', files.length)
}
verify().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
