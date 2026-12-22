import { SSMClient } from '@aws-sdk/client-ssm'
import { handler } from '../../api/cloud'
import { db } from '../../api/store'
import { setup } from '../../api/seed'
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
  await setup()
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
  expect(get).toHaveBeenCalledTimes(2)
  db.destroy()
}, 20000)
