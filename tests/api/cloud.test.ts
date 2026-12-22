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
  get.mockImplementation(async () => ({
    Parameter: {
      Value: JSON.stringify({
        PAY_PUBLIC: 'pub_stagtest_sample',
        PAY_PRIVATE: 'prv_stagtest_sample',
        PAY_INTEGRITY: 'stagtest_integrity_sample',
      }),
    },
  }))
  await handler({ task: 'seed' }, {})
  await handler({ task: 'reconcile' }, {})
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
    expect(JSON.parse(invalid.body)).toEqual({ code: 'INVALID' })
  }
  expect(get).toHaveBeenCalledTimes(2)
  jest.restoreAllMocks()
}, 20000)
