import { randomUUID } from 'node:crypto'
import { Checkout, Receipt, Status, posters, total } from '../shared/checkout'
import { attemptKey, checkoutInput, hash, recovery } from './inputs'
import {
  Order,
  Payments,
  Store,
  PaymentFailure,
  PaymentReply,
  StockEffect,
  Result,
  Failure,
  success,
  fail,
} from './ports'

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

async function andThen<T, U, E = Failure, F = Failure>(
  result: Result<T, E>,
  step: (value: T) => Result<U, F> | Promise<Result<U, F>>,
): Promise<Result<U, E | F>> {
  return result.ok ? step(result.value) : result
}

function matchPayment(order: Order, reply: PaymentReply) {
  return andThen(reply, (payment) => {
    if (
      payment.reference !== order.reference ||
      payment.amount !== order.amount ||
      payment.currency !== 'COP' ||
      (order.remote && payment.id !== order.remote)
    )
      return fail('mismatch')
    return success(payment)
  })
}

function recover(order: Order, reason: PaymentFailure | 'mismatch'): Status {
  if (reason === 'mismatch') return 'REVIEW'
  if (order.remote) return 'PENDING'
  return reason === 'refused' ? 'ERROR' : 'REVIEW'
}

const receipt = ({ reference, status, amount, product }: Order) =>
  success<Receipt>({ reference, status, amount, product })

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
  private async reserve(
    attemptId: string,
    input: Checkout,
  ): Promise<Result<{ order: Order; created: boolean }>> {
    const fingerprint = hash(JSON.stringify(input))
    const readProduct = async () =>
      (await this.store.catalog()).find((item) => item.id === input.product)
    const product = await readProduct()
    const existing = async (otherwise: 'CHANGED' | 'MISSING' | 'CONFLICT') => {
      const prior = await this.store.read(attemptId)
      if (prior.ok) {
        if (prior.value.fingerprint !== fingerprint) return fail('REUSED')
        return success({ order: prior.value, created: false })
      }
      if (prior.error !== 'MISSING') return prior
      if (otherwise !== 'CONFLICT') return fail(otherwise)
      const current = await readProduct()
      if (!current) return fail('MISSING')
      return fail(current.stock === 0 && total(current) === input.quoted ? 'SOLD_OUT' : 'CHANGED')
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
    if (reserved.ok) return success({ order: reserved.value, created: true })
    return existing('CONFLICT')
  }
  async pay(key: unknown, data: unknown) {
    return andThen(attemptKey(key), async (attemptId) => {
      const parsed = checkoutInput.safeParse(data)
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
  async fulfillment(key: unknown) {
    return andThen(attemptKey(key), (attemptId) => this.store.fulfillment(attemptId))
  }
  async check(key: unknown, options: unknown = {}) {
    return andThen(attemptKey(key), async (attemptId) => {
      const request = recovery.safeParse(options)
      if (!request.success) return fail('INVALID')
      if (request.data.closeIfMissing) await this.store.closeIfMissing(attemptId)
      return andThen(await this.refresh(attemptId, true), receipt)
    })
  }
  async refresh(attemptId: string, allowLateCheck = false) {
    return andThen(await this.store.read(attemptId), async (order) => {
      const now = Date.now()
      if (allowLateCheck && order.status === 'REVIEW' && order.pollLimitReached && order.remote) {
        if (!order.modified || now - order.modified < 60000) return success(order)
        if (!(await this.store.claimReview(order, now))) return this.store.read(attemptId)
      } else if (order.status !== 'PENDING' || !order.due || order.due > now)
        return success(order)
      const reply = order.remote ? await this.payments.lookup(order.remote) : fail('unconfirmed')
      return success(await this.apply(order, reply))
    })
  }
  private async apply(order: Order, reply: PaymentReply) {
    const checked = await matchPayment(order, reply)
    const remote = checked.ok ? checked.value.id : order.remote
    const observed = checked.ok ? checked.value.status : recover(order, checked.error)
    if (order.status === 'REVIEW' && observed === 'PENDING') return order
    const checks = order.checks + 1
    const pollLimitReached = observed === 'PENDING' && checks > 16
    const status = pollLimitReached ? 'REVIEW' : observed
    const due =
      status === 'PENDING' ? Date.now() + Math.min(60000, 1000 * 2 ** checks) : undefined
    const result = await this.saveOutcome(order, {
      ...order,
      status,
      remote,
      due,
      checks,
      pollLimitReached,
    })
    console.info(
      JSON.stringify({
        event: 'payment',
        reference: order.reference,
        status: result.status,
        checks,
      }),
    )
    return result
  }
  private async saveOutcome(previous: Order, next: Order) {
    const save = () => this.store.save(previous, next, stockEffect(next.status))
    if (previous.remote || next.status === 'REVIEW') return save()
    try {
      return await save()
    } catch {
      return save().catch((error: unknown) => {
        console.warn(
          JSON.stringify({
            event: 'reconcile_attention',
            reference: previous.reference,
            reason: 'save',
          }),
        )
        throw error
      })
    }
  }
  async reconcile(remainingMs?: () => number) {
    const now = Date.now()
    const batch = await this.store.due(now)
    if (!batch.length) return
    let failed = 0
    let notDeferred = 0
    let processed = 0
    for (const { attemptId, due } of batch) {
      if (remainingMs && remainingMs() < 8000) break
      processed++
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
      ...(processed < batch.length ? { skipped: batch.length - processed } : {}),
      failed,
      notDeferred,
      late,
    })
    if (failed || late) console.warn(summary)
    else console.info(summary)
  }
}
