import type { Checkout, Product, Receipt, Status } from '../shared/checkout'

export type Order = Receipt & {
  attemptId: string
  fingerprint: string
  remote?: string
  due?: number
  checks: number
  pollLimitReached?: boolean
  modified?: number
}
export type Payment = {
  id: string
  status: Exclude<Status, 'REVIEW'>
  reference: string
  currency: string
  amount: number
}
export type Fulfillment = {
  customerRecorded: boolean
  delivery: (Pick<Receipt, 'reference' | 'product'> & { state: string }) | null
}
export type StockEffect = 'assign' | 'release' | 'hold'

export interface Store {
  catalog(): Promise<Product[]>
  fulfillment(attemptId: string): Promise<Result<Fulfillment, 'MISSING'>>
  read(attemptId: string): Promise<Result<Order, 'CLOSED' | 'MISSING'>>
  closeIfMissing(attemptId: string): Promise<void>
  claimReview(order: Order, now: number): Promise<boolean>
  reserve(
    order: Order,
    product: Product,
    customer: Checkout['customer'],
  ): Promise<Result<Order, 'CONFLICT'>>
  save(previous: Order, next: Order, effect: StockEffect): Promise<Order>
  due(now: number): Promise<{ attemptId: string; due: number }[]>
  defer(attemptId: string, due: number): Promise<void>
}
export type PaymentFailure = 'refused' | 'timeout' | 'transport' | 'contract' | 'unconfirmed'
export type PaymentReply = Result<Payment, PaymentFailure>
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
