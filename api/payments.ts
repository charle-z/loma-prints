import { createHash } from 'node:crypto'
import { z } from 'zod'
import { baseURL, Checkout } from '../shared/checkout'
import { Payments, Order } from './checkout'
const payment = z.object({
  data: z.object({
    id: z.string().min(1).max(180),
    status: z.enum(['PENDING', 'APPROVED', 'DECLINED', 'VOIDED', 'ERROR']),
    amount_in_cents: z.int(),
    reference: z.string(),
    currency: z.string(),
  }),
})
export function credentials() {
  const {
    PAY_PUBLIC: publicKey = '',
    PAY_PRIVATE: secret = '',
    PAY_INTEGRITY: integrity = '',
  } = process.env
  if (
    !publicKey.startsWith('pub_stagtest_') ||
    !secret.startsWith('prv_stagtest_') ||
    !integrity.startsWith('stagtest_integrity_')
  )
    throw Error('Configure sandbox credentials')
  return { publicKey, secret, integrity }
}
export class Sandbox implements Payments {
  constructor(private keys: ReturnType<typeof credentials>) {}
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
  private async send(suffix: string, body?: object) {
    const start = Date.now()
    try {
      const response = await fetch(baseURL + '/transactions' + suffix, {
        method: body ? 'POST' : 'GET',
        body: body ? JSON.stringify(body) : undefined,
        headers: {
          Authorization: 'Bearer ' + this.keys.secret,
          'Content-Type': 'application/json',
        },
        redirect: 'error',
        signal: AbortSignal.timeout(body ? 11000 : 4500),
      })
      console.info(
        JSON.stringify({ event: 'gateway', ms: Date.now() - start, http: response.status }),
      )
      if (!response.ok) return null
      return payment.parse(await response.json()).data
    } catch (error) {
      const kind =
        error instanceof z.ZodError
          ? 'contract'
          : error instanceof Error && error.name === 'TimeoutError'
            ? 'timeout'
            : 'transport'
      console.warn(
        JSON.stringify({
          event: 'gateway_error',
          kind,
          operation: body ? 'charge' : 'lookup',
          ms: Date.now() - start,
        }),
      )
      return null
    }
  }
}
