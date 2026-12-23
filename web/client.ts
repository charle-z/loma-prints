import { CompactEncrypt, importSPKI } from 'jose'
import type { Message } from './es'
import {
  path,
  statuses,
  posters,
  type Checkout,
  type Product,
  type Receipt,
} from '../shared/checkout'
export class ApiError extends Error {
  constructor(readonly code: string) {
    super(code)
  }
}
async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, {
    ...init,
    redirect: 'error',
    credentials: 'omit',
    signal: AbortSignal.timeout(20000),
  })
  if (!r.ok) {
    if (r.status === 429 || r.status >= 500) throw new ApiError('UNAVAILABLE')
    if (r.status === 400 || r.status === 409 || r.status === 404)
      throw new ApiError((await r.json()).code)
    throw Error('UNAVAILABLE')
  }
  return r.json()
}
export type Gateway = { publicKey: string; baseURL: string }
export const catalog = () => json<Gateway & { products: Product[] }>('/api/products')
export async function transact(key: string, body: Checkout | { closeIfMissing?: true } = {}) {
  const receipt = await json<Receipt>(path + ('token' in body ? '' : '/status'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify(body),
  })
  if (
    !statuses.includes(receipt.status) ||
    !Number.isSafeInteger(receipt.amount) ||
    receipt.amount <= 0 ||
    typeof receipt.reference !== 'string' ||
    !receipt.reference.trim() ||
    !posters.some(({ id }) => receipt.product === id) ||
    ('token' in body && (body.product !== receipt.product || body.quoted !== receipt.amount))
  )
    throw Error('INVALID_RECEIPT')
  return receipt
}
type Policy = { acceptance_token: string; permalink: string }
export async function policies({ publicKey, baseURL }: Gateway) {
  const { data } = await json<{
    data: { presigned_acceptance: Policy; presigned_personal_data_auth: Policy }
  }>(baseURL + '/merchants/' + encodeURIComponent(publicKey))
  const items = [data.presigned_acceptance, data.presigned_personal_data_auth]
  for (const p of items)
    if (!p.acceptance_token || new URL(p.permalink).protocol !== 'https:') throw Error('POLICY')
  return items
}
export type Card = {
  number: string
  exp_month: string
  exp_year: string
  cvc: string
  card_holder: string
}
const algorithm = 'RSA-OAEP-256'
export async function preparePayment(gateway: Gateway) {
  const [terms, key] = await Promise.all([
    policies(gateway),
    json<{ pem: string }>('/api/tokenization-key').then(({ pem }) => importSPKI(pem, algorithm)),
  ])
  return { terms, key }
}
export async function tokenize({ publicKey, baseURL }: Gateway, card: Card, key: CryptoKey) {
  const payload = await new CompactEncrypt(new TextEncoder().encode(JSON.stringify(card)))
    .setProtectedHeader({ alg: algorithm, enc: 'A256GCM' })
    .encrypt(key)
  const result = await json<{ data: { id: string } }>(baseURL + '/tokens/cards', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + publicKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ payload }),
  })
  if (typeof result.data?.id !== 'string' || !result.data.id.startsWith('tok_'))
    throw Error('TOKEN')
  return result.data.id
}
export function brand(n: string) {
  const bin = Number(n.slice(0, 4))
  if (/^4/.test(n)) return 'VISA'
  if (/^5[1-5]/.test(n) || (bin >= 2221 && bin <= 2720)) return 'Mastercard'
  if (/^3[47]/.test(n)) return 'Amex'
  if (/^3(?:0[0-5]|095|[689])/.test(n)) return 'Diners Club'
  return ''
}
export function validate(card: Card, now = new Date()): '' | { field: string; message: Message } {
  const digits = card.number
  const network = brand(digits)
  if (network && network !== 'VISA') return { field: 'card', message: 'useTestVisa' }
  const checksum = [...digits].reduce((s, d, i) => {
    const n = Number(d) * (i % 2 ? 1 : 2)
    return s + (n > 9 ? n - 9 : n)
  }, 0)
  if (!network || digits.length !== 16 || checksum % 10 !== 0 || !/^\d+$/.test(digits))
    return { field: 'card', message: 'invalidCard' }
  if (!['4242424242424242', '4111111111111111'].includes(digits))
    return { field: 'card', message: 'useTestVisa' }
  if (
    !/^(0[1-9]|1[0-2])$/.test(card.exp_month) ||
    !/^\d{2}$/.test(card.exp_year) ||
    new Date(2000 + Number(card.exp_year), Number(card.exp_month), 1) <= now
  )
    return { field: 'date', message: 'invalidExpiry' }
  if (!/^\d{3}$/.test(card.cvc)) return { field: 'cvc', message: 'invalidCvc' }
  if (card.card_holder.trim().length < 3) return { field: 'holder', message: 'invalidHolder' }
  return ''
}
