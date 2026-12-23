import { SSMClient } from '@aws-sdk/client-ssm'
import { handler } from '../../api/cloud'
import { db } from '../../api/store'
const event = {
  version: '2.0',
  rawPath: '/api/products',
  routeKey: '$default',
  requestContext: {
    http: { method: 'GET', path: '/api/products', protocol: 'HTTP/1.1', sourceIp: '127.0.0.1' },
  },
  headers: { host: 'example.org' },
}
it('loads sandbox config once and only allows internal seed and schedule events', async () => {
  jest.spyOn(db, 'send').mockImplementation(async () => ({ Items: [] }))
  const get = jest.spyOn(SSMClient.prototype, 'send').mockImplementationOnce(async () => ({}))
  await expect(handler({}, {})).rejects.toThrow('configuration unavailable')
  const config = JSON.stringify({
    PAY_PUBLIC: 'pub_stagtest_sample',
    PAY_PRIVATE: 'prv_stagtest_sample',
    PAY_INTEGRITY: 'stagtest_integrity_sample',
  })
  for (const Parameter of [
    { Type: 'String', Value: config },
    { Type: 'SecureString', Value: 'private malformed JSON' },
  ]) {
    get.mockImplementationOnce(async () => ({ Parameter }))
    await expect(handler({}, {})).rejects.toThrow(/^Sandbox configuration unavailable$/)
  }
  get.mockImplementation(async () => ({
    Parameter: { Type: 'SecureString', Value: config },
  }))
  await handler({ task: 'seed' }, {})
  await handler({ task: 'reconcile' }, {})
  jest.spyOn(db, 'send').mockImplementationOnce(async () => {
    throw Error('queue unavailable')
  })
  await expect(handler({ task: 'reconcile' }, {})).rejects.toThrow('queue unavailable')
  const r = await handler({ ...event, task: undefined }, {})
  expect(r.statusCode).toBe(200)
  expect(r.body).toContain('pub_stagtest_sample')
  expect(r.body).not.toMatch(/prv_stagtest|integrity/)
  for (const [path, method] of [
    ['/api/transactions', 'POST'],
    ['/api/transactions/status', 'POST'],
    ['/api/fulfillment', 'GET'],
  ]) {
    const request = {
      ...event,
      task: undefined,
      rawPath: path,
      requestContext: { http: { ...event.requestContext.http, path, method } },
    }
    const invalid = await handler(request, {})
    expect(invalid.statusCode).toBe(400)
    expect(JSON.parse(invalid.body)).toEqual({ code: 'INVALID_KEY' })
  }
  expect(get).toHaveBeenCalledTimes(4)
  expect(get.mock.calls[3][0].input).toMatchObject({ WithDecryption: true })
  jest.restoreAllMocks()
}, 20000)
