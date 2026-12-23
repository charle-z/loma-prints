import { createHash } from 'node:crypto'
import { z } from 'zod'
import { Checkout } from '../shared/checkout'
import { Payments, Order, PaymentReply, success, fail } from './ports'
export const baseURL = process.env.SANDBOX_URL || 'https://sandbox.invalid/v1'
if (
  !/^https:\/\/api-sandbox\.co\.uat\.[a-z0-9-]+\.dev\/v1$/.test(baseURL) &&
  baseURL !== 'https://sandbox.invalid/v1'
)
  throw Error('Invalid sandbox URL')
const payment = z.object({
  data: z.object({
    id: z.string().min(1).max(180),
    status: z.enum(['PENDING', 'APPROVED', 'DECLINED', 'VOIDED', 'ERROR']),
    amount_in_cents: z.int(),
    reference: z.string(),
    currency: z.string(),
  }),
})
export function credentials(config: Record<string, string | undefined> = process.env) {
  const {
    PAY_PUBLIC: publicKey = '',
    PAY_PRIVATE: secret = '',
    PAY_INTEGRITY: integrity = '',
  } = config
  if (
    !process.env.SANDBOX_URL ||
    !publicKey.startsWith('pub_stagtest_') ||
    !secret.startsWith('prv_stagtest_') ||
    !integrity.startsWith('stagtest_integrity_')
  )
    throw Error('Configure sandbox credentials')
  return { publicKey, secret, integrity }
}
function logGatewayFailure(
  error: unknown,
  operation: 'key' | 'charge' | 'lookup',
  start: number,
  http?: number,
) {
  const kind =
    error instanceof z.ZodError || error instanceof SyntaxError
      ? 'contract'
      : (error instanceof Error || error instanceof DOMException) && error.name === 'TimeoutError'
        ? 'timeout'
        : 'transport'
  console.warn(
    JSON.stringify({
      event: 'gateway_error',
      kind: http === undefined ? kind : http === 200 ? 'contract' : 'http',
      code:
        error instanceof TypeError &&
        error.cause instanceof Error &&
        'code' in error.cause &&
        typeof error.cause.code === 'string' &&
        /^[A-Z_]{2,40}$/.test(error.cause.code)
          ? error.cause.code
          : undefined,
      operation,
      http,
      ms: Date.now() - start,
    }),
  )
  return kind
}
export async function tokenizationKey(publicKey: string) {
  const start = Date.now()
  let http: number | undefined
  try {
    const response = await fetch(baseURL + '/tokens/keys/tokenization', {
      headers: { Authorization: 'Bearer ' + publicKey },
      signal: AbortSignal.timeout(4500),
      redirect: 'error',
    })
    http = response.status
    if (!response.ok) throw Error('Key unavailable')
    const pem = z
      .string()
      .trim()
      .max(2048)
      .parse((await response.json()).data?.publicKey)
    const encoded = pem
      .match(/^-----BEGIN PUBLIC KEY-----([A-Za-z0-9+/=\s]+)-----END PUBLIC KEY-----$/)?.[1]
      .replace(/\s/g, '')
    if (!encoded) throw Error('Invalid public key')
    return { pem: `-----BEGIN PUBLIC KEY-----\n${encoded}\n-----END PUBLIC KEY-----` }
  } catch (error) {
    logGatewayFailure(error, 'key', start, http)
    throw Error('Key unavailable')
  }
}
const invalidFields = z.record(z.string(), z.array(z.string().min(1)).min(1))
const checkoutFields = new Set([
  'customer_email',
  'acceptance_token',
  'accept_personal_auth',
  'payment_method',
  'amount_in_cents',
  'currency',
  'signature',
])
async function rejectedBeforeCharge(response: Response) {
  const { error, data } = await response.json()
  if (data != null) return false
  if (response.status === 401) return error?.type === 'INVALID_ACCESS_TOKEN'
  if (error?.type !== 'INPUT_VALIDATION_ERROR') return false
  const messages = invalidFields.safeParse(error.messages)
  if (!messages.success) return false
  const fields = Object.keys(messages.data)
  return fields.length > 0 && fields.every((field) => checkoutFields.has(field))
}
export class Sandbox implements Payments {
  constructor(private keys: ReturnType<typeof credentials>) {}
  acceptsToken(token: string) {
    return /^tok_(stagtest|test)_[\w-]{4,150}$/.test(token)
  }
  charge(o: Order, input: Checkout) {
    const signature = createHash('sha256')
      .update(o.reference + o.amount + 'COP' + this.keys.integrity)
      .digest('hex')
    return this.send('', {
      acceptance_token: input.acceptance,
      accept_personal_auth: input.personal,
      amount_in_cents: o.amount,
      currency: 'COP',
      reference: o.reference,
      signature,
      customer_email: input.customer.email,
      payment_method: { type: 'CARD', token: input.token, installments: input.installments },
    })
  }
  lookup(id: string) {
    return this.send('/' + encodeURIComponent(id))
  }
  private async send(suffix: string, body?: object): Promise<PaymentReply> {
    const start = Date.now()
    try {
      const response = await fetch(baseURL + '/transactions' + suffix, {
        method: body ? 'POST' : 'GET',
        body: body ? JSON.stringify(body) : undefined,
        headers: {
          Authorization: 'Bearer ' + this.keys.secret,
          'Content-Type': 'application/json',
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(body ? 11000 : 4500),
      })
      console.info(
        JSON.stringify({ event: 'gateway', ms: Date.now() - start, http: response.status }),
      )
      if (!response.ok) {
        if (body && [401, 422].includes(response.status)) {
          return fail((await rejectedBeforeCharge(response)) ? 'refused' : 'unconfirmed')
        }
        await response.body?.cancel()
        return fail('unconfirmed')
      }
      const { amount_in_cents, ...result } = payment.parse(await response.json()).data
      return success({ ...result, amount: amount_in_cents })
    } catch (error) {
      return fail(logGatewayFailure(error, body ? 'charge' : 'lookup', start))
    }
  }
}
