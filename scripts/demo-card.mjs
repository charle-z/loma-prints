import { CompactEncrypt, importSPKI } from 'jose'

const [, , mode, site = 'local'] = process.argv
if (!['approve', 'decline'].includes(mode) || !['local', 'aws'].includes(site))
  throw Error('Usage: node scripts/demo-card.mjs approve|decline [local|aws]')
const origin =
  site === 'local'
    ? 'http://127.0.0.1:3137'
    : 'https://2ta1ij7mll.execute-api.us-east-1.amazonaws.com'
const r = await fetch(origin + '/api/tokenization-key', {
  redirect: 'error',
  signal: AbortSignal.timeout(10000),
})
if (!r.ok) throw Error('Key unavailable')
const key = await importSPKI((await r.json()).pem, 'RSA-OAEP-256')
const sample = {
  number: mode === 'approve' ? '4242424242424242' : '4111111111111111',
  exp_month: '12',
  exp_year: '33',
  cvc: '123',
  card_holder: 'Usuario Demo',
}
const message = new CompactEncrypt(new TextEncoder().encode(JSON.stringify(sample)))
console.log(
  await message.setProtectedHeader({ alg: 'RSA-OAEP-256', enc: 'A256GCM' }).encrypt(key),
)
