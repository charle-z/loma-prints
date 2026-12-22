import { randomUUID } from 'node:crypto'
import { CheckoutService, Order, Payment, Store, Payments } from '../../api/checkout'

const seed: Order = {
  reference: 'local',
  product: 'rio',
  pk: 'opaque',
  amount: 5200000,
  remote: 'bank',
  checks: 1,
  due: 1,
  status: 'PENDING',
  fingerprint: 'intent',
}
const approved: Payment = {
  reference: seed.reference,
  id: 'bank',
  status: 'APPROVED',
  amount_in_cents: seed.amount,
  currency: 'COP',
}
function fixture(o: Order, answer: Payment | null) {
  const payments: Payments = { charge: jest.fn(), lookup: jest.fn(async () => answer) }
  const store: Store = {
    catalog: jest.fn(),
    fulfillment: jest.fn(),
    reserve: jest.fn(),
    closeIfMissing: jest.fn(),
    due: jest.fn(),
    read: async () => o,
    save: jest.fn(async (_, next: Order) => next),
  }
  return { payments, store, service: new CheckoutService(store, payments) }
}
it.each(['APPROVED', 'DECLINED', 'ERROR', 'VOIDED', 'REVIEW'] as const)(
  'never reopens %s after a late result',
  async (status) => {
    const { service, payments, store } = fixture({ ...seed, status }, approved)
    expect(await service.check(randomUUID())).toMatchObject({ value: { status } })
    expect(payments.lookup).not.toHaveBeenCalled()
    expect(store.save).not.toHaveBeenCalled()
  },
)
it.each([
  { reference: 'different' },
  { currency: 'USD' },
  { id: 'unknown' },
  { amount_in_cents: 1 },
])('checks every field before approving %p', async (other) => {
  const { service } = fixture(seed, { ...approved, ...other })
  expect(await service.check(randomUUID())).toMatchObject({ value: { status: 'REVIEW' } })
})
it('never charges while recovering a reservation with no external identifier', async () => {
  const { service, payments } = fixture({ ...seed, remote: undefined }, null)
  expect(await service.check(randomUUID())).toMatchObject({ value: { status: 'REVIEW' } })
  expect(payments.charge).not.toHaveBeenCalled()
  expect(payments.lookup).not.toHaveBeenCalled()
})
it('propagates failure without reserving or charging in the failure branch', async () => {
  const { service, store, payments } = fixture(seed, null)
  expect(await service.pay(randomUUID(), {})).toMatchObject({ error: 'INVALID' })
  expect(store.reserve).not.toHaveBeenCalled()
  expect(payments.charge).not.toHaveBeenCalled()
})
