process.env.SANDBOX_URL = 'https://sandbox.invalid/v1'
const { application } = require('../../dist/api/http')
const { tokenizationKey } = require('../../dist/api/payments')
const { CheckoutService } = require('../../dist/api/checkout')
const { setup } = require('../../dist/api/seed')
const { Inventory } = require('../../dist/api/store')
const pending = new Map()
const provider = {
  acceptsToken: (token) => token.startsWith('tok_test_'),
  async charge(o, input) {
    const p = {
      id: o.reference,
      status: 'APPROVED',
      reference: o.reference,
      amount: o.amount,
      currency: 'COP',
    }
    pending.set(p.id, p)
    return {
      ok: true,
      value: {
        ...p,
        status: input.token.endsWith('1111')
          ? 'DECLINED'
          : input.token === 'tok_test_pending'
            ? 'PENDING'
            : 'APPROVED',
      },
    }
  },
  async lookup(id) {
    return { ok: true, value: pending.get(id) }
  },
}
setup()
  .then(() =>
    application(
      new CheckoutService(new Inventory(), provider),
      { publicKey: 'demo', baseURL: process.env.SANDBOX_URL, tokenizationKey },
      'dist/lambda/site',
    ),
  )
  .then((app) => app.listen(3137, '127.0.0.1'))
