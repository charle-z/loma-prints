import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
  Checkout,
  Product,
  Receipt,
  Status,
  posters,
  total,
  validShippingText,
  validEmail,
} from '../shared/checkout'

const text = z.string().trim().refine(validShippingText)
const recovery = z.strictObject({ closeIfMissing: z.boolean().optional() })
const consent = z.string().min(16).max(4096)
export const request = z.strictObject({
  product: z.enum(posters.map((p) => p.id)),
  quoted: z.int().positive(),
  customer: z.strictObject({
    email: z.string().trim().refine(validEmail),
    name: text,
    address: text,
    city: text,
  }),
  installments: z.int().min(1).max(36),
  token: z.string().min(1).max(256),
  acceptance: consent,
  personal: consent,
})
export type Order = Receipt & {
  attemptId: string
  fingerprint: string
  remote?: string
  due?: number
  checks: number
}
export type Payment = {
  id: string
  status: Exclude<Status, 'REVIEW'>
  reference: string
  currency: string
  amount: number
}
type Fulfillment = {
  customerRecorded: boolean
  delivery: (Pick<Receipt, 'reference' | 'product'> & { state: string }) | null
}
export type StockEffect = 'assign' | 'release' | 'hold'
function stockEffect(status: Status): StockEffect {
  switch (status) {
    case 'APPROVED':
      return 'assign'
    case 'DECLINED':
    case 'VOIDED':
    case 'ERROR':
      return 'release'
    case 'REVIEW':
    case 'PENDING':
      return 'hold'
  }
}
export interface Store {
  catalog(): Promise<Product[]>
  fulfillment(attemptId: string): Promise<Fulfillment | undefined>
  read(attemptId: string): Promise<Order | 'CLOSED' | undefined>
  closeIfMissing(attemptId: string): Promise<void>
  reserve(o: Order, p: Product, c: Checkout['customer']): Promise<boolean>
  save(o: Order, next: Order, effect: StockEffect): Promise<Order>
  due(now: number): Promise<{ attemptId: string; due: number }[]>
  defer(attemptId: string, due: number): Promise<void>
}
export type PaymentReply = Result<
  Payment,
  'refused' | 'timeout' | 'transport' | 'contract' | 'unconfirmed'
>
export interface Payments {
  acceptsToken(token: string): boolean
  charge(order: Order, input: Checkout): Promise<PaymentReply>
  lookup(id: string): Promise<PaymentReply>
}
export type Failure =
  'INVALID_KEY' | 'INVALID' | 'MISSING' | 'SOLD_OUT' | 'CHANGED' | 'REUSED' | 'CLOSED'
export type Result<T, E = Failure> = { ok: true; value: T } | { ok: false; error: E }
export const success = <T>(value: T) => ({ ok: true as const, value })
export const fail = <E extends string>(error: E) => ({ ok: false as const, error })
async function andThen<T, U>(
  result: Result<T>,
  step: (v: T) => Promise<Result<U>>,
): Promise<Result<U>> {
  return result.ok ? step(result.value) : result
}
const hash = (s: string) => createHash('sha256').update(s).digest('hex')
const receipt = ({ reference, status, amount, product }: Order) =>
  success<Receipt>({ reference, status, amount, product })
const key = (k: unknown) =>
  z.uuidv4().safeParse(k).success ? success(hash(String(k))) : fail('INVALID_KEY')
export class CheckoutService {
  constructor(
    private readonly store: Store,
    private readonly payments: Payments,
  ) {}
  async catalog() {
    const inventory = new Map(
      (await this.store.catalog()).map((product) => [product.id, product]),
    )
    return posters.flatMap(({ id, name, caption }) => {
      const product = inventory.get(id)
      return product ? [{ ...product, name, description: caption }] : []
    })
  }
  private async reserve(attemptId: string, input: Checkout) {
    const fingerprint = hash(JSON.stringify(input))
    const product = (await this.store.catalog()).find((p) => p.id === input.product)
    const existing = async (otherwise: Failure) => {
      const prior = await this.store.read(attemptId)
      if (prior === 'CLOSED') return fail('CLOSED')
      if (!prior) return fail(otherwise)
      return fingerprint === prior.fingerprint
        ? success({ order: prior, created: false })
        : fail('REUSED')
    }
    if (!product) return existing('MISSING')
    if (total(product) !== input.quoted) return existing('CHANGED')
    const order: Order = {
      attemptId,
      product: product.id,
      status: 'PENDING',
      amount: total(product),
      fingerprint,
      checks: 0,
      reference: randomUUID(),
      due: Date.now() + 30000,
    }
    const reserved = await this.store.reserve(order, product, input.customer)
    if (reserved) return success({ order, created: true })
    return existing('SOLD_OUT')
  }
  async pay(k: unknown, data: unknown) {
    return andThen(key(k), async (attemptId) => {
      const parsed = request.safeParse(data)
      if (!parsed.success || !this.payments.acceptsToken(parsed.data.token))
        return fail('INVALID')
      const input = parsed.data
      const held = await this.reserve(attemptId, input)
      return andThen(held, async ({ order, created }) => {
        if (!created) return receipt(order)
        const reply = await this.payments.charge(order, input)
        return receipt(await this.apply(order, reply))
      })
    })
  }
  async fulfillment(k: unknown) {
    return andThen(key(k), async (attemptId) => {
      const info = await this.store.fulfillment(attemptId)
      return info ? success(info) : fail('MISSING')
    })
  }
  async check(k: unknown, options: unknown = {}) {
    return andThen(key(k), async (attemptId) => {
      const request = recovery.safeParse(options)
      if (!request.success) return fail('INVALID')
      if (request.data.closeIfMissing) await this.store.closeIfMissing(attemptId)
      const o = await this.refresh(attemptId)
      if (o === 'CLOSED') return fail('CLOSED')
      return o ? receipt(o) : fail('MISSING')
    })
  }
  async refresh(attemptId: string) {
    const o = await this.store.read(attemptId)
    if (typeof o !== 'object' || o.status !== 'PENDING' || !o.due || o.due > Date.now()) return o
    return this.apply(o, o.remote ? await this.payments.lookup(o.remote) : fail('unconfirmed'))
  }
  private async apply(o: Order, reply: PaymentReply) {
    let status: Status = 'REVIEW'
    let remote = o.remote
    if (!reply.ok) {
      if (remote) status = 'PENDING'
      else if (reply.error === 'refused') status = 'ERROR'
    } else {
      const p = reply.value
      if (
        p.reference === o.reference &&
        p.amount === o.amount &&
        p.currency === 'COP' &&
        (!remote || p.id === remote)
      ) {
        status = p.status
        remote = p.id
      }
    }
    const checks = o.checks + 1
    if (status === 'PENDING' && checks > 16) status = 'REVIEW'
    const due =
      status === 'PENDING' ? Date.now() + Math.min(60000, 1000 * 2 ** checks) : undefined
    const result = await this.store.save(
      o,
      { ...o, status, remote, due, checks },
      stockEffect(status),
    )
    console.info(
      JSON.stringify({ event: 'payment', reference: o.reference, status: result.status, checks }),
    )
    return result
  }
  async reconcile() {
    const now = Date.now()
    const batch = await this.store.due(now)
    if (!batch.length) return
    let failed = 0
    let notDeferred = 0
    for (const { attemptId, due } of batch) {
      try {
        await this.refresh(attemptId)
      } catch {
        failed++
        // A broken order must not occupy the first page on every run.
        try {
          await this.store.defer(attemptId, due)
        } catch {
          notDeferred++
        }
      }
    }
    const late = now - batch[0].due >= 10 * 60 * 1000
    const summary = JSON.stringify({
      event: failed || late ? 'reconcile_attention' : 'reconcile',
      selected: batch.length,
      failed,
      notDeferred,
      late,
    })
    if (failed || late) console.warn(summary)
    else console.info(summary)
  }
}
