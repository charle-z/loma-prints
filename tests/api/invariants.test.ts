import * as fc from 'fast-check'
import { randomUUID } from 'node:crypto'
import { CheckoutService } from '../../api/checkout'
import { Order, Payment, Store, Payments, success, fail } from '../../api/ports'

const seed: Order = {
  reference: 'local',
  product: 'rio',
  attemptId: 'opaque',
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
  amount: seed.amount,
  currency: 'COP',
}
function fixture(o: Order, answer: Payment | null) {
  const payments: Payments = {
    acceptsToken: jest.fn(),
    charge: jest.fn(),
    lookup: jest.fn(async () => (answer ? success(answer) : fail('timeout'))),
  }
  const store: Store = {
    catalog: jest.fn(),
    fulfillment: jest.fn(),
    reserve: jest.fn(),
    closeIfMissing: jest.fn(),
    claimReview: jest.fn(),
    due: jest.fn(),
    defer: jest.fn(),
    read: async () => success(o),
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
it.each([{ reference: 'different' }, { currency: 'USD' }, { id: 'unknown' }, { amount: 1 }])(
  'checks every field before approving %p',
  async (other) => {
    const { service } = fixture(seed, { ...approved, ...other })
    expect(await service.check(randomUUID())).toMatchObject({ value: { status: 'REVIEW' } })
  },
)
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

it('leaves unstarted work due when the next lookup might time out', async () => {
  const { service, store, payments } = fixture(seed, approved)
  store.due = async () => ['first', 'second'].map((attemptId) => ({ attemptId, due: Date.now() }))
  const time = jest.fn().mockReturnValueOnce(15000).mockReturnValueOnce(7000)
  await service.reconcile(time)
  expect(payments.lookup).toHaveBeenCalledTimes(1)
  expect(store.defer).not.toHaveBeenCalled()
})
it('reconciles the rest of a batch when a read fails and logs only totals', async () => {
  const { service, store, payments } = fixture(seed, approved)
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
  const info = jest.spyOn(console, 'info').mockImplementation(() => {})
  try {
    store.due = async () => ['failed-read', 'next'].map((attemptId) => ({ attemptId, due: 1 }))
    store.defer = jest.fn().mockRejectedValue(new Error('write unavailable'))
    store.read = async (attemptId) => {
      if (attemptId === 'failed-read') throw Error('internal detail')
      return success(seed)
    }
    await service.reconcile()
    expect(payments.lookup).toHaveBeenCalledTimes(1)
    expect(store.save).toHaveBeenCalledWith(
      seed,
      expect.objectContaining({ status: 'APPROVED' }),
      'assign',
    )
    expect(store.defer).toHaveBeenCalledWith('failed-read', 1)
    expect(warn).toHaveBeenCalledWith(
      JSON.stringify({
        event: 'reconcile_attention',
        selected: 2,
        failed: 1,
        notDeferred: 1,
        late: true,
      }),
    )
  } finally {
    warn.mockRestore()
    info.mockRestore()
  }
})
it('distinguishes missing and closed attempts without querying the gateway', async () => {
  const { service, store, payments } = fixture(seed, null)
  store.read = async () => fail('MISSING')
  expect(await service.check(randomUUID())).toEqual({ ok: false, error: 'MISSING' })
  store.read = async () => fail('CLOSED')
  expect(await service.check(randomUUID())).toEqual({ ok: false, error: 'CLOSED' })
  expect(payments.lookup).not.toHaveBeenCalled()
  expect(store.save).not.toHaveBeenCalled()
})
it('accepts a definitive answer on the last scheduled check', async () => {
  const { service } = fixture({ ...seed, checks: 16 }, approved)
  const log = jest.spyOn(console, 'info').mockImplementation(() => {})
  try {
    expect(await service.refresh(seed.attemptId)).toMatchObject({
      ok: true,
      value: {
        status: 'APPROVED',
        checks: 17,
        due: undefined,
      },
    })
  } finally {
    log.mockRestore()
  }
})
it('checks the due time, preserves the remote id on timeout and bounds retries', async () => {
  const clock = jest.spyOn(Date, 'now').mockReturnValue(1000)
  const info = jest.spyOn(console, 'info').mockImplementation(() => {})
  try {
    const { service, store, payments } = fixture({ ...seed, due: 1001 }, null)
    await service.refresh(seed.attemptId)
    expect(payments.lookup).not.toHaveBeenCalled()
    for (const [checks, status, delay] of [
      [0, 'PENDING', 2000],
      [1, 'PENDING', 4000],
      [15, 'PENDING', 60000],
      [16, 'REVIEW', undefined],
    ] as const) {
      store.read = async () => success({ ...seed, checks, due: 1000 })
      expect(await service.refresh(seed.attemptId)).toMatchObject({
        ok: true,
        value: {
          status,
          remote: seed.remote,
          checks: checks + 1,
          due: delay ? 1000 + delay : undefined,
        },
      })
    }
  } finally {
    clock.mockRestore()
    info.mockRestore()
  }
})
it('keeps the first definitive result through delayed, missing and repeated observations', async () => {
  const answers = fc.array(
    fc.constantFrom('PENDING', 'APPROVED', 'DECLINED', 'ERROR', 'VOIDED', 'timeout', 'mismatch'),
    { minLength: 1, maxLength: 30 },
  )
  const log = jest.spyOn(console, 'info').mockImplementation(() => {})
  try {
    await fc.assert(
      fc.asyncProperty(answers, async (sequence) => {
        let current = seed
        const { service, store, payments } = fixture(seed, null)
        store.read = async () => success(current)
        let expected: Order['status'] = 'PENDING'
        let writes = 0
        for (const reply of sequence) {
          if (expected === 'PENDING') {
            writes++
            if (
              reply === 'mismatch' ||
              ((reply === 'PENDING' || reply === 'timeout') && writes === 16)
            )
              expected = 'REVIEW'
            else if (reply !== 'timeout') expected = reply
          }
          payments.lookup = async () =>
            reply === 'timeout'
              ? fail('timeout')
              : reply === 'mismatch'
                ? success({ ...approved, id: 'different' })
                : success({ ...approved, status: reply })
          const result = await service.refresh(seed.attemptId)
          if (!result.ok) throw Error('Lost a reserved payment')
          expect(result.value).toMatchObject({
            status: expected,
            checks: writes + 1,
            remote: seed.remote,
          })
          current = { ...result.value, due: 1 }
        }
        expect(store.save).toHaveBeenCalledTimes(writes)
        expect(payments.charge).not.toHaveBeenCalled()
      }),
      { seed: 42736, numRuns: 250 },
    )
  } finally {
    log.mockRestore()
  }
})
