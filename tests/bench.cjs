const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { performance } = require('node:perf_hooks')
const { chromium } = require('@playwright/test')
const { application } = require('../dist/api/http')
const { tokenizationKey } = require('../dist/api/payments')
const { CheckoutService } = require('../dist/api/checkout')
const { setup } = require('../dist/api/seed')
const { Inventory } = require('../dist/api/store')
const { path, total, posters } = require('../dist/shared/checkout')
const samples = new Map()
function sample(name, n) {
  assert.ok(Number.isFinite(n) && n >= 0)
  if (!samples.has(name)) samples.set(name, [])
  samples.get(name).push(n)
}
async function ui(url) {
  const browser = await chromium.launch()
  try {
    for (let i = 0; i < 10; i++) {
      const page = await browser.newPage({ viewport: { width: 375, height: 667 } })
      await page.route('**/*', (r) =>
        new URL(r.request().url()).origin === url ? r.continue() : r.abort(),
      )
      await page.addInitScript(() =>
        document.addEventListener(
          'click',
          () => {
            window.clickStart = performance.now()
          },
          { capture: true, once: true },
        ),
      )
      await page.goto(url)
      await page.getByText(/disponibles/).waitFor()
      const time = await page.evaluate(async () => {
        await Promise.all([...document.images].map((i) => i.decode()))
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
        return performance.now()
      })
      sample('catalog_images_ready_ms', time)
      const cta = page.getByText(/Pagar con tarjeta/)
      await cta.click()
      await page.getByRole('dialog').waitFor()
      sample(
        'click_to_dialog_ms',
        await page.evaluate(() => performance.now() - window.clickStart),
      )
      await page.context().close()
    }
    console.log('Chromium', browser.version())
  } finally {
    await browser.close()
  }
}
async function run() {
  assert(!process.env.AWS_LAMBDA_FUNCTION_NAME && process.env.TABLE === 'loma-local')
  await setup()
  let calls = 0
  const payments = {
    acceptsToken: (token) => token.startsWith('tok_test_'),
    async charge({ reference, amount }, { token }) {
      calls++
      return {
        ok: true,
        value: {
          id: reference,
          reference,
          amount,
          currency: 'COP',
          status: token.endsWith('1111') ? 'DECLINED' : 'APPROVED',
        },
      }
    },
    async lookup() {
      throw Error('Unexpected status lookup')
    },
  }
  const inventory = new Inventory()
  const app = await application(
    new CheckoutService(inventory, payments),
    { publicKey: 'demo', baseURL: 'https://sandbox.invalid/v1', tokenizationKey },
    'dist/lambda/site',
  )
  await app.listen(0, '127.0.0.1')
  try {
    const url = await app.getUrl()
    assert.equal(new URL(url).hostname, '127.0.0.1')
    const catalog = async () => {
      const start = performance.now()
      const r = await fetch(url + '/api/products')
      assert.equal(r.status, 200)
      const { products } = await r.json()
      assert.equal(products.length, posters.length)
      sample('catalog_ms', performance.now() - start)
      return products.find((p) => p.id === 'colina')
    }
    const first = await catalog()
    const body = {
      product: first.id,
      quoted: total(first),
      installments: 1,
      customer: {
        name: 'Cliente Demo',
        email: 'example@example.org',
        city: 'Cali',
        address: 'Calle de ejemplo',
      },
      acceptance: 'acceptance-demo-fixture',
      personal: 'personal-demo-fixture',
    }
    const post = async (type, key, payload, suffix = '') => {
      const start = performance.now()
      const r = await fetch(url + path + suffix, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
        body: JSON.stringify(payload),
      })
      const data = await r.json()
      sample(type, performance.now() - start)
      return { http: r.status, ...data }
    }
    for (let i = 0; i < 10; i++) {
      await catalog()
      const key = randomUUID()
      const input = { ...body, token: 'tok_test_4242' }
      const denied = await post('decline_ms', randomUUID(), { ...body, token: 'tok_test_1111' })
      assert.equal(denied.status, 'DECLINED')
      const receipt = await post('approve_ms', key, input)
      assert.equal(receipt.status, 'APPROVED')
      assert.deepEqual(await post('repeat_ms', key, input), receipt)
      assert.deepEqual(await post('status_ms', key, {}, '/status'), { ...receipt, http: 200 })
      assert.equal((await catalog()).stock, first.stock - i - 1)
      assert.equal(calls, 2 * (i + 1))
    }
    await ui(url)
    const key = randomUUID()
    const replies = await Promise.all(
      Array.from({ length: 4 }, () =>
        post('same_key_ms', key, { ...body, token: 'tok_test_4242' }),
      ),
    )
    assert.equal(new Set(replies.map((r) => r.reference)).size, 1)
    assert.equal(calls, 21)
    const race = await Promise.all(
      Array.from({ length: 4 }, () =>
        post('last_unit_ms', randomUUID(), { ...body, token: 'tok_test_4242' }),
      ),
    )
    assert.equal(race.filter((r) => r.status === 'APPROVED').length, 1)
    assert.equal(race.filter((r) => r.http === 409 && r.code === 'SOLD_OUT').length, 3)
    assert.equal((await catalog()).stock, 0)
    assert.equal(calls, 22)
    console.log(
      'Local HTTP, in-memory DynamoDB Local, fake payments. Nearest rank. Node',
      process.version,
    )
    for (const [name, values] of samples) {
      values.sort((a, b) => a - b)
      const percentile = (q) => values[Math.ceil(q * values.length) - 1].toFixed(2)
      console.log(name, 'n', values.length, 'p50', percentile(0.5), 'p95', percentile(0.95))
    }
    console.log('Gateway calls', calls, 'approved', 12, 'declined', 10, 'remaining', 0)
  } finally {
    await app.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
