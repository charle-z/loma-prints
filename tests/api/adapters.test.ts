import { posters } from '../../shared/checkout'
import { randomUUID } from 'node:crypto'
import { CheckoutService } from '../../api/checkout'
import type { Order, Payments } from '../../api/ports'
import { Inventory, db } from '../../api/store'
import { setup } from '../../api/seed'
import { Sandbox, credentials, tokenizationKey } from '../../api/payments'
import { input, payment, hashed } from './fixtures'
const provider: jest.Mocked<Payments> = {
  acceptsToken: jest.fn((token: string) => token.startsWith('tok_test_')),
  charge: jest.fn(),
  lookup: jest.fn(),
}
const dbStore = new Inventory(),
  service = new CheckoutService(dbStore, provider)

const print = { id: 'colina', price: 4200000, fee: 200000, shipping: 800000, stock: 1 }
const mockDb = () => jest.spyOn(db, 'send').mockImplementation(async () => ({ Items: [print] }))
const conditional = (name: string) => Object.assign(Error(name), { name })
const conflict = Object.assign(conditional('TransactionCanceledException'), {
  CancellationReasons: [{ Code: 'ConditionalCheckFailed' }],
})
const contention = Object.assign(conditional('TransactionCanceledException'), {
  CancellationReasons: [{ Code: 'None' }, { Code: 'TransactionConflict' }],
})
beforeEach(() => {
  jest.spyOn(console, 'info').mockImplementation(() => {})
  jest.spyOn(console, 'warn').mockImplementation(() => {})
  provider.charge.mockReset()
  provider.lookup.mockReset()
  mockDb()
})
afterEach(() => jest.restoreAllMocks())
it('distinguishes another late lookup from a failed claim', async () => {
  const order: Order = {
    attemptId: 'late',
    product: 'rio',
    amount: 500,
    fingerprint: 'f',
    checks: 17,
    reference: 'r',
    status: 'REVIEW',
    remote: 'original',
    pollLimitReached: true,
    modified: 1,
  }
  const send = mockDb()
  send.mockImplementationOnce(async () => {
    throw conditional('ConditionalCheckFailedException')
  })
  expect(await dbStore.claimReview(order, 70000)).toBe(false)
  send.mockImplementationOnce(async () => {
    throw Error('store down')
  })
  await expect(dbStore.claimReview(order, 70000)).rejects.toThrow('store down')
  expect(await dbStore.claimReview(order, 70000)).toBe(true)
})
it('distinguishes key service failures without logging supplied data', async () => {
  const pem = '-----BEGIN PUBLIC KEY----- YWJj -----END PUBLIC KEY-----'
  const request = jest
    .spyOn(global, 'fetch')
    .mockResolvedValueOnce(Response.json({ data: { publicKey: pem } }))
    .mockRejectedValueOnce(new DOMException('private-marker', 'TimeoutError'))
    .mockResolvedValueOnce(new Response('private-marker', { status: 503 }))
    .mockResolvedValueOnce(Response.json({ data: { publicKey: 'private-marker' } }))
  expect((await tokenizationKey('private-marker')).pem).toBe(pem.replaceAll(' YWJj ', '\nYWJj\n'))
  for (const kind of ['timeout', 'http', 'contract']) {
    await expect(tokenizationKey('private-marker')).rejects.toThrow('Key unavailable')
    expect(console.warn).toHaveBeenLastCalledWith(
      expect.stringContaining('"kind":"' + kind + '"'),
    )
  }
  expect(request).toHaveBeenCalledTimes(4)
  expect(JSON.stringify(jest.mocked(console.warn).mock.calls)).not.toContain('private-marker')
})
it('keeps a body timeout distinct from an invalid key after HTTP 200', async () => {
  const response = new Response()
  jest
    .spyOn(response, 'json')
    .mockRejectedValue(new DOMException('private-marker', 'TimeoutError'))
  jest.spyOn(global, 'fetch').mockResolvedValueOnce(response)
  await expect(tokenizationKey('private-marker')).rejects.toThrow('Key unavailable')
  const [log] = jest.mocked(console.warn).mock.calls[0]
  expect(JSON.parse(log)).toMatchObject({ operation: 'key', http: 200, kind: 'timeout' })
  expect(log).not.toContain('private-marker')
})
it('rejects card numbers in customer data before any reservation', async () => {
  const outcome = await service.pay(randomUUID(), {
    ...input,
    customer: { ...input.customer, address: '4111.1111 1111-1111' },
  })
  expect(outcome).toEqual({ ok: false, error: 'INVALID' })
  expect(provider.charge).not.toHaveBeenCalled()
})
it.each([
  { quoted: 1 },
  { pan: 'test' },
  { token: 'invalid' },
  { customer: {} },
  { installments: 0 },
  { acceptance: '' },
  { product: 'other' },
])('refuses invalid or stale orders %p', async (change) => {
  expect((await service.pay(randomUUID(), { ...input, ...change })).ok).toBe(false)
  expect(provider.charge).not.toHaveBeenCalled()
})
it('rejects a removed item and propagates a store outage', async () => {
  jest.spyOn(dbStore, 'catalog').mockResolvedValueOnce([]).mockRejectedValueOnce(Error('offline'))
  expect(await service.pay(randomUUID(), input)).toMatchObject({ error: 'MISSING' })
  await expect(service.pay(randomUUID(), input)).rejects.toThrow('offline')
})
it('releases only explicit pre-charge refusals, never a lookup or a duplicate reference', async () => {
  const gateway = new Sandbox({ publicKey: 'test', secret: 'test', integrity: 'test' })
  const order: Order = {
    attemptId: 'a',
    product: 'rio',
    status: 'PENDING',
    amount: 500,
    reference: 'r',
    checks: 0,
    fingerprint: 'f',
  }
  const send = jest.spyOn(global, 'fetch')
  const invalid = (messages: object) => ({ error: { type: 'INPUT_VALIDATION_ERROR', messages } })
  const email = { customer_email: ['invalid'] }
  const auth = { error: { type: 'INVALID_ACCESS_TOKEN' } }
  for (const [status, body, failure] of [
    [401, auth, 'refused'],
    [401, {}, 'unconfirmed'],
    [422, invalid({ signature: ['private detail'] }), 'refused'],
    [422, invalid(email), 'refused'],
    [422, invalid({ ...email, reference: ['duplicate'] }), 'unconfirmed'],
    [422, invalid({}), 'unconfirmed'],
    [422, invalid({ customer_email: [] }), 'unconfirmed'],
    [422, { ...invalid(email), data: { id: 'remote' } }, 'unconfirmed'],
    [422, auth, 'unconfirmed'],
  ] as const) {
    send.mockResolvedValueOnce(Response.json(body, { status }))
    expect(await gateway.charge(order, input)).toEqual({ ok: false, error: failure })
  }
  send.mockResolvedValueOnce(Response.json(auth, { status: 401 }))
  expect(await gateway.lookup('remote')).toEqual({ ok: false, error: 'unconfirmed' })
  const warnings = jest.mocked(console.warn).mock.calls.map(([line]) => JSON.parse(line))
  expect(warnings).toEqual(
    [401, 401, 422, 401].map((http, index) => ({
      event: 'gateway_error',
      kind: 'http',
      http,
      operation: index === 3 ? 'lookup' : 'charge',
      ms: expect.any(Number),
    })),
  )
})
it.each([429, 503])(
  'signals a lookup outage on %i without treating it as a refusal',
  async (status) => {
    const gateway = new Sandbox({ publicKey: 'test', secret: 'test', integrity: 'test' })
    const send = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response('private', { status }))
    expect(await gateway.lookup('abc')).toEqual({ ok: false, error: 'unconfirmed' })
    expect(send).toHaveBeenCalledTimes(1)
    const [line] = jest.mocked(console.warn).mock.calls[0] ?? []
    expect(line).toBeDefined()
    expect(JSON.parse(line)).toEqual({
      event: 'gateway_error',
      kind: 'http',
      http: status,
      operation: 'lookup',
      ms: expect.any(Number),
    })
  },
)
it('signs requests, bounds failures, and never automatically retries a charge', async () => {
  expect(() => credentials({})).toThrow()
  const keys = {
    publicKey: 'pub_stagtest_demo',
    secret: 'prv_stagtest_demo',
    integrity: 'stagtest_integrity_demo',
  }
  const gateway = new Sandbox(keys)
  expect(gateway.acceptsToken(input.token)).toBe(true)
  expect(gateway.acceptsToken('tok_prod_example')).toBe(false)
  const o: Order = {
    attemptId: 'k',
    reference: 'r',
    status: 'PENDING',
    product: 'colina',
    amount: 500,
    checks: 0,
    fingerprint: 'f',
  }
  const send = jest
    .spyOn(global, 'fetch')
    .mockResolvedValueOnce(
      Response.json({
        data: {
          id: 'p1',
          status: 'APPROVED',
          currency: 'COP',
          reference: o.reference,
          amount_in_cents: o.amount,
        },
      }),
    )
    .mockResolvedValueOnce(new Response('', { status: 503 }))
    .mockRejectedValueOnce(Error('offline'))
  expect(await gateway.charge(o, { ...input, installments: 3 })).toEqual(payment(o))
  const endpoint = 'https://sandbox.invalid/v1/transactions'
  const headers = { Authorization: 'Bearer ' + keys.secret, 'Content-Type': 'application/json' }
  const [url, request] = send.mock.calls[0]
  expect(url).toBe(endpoint)
  expect(request).toMatchObject({ method: 'POST', headers })
  expect(JSON.parse(String(request?.body))).toEqual({
    reference: o.reference,
    amount_in_cents: o.amount,
    currency: 'COP',
    signature: hashed('r500COP' + keys.integrity),
    acceptance_token: input.acceptance,
    accept_personal_auth: input.personal,
    customer_email: input.customer.email,
    payment_method: { type: 'CARD', token: input.token, installments: 3 },
  })
  expect(await gateway.lookup('abc')).toEqual({ ok: false, error: 'unconfirmed' })
  expect(send.mock.calls[1]).toMatchObject([endpoint + '/abc', { method: 'GET', headers }])
  expect(send.mock.calls[1][1]?.body).toBeUndefined()
  expect(await gateway.charge(o, input)).toEqual({ ok: false, error: 'transport' })
  expect(send).toHaveBeenCalledTimes(3)
  const transport = Object.assign(new TypeError('offline'), {
    cause: Object.assign(new Error(), { code: 'ECONNRESET' }),
  })
  send
    .mockResolvedValueOnce(Response.json({ data: { status: 'APPROVED' } }))
    .mockRejectedValueOnce(conditional('TimeoutError'))
    .mockRejectedValueOnce(transport)
  for (const kind of ['contract', 'timeout', 'transport']) {
    expect(await gateway.lookup('abc')).toEqual({ ok: false, error: kind })
    expect(console.warn).toHaveBeenLastCalledWith(expect.stringContaining(kind))
  }
  expect(console.warn).toHaveBeenLastCalledWith(expect.stringContaining('ECONNRESET'))
  expect(JSON.stringify(jest.mocked(console.warn).mock.calls)).not.toContain(keys.secret)
})

it('reserves the order and customer together before charging and only assigns approved deliveries', async () => {
  const send = mockDb()
  provider.charge.mockImplementationOnce(async (o) => {
    expect(send).toHaveBeenCalledTimes(2)
    const hold = send.mock.calls[1][0].input
    expect(hold).toMatchObject({
      TransactItems: [
        { Put: { Item: { sk: 'payment', status: 'PENDING', reference: o.reference } } },
        { Put: { Item: { sk: 'customer', ...input.customer } } },
        { Update: { Key: { sk: input.product } } },
      ],
    })
    expect(JSON.stringify(hold)).not.toContain(input.token)
    return payment(o)
  })
  const r = await service.pay(randomUUID(), input)
  expect(r).toMatchObject({ value: { status: 'APPROVED' } })
  expect(send.mock.calls[2][0].input).toMatchObject({
    TransactItems: [{ Update: {} }, { Put: { Item: { state: 'ASSIGNED' } } }],
  })
})
it('retries a contested reservation and release without repeating the charge', async () => {
  const send = mockDb()
    .mockImplementationOnce(async () => ({ Items: [print] }))
    .mockImplementationOnce(() => Promise.reject(contention))
    .mockImplementationOnce(async () => ({}))
    .mockImplementationOnce(() => Promise.reject(contention))
  provider.charge.mockImplementationOnce(async (o) => payment(o, 'DECLINED'))
  const result = await service.pay(randomUUID(), input)
  expect(result).toMatchObject({ value: { status: 'DECLINED' } })
  expect(provider.charge).toHaveBeenCalledTimes(1)
  expect(send).toHaveBeenCalledTimes(5)
  expect(send.mock.calls[1][0].input).toEqual(send.mock.calls[2][0].input)
  expect(send.mock.calls[3][0].input).toEqual(send.mock.calls[4][0].input)
})
it('distinguishes a price change during reservation from an exhausted print', async () => {
  mockDb()
    .mockImplementationOnce(async () => ({ Items: [print] }))
    .mockImplementationOnce(() => Promise.reject(conflict))
    .mockImplementationOnce(async () => ({}))
    .mockImplementationOnce(async () => ({ Items: [{ ...print, price: print.price + 10000 }] }))
  expect(await service.pay(randomUUID(), input)).toEqual({ ok: false, error: 'CHANGED' })
  expect(provider.charge).not.toHaveBeenCalled()
})
it('bounds stock retries and never charges without a reservation', async () => {
  const send = mockDb()
    .mockImplementationOnce(async () => ({ Items: [print] }))
    .mockImplementation(() => Promise.reject(contention))
  await expect(service.pay(randomUUID(), input)).rejects.toBe(contention)
  expect(send).toHaveBeenCalledTimes(4)
  expect(provider.charge).not.toHaveBeenCalled()
})
it('returns the original receipt even when the catalog changes and refuses a different intent', async () => {
  const send = mockDb()
  const k = randomUUID()
  provider.charge.mockImplementationOnce(async (o) => payment(o, 'DECLINED'))
  const original = await service.pay(k, input)
  const prior = { ...provider.charge.mock.calls[0][0], status: 'DECLINED' }
  expect(send.mock.calls[2][0].input).toMatchObject({
    TransactItems: [{ Update: {} }, { Update: { Key: { pk: 'prints' } } }],
  })
  send.mockImplementation(async () => ({ Items: [{ ...print, fee: 1 }], Item: prior }))
  expect(await service.pay(k, input)).toEqual(original)
  expect(await service.pay(k, { ...input, installments: 2 })).toEqual({
    ok: false,
    error: 'REUSED',
  })
  expect(provider.charge).toHaveBeenCalledTimes(1)
})
it('distinguishes a lost race from a database outage without making a charge', async () => {
  const send = mockDb()
  for (const [Item, error] of [
    [undefined, 'SOLD_OUT'],
    [{ closed: true }, 'CLOSED'],
  ] as const) {
    send
      .mockImplementationOnce(async () => ({ Items: [print] }))
      .mockImplementationOnce(() => Promise.reject(conflict))
      .mockImplementationOnce(async () => ({ Item }))
    if (!Item) send.mockImplementationOnce(async () => ({ Items: [{ ...print, stock: 0 }] }))
    expect(await service.pay(randomUUID(), input)).toMatchObject({ error })
  }
  send
    .mockImplementationOnce(async () => ({ Items: [print] }))
    .mockImplementationOnce(() => Promise.reject(Error('offline')))
  await expect(service.pay(randomUUID(), input)).rejects.toThrow('offline')
  expect(provider.charge).not.toHaveBeenCalled()
})
it('reconciles the due index by lookup only, preserving a concurrent winner', async () => {
  const o: Order = {
    attemptId: 'k',
    reference: 'r',
    product: 'colina',
    amount: 500,
    status: 'PENDING',
    checks: 1,
    fingerprint: 'f',
    due: 1,
    remote: 'p1',
  }
  const send = mockDb()
    .mockImplementationOnce(async () => ({ Items: [{ pk: 'k', due: Date.now() }] }))
    .mockImplementationOnce(async () => ({ Item: o }))
    .mockImplementationOnce(() => Promise.reject(conflict))
    .mockImplementationOnce(async () => ({ Item: { ...o, status: 'APPROVED' } }))
  provider.lookup.mockResolvedValueOnce({ ok: false, error: 'timeout' })
  await service.reconcile()
  expect(send).toHaveBeenCalledTimes(4)
  expect(provider.lookup).toHaveBeenCalledWith('p1')
  expect(provider.charge).not.toHaveBeenCalled()
})
it('returns only current delivery fields and handles expired data before physical deletion', async () => {
  const expires = Math.floor(Date.now() / 1000) + 60
  const send = mockDb().mockImplementationOnce(async () => ({
    Items: [
      { sk: 'customer', expires, ...input.customer },
      { sk: 'delivery', expires, state: 'ASSIGNED', reference: 'r', product: 'colina' },
    ],
  }))
  expect(await service.fulfillment(randomUUID())).toEqual({
    ok: true,
    value: {
      customerRecorded: true,
      delivery: { reference: 'r', state: 'ASSIGNED', product: 'colina' },
    },
  })
  send.mockImplementationOnce(async () => ({
    Items: [
      { sk: 'payment', expires },
      { sk: 'customer', expires: 1 },
    ],
  }))
  expect(await service.fulfillment(randomUUID())).toMatchObject({ error: 'MISSING' })
})
it('prevents late submissions and propagates a failed check', async () => {
  const send = mockDb()
    .mockImplementationOnce(() => Promise.reject(conditional('ConditionalCheckFailedException')))
    .mockImplementationOnce(async () => ({ Item: { closed: true } }))
  expect(await service.check(randomUUID(), { closeIfMissing: true })).toMatchObject({
    error: 'CLOSED',
  })
  send.mockImplementationOnce(() => Promise.reject(Error('offline')))
  await expect(service.check(randomUUID(), { closeIfMissing: true })).rejects.toThrow('offline')
})
it('never resets stock when seeding an existing table', async () => {
  const send = mockDb()
    .mockImplementationOnce(() => Promise.reject(conditional('ResourceInUseException')))
    .mockImplementationOnce(() => Promise.reject(conditional('ConditionalCheckFailedException')))
  await setup()
  expect(send).toHaveBeenCalledTimes(1 + posters.length)
  for (const [call] of send.mock.calls.slice(1))
    expect(call.input).toMatchObject({ ConditionExpression: 'attribute_not_exists(pk)' })
})
