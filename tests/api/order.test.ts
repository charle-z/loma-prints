import { randomUUID, createHash } from 'node:crypto'
import { GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb'
import { CheckoutService, Order, Payment, Payments } from '../../api/checkout'
import { Inventory, db, TableName } from '../../api/store'
import { setup } from '../../api/seed'
import { Checkout, total, posters } from '../../shared/checkout'
import { application } from '../../api/http'
import http from 'supertest'
import { Sandbox, credentials } from '../../api/payments'
import type { INestApplication } from '@nestjs/common'
const input: Checkout = {
  product: 'colina',
  quoted: 5200000,
  customer: {
    name: 'Persona Demo',
    email: 'demo@example.com',
    address: 'Calle de prueba 123',
    city: 'Cali',
  },
  token: 'tok_test_example',
  acceptance: 'a'.repeat(20),
  personal: 'b'.repeat(25),
  installments: 1,
}
const payment = (o: Order, status: Payment['status'] = 'APPROVED'): Payment => ({
  id: 'p1',
  status,
  currency: 'COP',
  amount_in_cents: o.amount,
  reference: o.reference,
})
const provider: jest.Mocked<Payments> = { charge: jest.fn(), lookup: jest.fn() }
const dbStore = new Inventory(),
  service = new CheckoutService(dbStore, provider)
const hashed = (k: string) => createHash('sha256').update(k).digest('hex')
const record = async (k: string, sk: string) =>
  (await db.send(new GetCommand({ TableName, Key: { pk: hashed(k), sk } }))).Item
const savedOrder = async (k: string) => {
  const o = await dbStore.read(hashed(k))
  if (!o || o === 'CLOSED') throw Error('Expected a reserved order')
  return o
}
const stock = async () => (await dbStore.catalog()).find((p) => p.id === 'colina')!.stock
const reset = async (n: number) =>
  db.send(
    new UpdateCommand({
      TableName,
      Key: { pk: 'prints', sk: 'colina' },
      UpdateExpression: 'SET stock=:stock',
      ExpressionAttributeValues: { ':stock': n },
    }),
  )
let app: INestApplication
jest.setTimeout(30000)
beforeAll(async () => {
  jest.spyOn(console, 'info').mockImplementation(() => {})
  await setup()
  await setup()
  app = await application(service, 'public')
})
beforeEach(async () => {
  provider.charge.mockReset().mockImplementation(async (o) => payment(o))
  provider.lookup.mockReset()
  await reset(1)
})
afterAll(async () => {
  await app?.close()
  db.destroy()
  jest.restoreAllMocks()
})
it('rejects card numbers in customer data before any reservation', async () => {
  const outcome = await service.pay(randomUUID(), {
    ...input,
    customer: { ...input.customer, address: '4111-1111-1111-1111' },
  })
  expect(outcome).toEqual({ ok: false, error: 'INVALID' })
  expect(provider.charge).not.toHaveBeenCalled()
})
it('exposes the catalog without secrets and checks invalid requests', async () => {
  const api = http(app.getHttpServer())
  const res = await api.get('/api/products').expect(200)
  expect(res.body.products).toHaveLength(posters.length)
  expect(total(res.body.products[0])).toBe(5200000)
  expect(res.headers['cache-control']).toBe('no-store')
  await api.post('/api/transactions').send(input).expect(400)
  await api.post('/api/transactions/status').set('Idempotency-Key', randomUUID()).expect(404)
  await api.post('/api/transactions/status').expect(400)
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
it('handles concurrent claims for one unit, including the HTTP contract', async () => {
  const api = http(app.getHttpServer()),
    a = randomUUID(),
    b = randomUUID()
  const submit = (key: string) =>
    api.post('/api/transactions').set('Idempotency-Key', key).send(input)
  const orders = await Promise.all([submit(a), submit(b)])
  expect(orders.map((x) => x.status).sort()).toEqual([202, 409])
  const k = orders[0].status === 202 ? a : b
  const result = await api.post('/api/transactions/status').set('Idempotency-Key', k).expect(200)
  expect(result.body.status).toBe('APPROVED')
  await api
    .post('/api/transactions/status')
    .set('Idempotency-Key', k)
    .send({ closeIfMissing: true })
    .expect(200, result.body)
  expect(Object.keys(result.body).sort()).toEqual(['amount', 'product', 'reference', 'status'])
  expect((await submit(k)).body).toEqual(result.body)
  expect(await record(k, 'delivery')).toMatchObject({ reference: result.body.reference })
  expect(await record(k, 'customer')).toMatchObject(input.customer)
  expect(await service.pay(k, { ...input, installments: 2 })).toMatchObject({ error: 'REUSED' })
  expect(provider.charge).toHaveBeenCalledTimes(1)
  expect(await stock()).toBe(0)
})
it('closes only unused keys and refuses delayed submissions without touching inventory', async () => {
  const api = http(app.getHttpServer())
  const k = randomUUID()
  const path = '/api/transactions/status'
  const status = () => api.post(path).set('Idempotency-Key', k)
  await status().send({ closeIfMissing: 'yes' }).expect(400)
  await status().send({}).expect(404)
  expect(await record(k, 'payment')).toBeUndefined()
  await status().send({ closeIfMissing: true }).expect(409, { code: 'CLOSED' })
  await status().send({}).expect(409, { code: 'CLOSED' })
  await api
    .post('/api/transactions')
    .set('Idempotency-Key', k)
    .send(input)
    .expect(409, { code: 'CLOSED' })
  expect(provider.charge).not.toHaveBeenCalled()
  expect(await stock()).toBe(1)
  expect(await record(k, 'customer')).toBeUndefined()
  expect(await record(k, 'payment')).toMatchObject({ closed: true, expires: expect.any(Number) })
})
it('accepts duplicate requests at most once even with plenty of stock', async () => {
  await reset(10)
  const k = randomUUID()
  await Promise.all(Array.from({ length: 5 }, () => service.pay(k, input)))
  expect(provider.charge).toHaveBeenCalledTimes(1)
  expect(await stock()).toBe(9)
})
it.each(['DECLINED', 'ERROR', 'VOIDED'] as const)(
  'returns a unit exactly once after %s',
  async (s) => {
    const k = randomUUID()
    provider.charge.mockImplementationOnce(async (o) => payment(o, s))
    await service.pay(k, input)
    await service.pay(k, input)
    expect(await record(k, 'delivery')).toBeUndefined()
    expect(await stock()).toBe(1)
  },
)
it.each([null, { currency: 'USD' }, { amount_in_cents: 10 }, { reference: 'wrong' }])(
  'holds uncertain or unrelated responses %p',
  async (diff) => {
    provider.charge.mockImplementationOnce(async (o) =>
      diff ? { ...payment(o), ...diff } : null,
    )
    const k = randomUUID()
    expect(await service.pay(k, input)).toMatchObject({ value: { status: 'REVIEW' } })
    expect(await stock()).toBe(0)
    expect(await record(k, 'delivery')).toBeUndefined()
  },
)
it('recovers after closing the browser and tolerates a duplicate status update', async () => {
  const k = randomUUID()
  provider.charge.mockImplementationOnce(async (o) => payment(o, 'PENDING'))
  await service.pay(k, input)
  const o = await savedOrder(k)
  await service.check(k)
  expect(provider.lookup).not.toHaveBeenCalled()
  const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 10000)
  provider.lookup.mockResolvedValueOnce(null)
  await service.reconcile()
  expect(await dbStore.read(o.pk)).toMatchObject({ status: 'PENDING', checks: 2 })
  clock.mockReturnValue(Date.now() + 10000)
  provider.lookup.mockResolvedValue(payment(o))
  await Promise.all([service.refresh(o.pk), service.refresh(o.pk)])
  expect(await service.check(k)).toMatchObject({ value: { status: 'APPROVED' } })
  expect(await stock()).toBe(0)
  expect(await record(k, 'delivery')).toBeDefined()
  clock.mockRestore()
})
it('expires a lost response to manual review and stops polling', async () => {
  const k = randomUUID()
  provider.charge.mockImplementationOnce(async (o) => payment(o, 'PENDING'))
  await service.pay(k, input)
  const o = await savedOrder(k)
  await db.send(
    new UpdateCommand({
      TableName,
      Key: { pk: o.pk, sk: 'payment' },
      UpdateExpression: 'SET checks=:limit, due=:now',
      ExpressionAttributeValues: { ':limit': 16, ':now': 1 },
    }),
  )
  provider.lookup.mockResolvedValue(null)
  expect(await service.check(k)).toMatchObject({ value: { status: 'REVIEW' } })
})
it('signs requests, bounds failures, and never automatically retries a charge', async () => {
  expect(() => credentials()).toThrow()
  const keys = {
    publicKey: 'pub_stagtest_demo',
    secret: 'prv_stagtest_demo',
    integrity: 'stagtest_integrity_demo',
  }
  const gateway = new Sandbox(keys)
  const o: Order = {
    pk: 'k',
    reference: 'r',
    status: 'PENDING',
    product: 'colina',
    amount: 500,
    checks: 0,
    fingerprint: 'f',
  }
  const send = jest
    .spyOn(global, 'fetch')
    .mockResolvedValueOnce(Response.json({ data: payment(o) }))
    .mockResolvedValueOnce(new Response('', { status: 503 }))
    .mockRejectedValueOnce(Error('offline'))
  expect(await gateway.charge(o, input)).toEqual(payment(o))
  expect(JSON.parse(String(send.mock.calls[0][1]?.body)).signature).toBe(
    hashed('r500COP' + keys.integrity),
  )
  expect(await gateway.lookup('abc')).toBeNull()
  expect(await gateway.charge(o, input)).toBeNull()
  expect(send).toHaveBeenCalledTimes(3)
})
it('conserves every unit after each prefix of a mixed event history', async () => {
  const history = [
    'DECLINED',
    'APPROVED',
    'ERROR',
    'PENDING',
    'APPROVED',
    'VOIDED',
    'REVIEW',
  ] as const
  await reset(6)
  let held = 0,
    sold = 0
  for (const state of history) {
    const id = randomUUID()
    provider.charge.mockImplementationOnce(async (o) =>
      state === 'REVIEW' ? null : payment(o, state),
    )
    const first = await service.pay(id, input)
    expect(first).toMatchObject({ value: { status: state } })
    expect(await service.pay(id, input)).toEqual(first)
    const delivery = await record(id, 'delivery')
    expect(!!delivery).toBe(state === 'APPROVED')
    if (delivery) sold++
    if (state === 'PENDING' || state === 'REVIEW') held++
    const units = await stock()
    expect(units).toBeGreaterThanOrEqual(0)
    expect(units + held + sold).toBe(6)
  }
  expect(provider.charge).toHaveBeenCalledTimes(history.length)
})
