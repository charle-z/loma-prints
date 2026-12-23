import { randomUUID } from 'node:crypto'
import { GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb'
import { CheckoutService } from '../../api/checkout'
import type { Order, Payments } from '../../api/ports'
import { Sandbox, tokenizationKey } from '../../api/payments'
import { Inventory, db, TableName } from '../../api/store'
import { setup } from '../../api/seed'
import { total, posters } from '../../shared/checkout'
import { application } from '../../api/http'
import http from 'supertest'
import type { INestApplication } from '@nestjs/common'
import { input, payment, hashed } from './fixtures'
const provider: jest.Mocked<Payments> = {
  acceptsToken: jest.fn((token: string) => token.startsWith('tok_test_')),
  charge: jest.fn(),
  lookup: jest.fn(),
}
const dbStore = new Inventory(),
  service = new CheckoutService(dbStore, provider)
const record = async (k: string, sk: string) =>
  (await db.send(new GetCommand({ TableName, Key: { pk: hashed(k), sk } }))).Item
const savedOrder = async (k: string) => {
  const o = await dbStore.read(hashed(k))
  if (!o.ok) throw Error('Expected a reserved order')
  return o.value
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
const readKey = jest.fn(tokenizationKey)
jest.setTimeout(30000)
beforeAll(async () => {
  jest.spyOn(console, 'info').mockImplementation(() => {})
  await setup()
  await setup()
  app = await application(service, {
    publicKey: 'public',
    baseURL: 'https://sandbox.invalid/v1',
    tokenizationKey: readKey,
  })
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
it('serves only the public encryption key from the configured sandbox', async () => {
  const api = http(app.getHttpServer())
  const fetchKey = jest.spyOn(globalThis, 'fetch')
  try {
    const pem = '-----BEGIN PUBLIC KEY-----\nYWJj\n-----END PUBLIC KEY-----'
    const spaced = pem.replaceAll('\n', ' ')
    fetchKey.mockResolvedValueOnce(
      Response.json({ data: { publicKey: spaced, extra: 'ignored' } }),
    )
    const res = await api.get('/api/tokenization-key').expect(200, { pem })
    expect(readKey).toHaveBeenCalledWith('public')
    expect(res.headers['cache-control']).toBe('no-store')
    expect(fetchKey).toHaveBeenCalledWith(
      'https://sandbox.invalid/v1/tokens/keys/tokenization',
      expect.objectContaining({ headers: { Authorization: 'Bearer public' }, redirect: 'error' }),
    )
    fetchKey
      .mockResolvedValueOnce(Response.json({ data: { publicKey: 'invalid' } }))
      .mockResolvedValueOnce(new Response('unavailable', { status: 503 }))
    for (let i = 0; i < 2; i++)
      await api.get('/api/tokenization-key').expect(502, { code: 'KEY_UNAVAILABLE' })
    expect(provider.charge).not.toHaveBeenCalled()
  } finally {
    fetchKey.mockRestore()
  }
})
it('exposes the catalog without secrets and checks invalid requests', async () => {
  const api = http(app.getHttpServer())
  const res = await api.get('/api/products').expect(200)
  expect(res.body.products).toHaveLength(posters.length)
  for (const { id, name, caption } of posters) {
    expect(res.body.products).toContainEqual(
      expect.objectContaining({ id, name, description: caption }),
    )
  }
  expect(total(res.body.products[0])).toBe(5200000)
  expect(res.headers['cache-control']).toBe('no-store')
  await api.post('/api/transactions').send(input).expect(400, { code: 'INVALID_KEY' })
  await api
    .post('/api/transactions')
    .set('Idempotency-Key', randomUUID())
    .send({ ...input, customer: { ...input.customer, city: 'A' } })
    .expect(400, { code: 'INVALID' })
  expect(provider.charge).not.toHaveBeenCalled()
  await api.post('/api/transactions/status').set('Idempotency-Key', randomUUID()).expect(404)
  await api.post('/api/transactions/status').expect(400)
  await api.get('/api/fulfillment').expect(400)
  await api.get('/api/fulfillment').set('Idempotency-Key', randomUUID()).expect(404)
})
it('handles concurrent claims for one unit, including the HTTP contract', async () => {
  const api = http(app.getHttpServer()),
    a = randomUUID(),
    b = randomUUID()
  const submit = (key: string) =>
    api.post('/api/transactions').set('Idempotency-Key', key).send(input)
  const orders = await Promise.all([submit(a), submit(b)])
  expect(orders.map((x) => x.status).sort()).toEqual([200, 409])
  const k = orders[0].status === 200 ? a : b
  const result = await api.post('/api/transactions/status').set('Idempotency-Key', k).expect(200)
  expect(result.body.status).toBe('APPROVED')
  await api
    .post('/api/transactions/status')
    .set('Idempotency-Key', k)
    .send({ closeIfMissing: true })
    .expect(200, result.body)
  expect(Object.keys(result.body).sort()).toEqual(['amount', 'product', 'reference', 'status'])
  expect((await submit(k)).body).toEqual(result.body)
  await api
    .get('/api/fulfillment')
    .set('Idempotency-Key', k)
    .expect(200, {
      customerRecorded: true,
      delivery: { reference: result.body.reference, product: 'colina', state: 'ASSIGNED' },
    })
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
  await api.get('/api/fulfillment').set('Idempotency-Key', k).expect(404, { code: 'MISSING' })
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
it('keeps duplicate confirmations open while the winner is charging', async () => {
  await reset(10)
  const k = randomUUID()
  provider.charge.mockImplementationOnce(async (o) => {
    const duplicates = await Promise.all(Array.from({ length: 4 }, () => service.pay(k, input)))
    for (const result of duplicates)
      expect(result).toMatchObject({ value: { reference: o.reference, status: 'PENDING' } })
    await http(app.getHttpServer())
      .post('/api/transactions')
      .set('Idempotency-Key', k)
      .send({ ...input, quoted: input.quoted + 1 })
      .expect(409, { code: 'REUSED' })
    expect(await savedOrder(k)).toMatchObject({ checks: 0, status: 'PENDING' })
    expect(await record(k, 'delivery')).toBeUndefined()
    return payment(o)
  })
  expect(await service.pay(k, input)).toMatchObject({ value: { status: 'APPROVED' } })
  expect(provider.charge).toHaveBeenCalledTimes(1)
  expect(provider.lookup).not.toHaveBeenCalled()
  expect(await record(k, 'delivery')).toBeDefined()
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
it.each([
  [401, { type: 'INVALID_ACCESS_TOKEN' }, 'ERROR', 1],
  [422, { type: 'INPUT_VALIDATION_ERROR', messages: { signature: ['invalid'] } }, 'ERROR', 1],
  [
    422,
    { type: 'INPUT_VALIDATION_ERROR', messages: { customer_email: ['invalid'] } },
    'ERROR',
    1,
  ],
  [422, { type: 'INPUT_VALIDATION_ERROR', messages: { reference: ['duplicate'] } }, 'REVIEW', 0],
] as const)('settles %i %j once, even on replay', async (status, error, expected, remaining) => {
  const transport = jest
    .spyOn(global, 'fetch')
    .mockResolvedValueOnce(Response.json({ error }, { status }))
  try {
    const sandbox = new Sandbox({ publicKey: 'test', secret: 'test', integrity: 'test' })
    const checkout = new CheckoutService(dbStore, sandbox)
    const key = randomUUID()
    const first = await checkout.pay(key, input)
    expect(first).toMatchObject({ value: { status: expected } })
    expect(await checkout.pay(key, input)).toEqual(first)
    expect(transport).toHaveBeenCalledTimes(1)
    expect(await stock()).toBe(remaining)
    expect(await record(key, 'delivery')).toBeUndefined()
    expect(await record(key, 'payment')).not.toHaveProperty('attemptId')
  } finally {
    transport.mockRestore()
  }
})
it.each([null, { currency: 'USD' }, { amount: 10 }, { reference: 'wrong' }])(
  'holds uncertain or unrelated responses %p',
  async (diff) => {
    provider.charge.mockImplementationOnce(async (o) =>
      diff ? payment(o, 'APPROVED', diff) : { ok: false, error: 'timeout' },
    )
    const k = randomUUID()
    expect(await service.pay(k, input)).toMatchObject({ value: { status: 'REVIEW' } })
    expect(await stock()).toBe(0)
    expect(await record(k, 'delivery')).toBeUndefined()
  },
)
it('defers a full page of failed reads so the next payment can advance', async () => {
  await reset(11)
  const orders: Order[] = []
  provider.charge.mockImplementation(async (o) => payment(o, 'PENDING'))
  for (let i = 0; i < 11; i++) {
    const k = randomUUID()
    await service.pay(k, input)
    const order = await savedOrder(k)
    orders.push(order)
    await db.send(
      new UpdateCommand({
        TableName,
        Key: { pk: order.attemptId, sk: 'payment' },
        UpdateExpression: 'SET due=:at',
        ExpressionAttributeValues: { ':at': i + 1 },
      }),
    )
  }
  const last = orders[10]
  const jammed = new Set(orders.slice(0, 10).map((o) => o.attemptId))
  const read = dbStore.read.bind(dbStore)
  const spy = jest.spyOn(dbStore, 'read').mockImplementation(async (pk) => {
    if (jammed.has(pk)) throw Error('temporary read failure')
    return read(pk)
  })
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    provider.lookup.mockResolvedValueOnce(payment(last))
    const before = Date.now()
    await service.reconcile()
    expect(provider.lookup).not.toHaveBeenCalled()
    for (const pk of jammed) {
      const held = await read(pk)
      expect(held.ok && held.value.due).toBeGreaterThanOrEqual(before + 60000)
    }
    await service.reconcile()
    await dbStore.defer(last.attemptId, 11)
    expect(await read(last.attemptId)).toMatchObject({ ok: true, value: { status: 'APPROVED' } })
    expect(await dbStore.fulfillment(last.attemptId)).toMatchObject({
      ok: true,
      value: { delivery: { state: 'ASSIGNED' } },
    })
    for (const pk of jammed)
      expect(await read(pk)).toMatchObject({ ok: true, value: { status: 'PENDING', checks: 1 } })
    expect(provider.charge).toHaveBeenCalledTimes(11)
    expect(provider.lookup).toHaveBeenCalledTimes(1)
    expect(await stock()).toBe(0)
  } finally {
    spy.mockRestore()
    warn.mockRestore()
  }
})
it('recovers after closing the browser and tolerates a duplicate status update', async () => {
  const k = randomUUID()
  provider.charge.mockImplementationOnce(async (o) => payment(o, 'PENDING'))
  const api = http(app.getHttpServer())
  await api.post('/api/transactions').set('Idempotency-Key', k).send(input).expect(202)
  await api
    .get('/api/fulfillment')
    .set('Idempotency-Key', k)
    .expect(200, { customerRecorded: true, delivery: null })
  const o = await savedOrder(k)
  await service.check(k)
  expect(provider.lookup).not.toHaveBeenCalled()
  const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 10000)
  provider.lookup.mockResolvedValueOnce({ ok: false, error: 'timeout' })
  await service.reconcile()
  expect(await dbStore.read(o.attemptId)).toMatchObject({
    ok: true,
    value: { status: 'PENDING', checks: 2 },
  })
  clock.mockReturnValue(Date.now() + 10000)
  provider.lookup
    .mockImplementationOnce(async () => {
      expect(await service.refresh(o.attemptId)).toMatchObject({
        ok: true,
        value: { status: 'APPROVED' },
      })
      return payment(o, 'DECLINED')
    })
    .mockResolvedValueOnce(payment(o))
  expect(await service.refresh(o.attemptId)).toMatchObject({
    ok: true,
    value: { status: 'APPROVED', checks: 3 },
  })
  expect(provider.lookup.mock.calls).toEqual([[o.remote], [o.remote], [o.remote]])
  expect(provider.charge).toHaveBeenCalledTimes(1)
  expect(await service.check(k)).toMatchObject({ value: { status: 'APPROVED' } })
  expect(await stock()).toBe(0)
  expect(await record(k, 'delivery')).toBeDefined()
  clock.mockRestore()
})
it.each([
  ['APPROVED', 'PENDING', 'APPROVED'],
  ['DECLINED', 'PENDING', 'DECLINED'],
  ['APPROVED', 'mismatch', 'REVIEW'],
] as const)(
  'handles a concurrent %s after %s at the polling limit',
  async (reply, first, status) => {
    const k = randomUUID()
    provider.charge.mockImplementationOnce(async (o) => payment(o, 'PENDING'))
    await service.pay(k, input)
    const order = await savedOrder(k)
    await db.send(
      new UpdateCommand({
        TableName,
        Key: { pk: order.attemptId, sk: 'payment' },
        UpdateExpression: 'SET checks=:limit, due=:now',
        ExpressionAttributeValues: { ':limit': 16, ':now': 1 },
      }),
    )
    provider.lookup
      .mockImplementationOnce(async () => {
        expect(await service.check(k)).toMatchObject({ value: { status: 'REVIEW' } })
        return payment(order, reply)
      })
      .mockResolvedValueOnce(
        first === 'mismatch'
          ? payment(order, 'APPROVED', { id: 'other' })
          : payment(order, first),
      )
    expect(await service.refresh(order.attemptId)).toMatchObject({ value: { status } })
    expect(await service.check(k)).toMatchObject({ value: { status } })
    expect(await stock()).toBe(status === 'DECLINED' ? 1 : 0)
    expect(Boolean(await record(k, 'delivery'))).toBe(status === 'APPROVED')
    expect(provider.lookup).toHaveBeenCalledTimes(2)
    expect(provider.charge).toHaveBeenCalledTimes(1)
  },
)
it.each(['APPROVED', 'DECLINED', 'mismatch', 'expired'] as const)(
  'checks a late %s once on request after automatic polling stops',
  async (outcome) => {
    const k = randomUUID()
    provider.charge.mockImplementationOnce(async (o) => payment(o, 'PENDING'))
    await service.pay(k, input)
    const o = await savedOrder(k)
    await db.send(
      new UpdateCommand({
        TableName,
        Key: { pk: o.attemptId, sk: 'payment' },
        UpdateExpression: 'SET checks=:limit, due=:now',
        ExpressionAttributeValues: { ':limit': 16, ':now': 1 },
      }),
    )
    provider.lookup.mockResolvedValue({ ok: false, error: 'unconfirmed' })
    expect(await service.check(k)).toMatchObject({ value: { status: 'REVIEW' } })
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 61000)
    try {
      expect(await record(k, 'payment')).not.toHaveProperty('queue')
      if (outcome === 'expired') {
        clock.mockReturnValue(Date.now() + 7 * 86400000)
        expect(await service.check(k)).toMatchObject({ value: { status: 'REVIEW' } })
        expect(provider.lookup).toHaveBeenCalledTimes(1)
        expect(await record(k, 'delivery')).toBeUndefined()
        return
      }
      await service.refresh(o.attemptId)
      expect(provider.lookup).toHaveBeenCalledTimes(1)
      await Promise.all([service.check(k), service.check(k)])
      expect(provider.lookup).toHaveBeenCalledTimes(2)
      expect(await service.check(k)).toMatchObject({ value: { status: 'REVIEW' } })
      expect(provider.lookup).toHaveBeenCalledTimes(2)
      clock.mockReturnValue(Date.now() + 61000)
      provider.lookup.mockResolvedValueOnce(
        outcome === 'mismatch' ? payment(o, 'APPROVED', { amount: 1 }) : payment(o, outcome),
      )
      await Promise.all([service.check(k), service.check(k)])
      clock.mockReturnValue(Date.now() + 61000)
      const status = outcome === 'mismatch' ? 'REVIEW' : outcome
      expect(await service.check(k)).toMatchObject({ value: { status } })
      expect(provider.lookup).toHaveBeenCalledTimes(3)
      expect(provider.charge).toHaveBeenCalledTimes(1)
      expect(await stock()).toBe(status === 'DECLINED' ? 1 : 0)
      expect(Boolean(await record(k, 'delivery'))).toBe(status === 'APPROVED')
    } finally {
      clock.mockRestore()
    }
  },
)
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
      state === 'REVIEW' ? { ok: false, error: 'transport' } : payment(o, state),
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

it('does not blindly charge after losing the reservation acknowledgement', async () => {
  const key = randomUUID()
  const reserve = dbStore.reserve.bind(dbStore)
  const write = jest.spyOn(dbStore, 'reserve').mockImplementationOnce(async (...args) => {
    await reserve(...args)
    throw Error('reservation interrupted')
  })
  try {
    await expect(service.pay(key, input)).rejects.toThrow('reservation interrupted')
  } finally {
    write.mockRestore()
  }
  const restarted = new CheckoutService(new Inventory(), provider)
  const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 31000)
  try {
    expect(await restarted.pay(key, input)).toMatchObject({ value: { status: 'PENDING' } })
    expect(await restarted.check(key)).toMatchObject({ value: { status: 'REVIEW' } })
    expect(provider.charge).not.toHaveBeenCalled()
    expect(provider.lookup).not.toHaveBeenCalled()
    expect(await record(key, 'delivery')).toBeUndefined()
    expect(await stock()).toBe(0)
  } finally {
    clock.mockRestore()
  }
})

it.each(['before commit', 'after commit'])(
  'recovers an approved charge when the database response is lost %s',
  async (phase) => {
    const key = randomUUID()
    const save = dbStore.save.bind(dbStore)
    const write = jest.spyOn(dbStore, 'save').mockImplementationOnce(async (o, n, effect) => {
      expect(n.status).toBe('APPROVED')
      expect(effect).toBe('assign')
      if (phase === 'after commit') await save(o, n, effect)
      throw Error('write interrupted')
    })
    try {
      const first = await service.pay(key, input)
      expect(first).toMatchObject({ value: { status: 'APPROVED' } })
      expect(write).toHaveBeenCalledTimes(2)
      const booked = await savedOrder(key)
      expect(booked).toMatchObject({ status: 'APPROVED', remote: 'p1', checks: 1 })
      const restarted = new CheckoutService(new Inventory(), provider)
      expect(await restarted.check(key)).toEqual(first)
      expect(await restarted.pay(key, input)).toEqual(first)
      expect(provider.charge).toHaveBeenCalledTimes(1)
      expect(provider.lookup).not.toHaveBeenCalled()
      expect(await stock()).toBe(0)
      expect(await record(key, 'delivery')).toMatchObject({ reference: booked.reference })
    } finally {
      write.mockRestore()
    }
  },
)

it('recovers a confirmed refusal without charging again or releasing stock twice', async () => {
  const key = randomUUID()
  provider.charge.mockResolvedValueOnce({ ok: false, error: 'refused' })
  const write = jest.spyOn(dbStore, 'save').mockRejectedValueOnce(Error('write interrupted'))
  try {
    const first = await service.pay(key, input)
    expect(first).toMatchObject({ value: { status: 'ERROR' } })
    expect(await service.pay(key, input)).toEqual(first)
    expect(write).toHaveBeenCalledTimes(2)
    expect(provider.charge).toHaveBeenCalledTimes(1)
    expect(await stock()).toBe(1)
    expect(await record(key, 'delivery')).toBeUndefined()
  } finally {
    write.mockRestore()
  }
})

it('flags a sustained write outage without charging twice or releasing the unit', async () => {
  const key = randomUUID()
  const write = jest.spyOn(dbStore, 'save').mockRejectedValue(new Error('private detail'))
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
  const clock = jest.spyOn(Date, 'now')
  try {
    await expect(service.pay(key, input)).rejects.toThrow('private detail')
    expect(write).toHaveBeenCalledTimes(2)
    const booked = await savedOrder(key)
    expect(booked.status).toBe('PENDING')
    expect(warn).toHaveBeenCalledWith(
      JSON.stringify({
        event: 'reconcile_attention',
        reference: booked.reference,
        reason: 'save',
      }),
    )
    clock.mockReturnValue(Date.now() + 31000)
    const restarted = new CheckoutService(new Inventory(), provider)
    const receipt = await restarted.check(key)
    expect(receipt).toMatchObject({ value: { reference: booked.reference, status: 'REVIEW' } })
    expect(await restarted.pay(key, input)).toEqual(receipt)
    expect(provider.charge).toHaveBeenCalledTimes(1)
    expect(provider.lookup).not.toHaveBeenCalled()
    expect(await stock()).toBe(0)
    expect(await record(key, 'delivery')).toBeUndefined()
  } finally {
    clock.mockRestore()
    warn.mockRestore()
    write.mockRestore()
  }
})
