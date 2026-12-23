import { path, Checkout, Product, Receipt } from '../shared/checkout'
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
    if (r.status === 400 || r.status === 409 || r.status === 404)
      throw new ApiError((await r.json()).code)
    throw Error('UNAVAILABLE')
  }
  return r.json()
}
export type Gateway = { publicKey: string; baseURL: string }
export const catalog = () => json<Gateway & { products: Product[] }>('/api/products')
export const transact = (key: string, body: Checkout | { closeIfMissing?: true } = {}) =>
  json<Receipt>(path + ('token' in body ? '' : '/status'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify(body),
  })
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
export async function tokenize({ publicKey, baseURL }: Gateway, card: Card) {
  const result = await json<{ data: { id: string } }>(baseURL + '/tokens/cards', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + publicKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(card),
  })
  if (!result.data.id) throw Error('TOKEN')
  return result.data.id
}
export function brand(n: string) {
  const bin = Number(n.slice(0, 4))
  if (/^4/.test(n)) return 'VISA'
  if (/^5[1-5]/.test(n) || (bin >= 2221 && bin <= 2720)) return 'Mastercard'
  return ''
}
export function validate(card: Card, now = new Date()) {
  const digits = card.number
  const checksum = [...digits].reduce((s, d, i) => {
    const n = Number(d) * (i % 2 ? 1 : 2)
    return s + (n > 9 ? n - 9 : n)
  }, 0)
  if (!brand(digits) || digits.length !== 16 || checksum % 10 !== 0 || !/^\d+$/.test(digits))
    return { field: 'card', message: 'Revisa el número de la tarjeta.' }
  if (!['4242424242424242', '4111111111111111'].includes(digits))
    return { field: 'card', message: 'Para probar el pago, usa una de las dos Visa de ejemplo.' }
  if (
    !/^(0[1-9]|1[0-2])$/.test(card.exp_month) ||
    !/^\d{2}$/.test(card.exp_year) ||
    new Date(2000 + Number(card.exp_year), Number(card.exp_month), 1) <= now
  )
    return { field: 'date', message: 'Revisa la fecha de vencimiento.' }
  if (!/^\d{3}$/.test(card.cvc))
    return { field: 'cvc', message: 'El código de seguridad tiene tres dígitos.' }
  if (card.card_holder.trim().length < 3)
    return { field: 'holder', message: 'Escribe el nombre del titular.' }
  return ''
}
