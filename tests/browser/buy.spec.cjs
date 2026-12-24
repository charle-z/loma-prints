const { test, expect } = require('@playwright/test')
const { AxeBuilder } = require('@axe-core/playwright')
const { generateKeyPair, exportSPKI, compactDecrypt } = require('jose')
const keys = generateKeyPair('RSA-OAEP-256')
const origin = 'https://sandbox.invalid/v1'
const policy = {
  acceptance_token: 'acceptance-demo-fixture',
  permalink: 'https://example.org/terms',
}
const privacy = {
  acceptance_token: 'personal-demo-fixture',
  permalink: 'https://example.org/privacy',
}
const mobile = async (page) =>
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <= innerWidth &&
        [...document.querySelectorAll('dialog')].every((d) => d.scrollWidth <= d.clientWidth + 1),
    ),
  ).toBe(true)
const a11y = async (page) => {
  const report = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze()
  expect(report.violations.map((v) => [v.id, v.nodes[0]?.target])).toEqual([])
}
async function mockTokenization(page, number, pending = false) {
  await page.route(origin + '/tokens/cards', async (route) => {
    const body = route.request().postDataJSON()
    expect(Object.keys(body)).toEqual(['payload'])
    const { plaintext } = await compactDecrypt(body.payload, (await keys).privateKey, {
      keyManagementAlgorithms: ['RSA-OAEP-256'],
      contentEncryptionAlgorithms: ['A256GCM'],
    })
    const card = JSON.parse(new TextDecoder().decode(plaintext))
    expect(card).toMatchObject({ number, cvc: '123', exp_month: '12', exp_year: '33' })
    const id = pending ? 'tok_test_pending' : 'tok_test_' + card.number.slice(-4)
    await route.fulfill({ json: { data: { id } } })
  })
}
test.beforeEach(async ({ page }) => {
  const pem = await exportSPKI((await keys).publicKey)
  await page.route('**/api/tokenization-key', (route) => route.fulfill({ json: { pem } }))
  await page.route(origin + '/merchants/demo', (route) =>
    route.fulfill({
      json: { data: { presigned_acceptance: policy, presigned_personal_data_auth: privacy } },
    }),
  )
  await page.goto('/')
})
test('fits phone, tablet, landscape and desktop', async ({ page, browserName }) => {
  for (const [width, height] of [
    [320, 568],
    [375, 667],
    [600, 460],
    [667, 375],
    [768, 1024],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height })
    const action = page.getByText(/Pagar con tarjeta/)
    await expect(action).toBeVisible()
    await page
      .locator('main img')
      .evaluateAll((images) => Promise.all(images.map((i) => i.decode())))
    await mobile(page)
    expect(
      await page
        .locator('.selector button')
        .evaluateAll((buttons) =>
          buttons.every((b) => b.offsetWidth >= 44 && b.offsetHeight >= 44),
        ),
    ).toBe(true)
    expect(
      await page.locator('header').evaluate((el) => {
        const box = el.getBoundingClientRect()
        const mark = el.querySelector('b').getBoundingClientRect()
        const symbol = el.querySelector('span').getBoundingClientRect()
        return (
          mark.top >= box.top &&
          mark.bottom <= box.bottom &&
          symbol.top >= box.top &&
          symbol.bottom <= box.bottom &&
          symbol.left >= mark.right &&
          mark.height < box.height
        )
      }),
    ).toBe(true)
    if (width === 375) {
      await page.evaluate(() => document.fonts.ready.then(() => true))
      for (const name of [
        'Río Cali',
        'Farallones',
        'Cristo Rey',
        'Gato del Río',
        'San Fernando',
        'San Antonio',
      ]) {
        await page.getByRole('button', { name }).click()
        await page.locator('figure img').evaluate((i) => i.decode())
        const bounds = await action.boundingBox()
        expect(bounds.y + bounds.height).toBeLessThanOrEqual(height)
        if (browserName === 'chromium')
          await page.screenshot({ path: '.local/shop-' + name.split(' ')[0] + '.png' })
      }
    }
    if (browserName === 'chromium')
      await page.screenshot({ path: '.local/view-' + width + '.png' })
  }
  await a11y(page)
  const buy = page.getByRole('button', { name: /Pagar con tarjeta/ })
  await buy.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(buy).toBeFocused()
})
for (const [scenario, number, outcome] of [
  ['approval', '4242424242424242', 'Pago aprobado'],
  ['decline', '4111111111111111', 'Pago rechazado'],
  ['pending then reload', '4242424242424242', 'Pago aprobado'],
  ['lost before reservation', '4242424242424242', 'No se creó el pedido'],
]) {
  test('purchase ' + scenario, async ({ page, browserName }) => {
    const pending = scenario === 'pending then reload'
    const lost = scenario === 'lost before reservation'
    if (lost) await page.route('**/api/transactions', (route) => route.abort())
    await mockTokenization(page, number, pending)
    const stock = page.getByText(/disponibles/)
    const first = await stock.innerText()
    if (scenario === 'approval') {
      const previews = await page.locator('.selector img').evaluateAll(async (images) => {
        await Promise.all(images.map((image) => image.decode()))
        return images.map((image) => image.naturalWidth)
      })
      expect(previews).toHaveLength(6)
      expect(previews.every((width) => width > 0 && width <= 200)).toBe(true)
      await page.getByRole('button', { name: 'Río Cali' }).click()
      await expect(page.getByRole('heading', { name: 'Río Cali' })).toBeVisible()
      await expect(page.locator('figure img')).toHaveAttribute('src', '/rio.webp')
      await expect(page.getByRole('link', { name: 'Melissa Marin' })).toBeVisible()
      await page.reload()
      await expect(page.getByRole('heading', { name: 'Río Cali' })).toBeVisible()
    }
    const before = parseInt(await stock.innerText())
    await page.getByText(/Pagar con tarjeta/).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('heading')).toBeFocused()
    expect(
      await dialog
        .locator('.language')
        .evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
    ).toBeLessThanOrEqual(16)
    if (browserName === 'chromium' && scenario === 'approval')
      await page.screenshot({ path: '.local/payment-form.png' })
    const reviewButton = dialog.getByRole('button', { name: 'Revisar compra' })
    await expect(reviewButton).toBeDisabled()
    await dialog.getByRole('button', { name: 'Completa la tarjeta' }).click()
    await expect(page.locator('[name=card]')).toBeFocused()
    await mobile(page)
    const fill = (name, value) => page.locator('[name="' + name + '"]').fill(value)
    await fill('email', 'loma@example.org')
    if (pending) await page.locator('[name=installments]').selectOption('3')
    await fill('card', number)
    await page.reload()
    await expect(page.locator('[name=email]')).toHaveValue('loma@example.org')
    const card = page.locator('[name=card]')
    await expect(card).toHaveValue('')
    const masked = '•••• •••• •••• ' + number.slice(-4)
    if (scenario === 'approval') {
      await card.click()
      await card.pressSequentially('42424')
      await expect(card).toHaveValue('4242 4')
      await card.blur()
      await expect(card).toHaveValue('•••• •')
      await card.focus()
      await card.press('End')
      await card.pressSequentially(number.slice(5))
      await expect(card).toHaveValue('4242 4242 4242 4242')
      await page.locator('[name=date]').focus()
      await expect(card).toHaveValue(masked)
      await card.click()
      await expect(card).toHaveValue(masked)
      await card.press('End')
      await card.press('Backspace')
      await expect(card).toHaveValue('4242 4242 4242 424')
      await card.press('2')
    }
    if (pending) {
      await expect(page.locator('[name=installments]')).toHaveValue('3')
      for (const [digits, network] of [
        ['5555555555554444', 'Mastercard'],
        ['378282246310005', 'Amex'],
        ['30569309025904', 'Diners Club'],
      ]) {
        await fill('card', digits)
        await expect(dialog.getByText(network, { exact: true })).toBeVisible()
        await expect(dialog.getByRole('status')).toContainText('Visa de ejemplo')
        await mobile(page)
      }
    }
    if (scenario !== 'approval') await fill('card', number)
    await fill('date', '1233')
    if (scenario === 'approval') {
      const date = page.locator('[name=date]')
      await date.evaluate((el) => el.setSelectionRange(2, 2))
      await date.press('Backspace')
      await date.blur()
      await expect(date).toHaveValue('01/33')
      for (const cursor of [2, 3]) {
        await date.fill('12/33')
        await date.evaluate((el, pos) => el.setSelectionRange(pos, pos), cursor)
        if (cursor === 3) await date.press('Backspace')
        await date.press('Backspace')
        await date.press('1')
        await date.blur()
        await expect(date).toHaveValue('11/33')
      }
    }
    await fill('cvc', '123')
    await expect(dialog.getByText('VISA', { exact: true })).toBeVisible()
    await fill('holder', 'Prueba Demo')
    await fill('name', 'Prueba Demo')
    await fill('city', 'Cali')
    await fill('address', 'Calle de ejemplo 42')
    await expect(card).toHaveValue(masked)
    await expect(page.locator('[name=cvc]')).toHaveAttribute('type', 'password')
    expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toMatch(
      /tok_|"card"|"date"|"holder"|"cvc"|424242|411111|555555|378282|305693/,
    )
    await expect(reviewButton).toBeDisabled()
    for (const box of await page.getByRole('checkbox').all()) await box.check()
    await expect(reviewButton).toBeEnabled()
    if (scenario === 'approval') {
      await fill('date', '1329')
      await page.getByText('Revisar compra').click()
      const expiry = page.locator('[name=date]')
      await expect(expiry).toBeFocused()
      await expect(expiry).toHaveAccessibleDescription('Revisa la fecha de vencimiento.')
      await expect(dialog.getByRole('alert')).toBeInViewport()
      await expect(card).toHaveValue(masked)
      await fill('date', '1233')
      await expect(expiry).not.toHaveAttribute('aria-invalid', 'true')
      await a11y(page)
    }
    await page.getByText('Revisar compra').click()
    await expect(page.getByText('Revisa tu compra')).toBeVisible()
    await expect(dialog).toContainText('40 × 30 cm')
    if (scenario === 'decline') {
      await page.reload()
      await expect(dialog).toContainText('Aún no has pagado')
      await expect(dialog).toContainText('Calle de ejemplo 42')
      await expect(dialog.getByRole('button', { name: /Pagar \$/ })).toHaveCount(0)
      await dialog.getByText('Ingresar tarjeta').click()
      await expect(card).toHaveValue('')
      await fill('card', number)
      await fill('date', '1233')
      await fill('cvc', '123')
      await fill('holder', 'Prueba Demo')
      await expect(dialog.getByRole('checkbox')).toHaveCount(2)
      for (const box of await dialog.getByRole('checkbox').all()) {
        await expect(box).not.toBeChecked()
        await box.check()
      }
      await page.getByText('Revisar compra').click()
    }
    if (scenario === 'approval') await a11y(page)
    if (browserName === 'chromium' && scenario === 'approval')
      await page.screenshot({ path: '.local/summary.png' })
    await mobile(page)
    const sent = page.waitForRequest((r) => new URL(r.url()).pathname === '/api/transactions')
    await page.getByRole('button', { name: /Pagar \$/ }).click()
    const request = await sent
    expect(request.postDataJSON()).toMatchObject({
      acceptance: policy.acceptance_token,
      personal: privacy.acceptance_token,
    })
    expect(request.postData()).not.toMatch(
      /card_holder|exp_month|exp_year|"number"|"cvc"|424242|411111|555555|378282|305693/,
    )
    if (lost) {
      await expect(page.getByRole('alert')).toContainText(outcome, { timeout: 6500 })
      await expect(stock).toHaveText(first)
      await expect(page.getByText(/Pagar con tarjeta/)).toBeEnabled()
      await page.reload()
      await expect(page.getByText(/Pagar con tarjeta/)).toBeEnabled()
      return
    }
    if (pending) {
      await expect(page.getByText(/Referencia/)).toBeVisible()
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
      await expect(dialog).toBeVisible()
      await expect(page.getByText(/Referencia/)).toBeVisible()
      await page.reload()
    }
    await expect(page.getByText(outcome)).toBeVisible({ timeout: 12000 })
    if (outcome === 'Pago aprobado') await expect(dialog).toContainText('asignamos la entrega')
    if (browserName === 'chromium' && !pending)
      await page.screenshot({ path: '.local/result-' + number.slice(-4) + '.png' })
    if (scenario === 'approval') await a11y(page)
    expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toMatch(
      /@|tok_|424242|111111|555555|Calle/,
    )
    await page.getByRole('button', { name: 'Volver a la tienda', exact: true }).click()
    await expect(stock).toHaveText(
      before - (outcome === 'Pago aprobado' ? 1 : 0) + ' disponibles',
    )
    if (scenario === 'approval') {
      await page.getByRole('button', { name: 'San Antonio' }).click()
      await expect(stock).toHaveText(first)
    }
  })
}
test('English checkout keeps the selected print and delivery across a language change', async ({
  page,
  browserName,
}) => {
  await mockTokenization(page, '4111111111111111')
  await page.getByRole('button', { name: 'Farallones' }).click()
  await page.getByRole('button', { name: 'English' }).click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.getByText('Total in COP')).toBeVisible()
  if (browserName === 'chromium') await page.screenshot({ path: '.local/en.png', fullPage: true })
  await page.getByRole('button', { name: /Pay by credit/ }).click()
  const modal = page.getByRole('dialog')
  for (const [field, value] of Object.entries({
    name: 'Demo User',
    email: 'demo@example.org',
    address: 'Av. Prueba 4',
    city: 'Cali',
  }))
    await page.locator('[name="' + field + '"]').fill(value)
  await modal.getByRole('button', { name: 'Español' }).click()
  await expect(page.getByLabel('Ciudad')).toHaveValue('Cali')
  await modal.getByRole('button', { name: 'English' }).click()
  await page.reload()
  await expect(page.getByLabel('City')).toHaveValue('Cali')
  await expect(page.getByText('Payment and shipping')).toBeVisible()
  for (const [field, value] of Object.entries({
    card: '4111111111111111',
    date: '1233',
    cvc: '123',
    holder: 'Demo User',
  }))
    await page.locator('[name="' + field + '"]').fill(value)
  for (const box of await page.getByRole('checkbox').all()) await box.check()
  const email = page.locator('[name=email]')
  await email.fill('missing-at')
  await page.getByRole('button', { name: 'Review order' }).click()
  await expect(email).toBeFocused()
  await expect(email).toHaveAccessibleDescription(/Check your email/)
  await modal.getByRole('button', { name: 'Español' }).click()
  await expect(email).toHaveAccessibleDescription(/Revisa el correo/)
  await expect(email).toHaveValue('missing-at')
  await modal.getByRole('button', { name: 'English' }).click()
  await email.fill('demo@example.org')
  await page.getByRole('button', { name: 'Review order' }).click()
  await expect(modal).toContainText('Farallones')
  await expect(modal).toContainText('40 × 30 cm')
  await mobile(page)
  await page.getByRole('button', { name: 'Pay $52,000' }).click()
  await expect(modal.getByText('Payment declined')).toBeVisible()
  await page.getByRole('button', { name: 'Back to the shop' }).click()
  await expect(page.getByRole('heading', { name: 'Farallones' })).toBeVisible()
})
test('dynamic security controls on the local application', async ({ page, request }) => {
  await page.getByRole('button', { name: /Pagar con tarjeta/ }).click()
  await expect(page.locator('dialog input[name="card"]')).toBeVisible()
  for (const selector of ['script', 'link[rel="stylesheet"]']) {
    const resource = page.locator(selector)
    await expect(resource).toHaveCount(1)
    await expect(resource).toHaveAttribute('integrity', /^sha384-[A-Za-z0-9+/]{64}$/)
    await expect(resource).toHaveAttribute(selector === 'script' ? 'src' : 'href', /^\/assets\//)
  }
  const recipient = '<em>Nombre de ejemplo</em>'
  await page.evaluate((name) => {
    const key = 'loma.v1'
    const saved = JSON.parse(sessionStorage.getItem(key))
    saved.review = true
    saved.shipping = {
      name,
      email: 'demo@example.org',
      city: 'Cali',
      address: 'Calle 1',
      installments: 1,
    }
    sessionStorage.setItem(key, JSON.stringify(saved))
  }, recipient)
  await page.reload()
  const summary = page.getByRole('dialog')
  await expect(summary).toContainText(recipient)
  await expect(summary.locator('em')).toHaveCount(0)
  await expect(summary.getByRole('button', { name: 'Ingresar tarjeta' })).toBeVisible()

  for (const url of ['/', '/api/products']) {
    const r = await request.get(url)
    expect(r.headers()['content-security-policy']).toContain("frame-ancestors 'none'")
    expect(r.headers()['x-content-type-options']).toBe('nosniff')
    expect(r.headers()['strict-transport-security']).toBeTruthy()
    expect(r.headers()['x-powered-by']).toBeUndefined()
    const policy = r.headers()['content-security-policy']
    expect(policy).toContain("form-action 'none'")
    const clauses = policy.split(';').map((s) => s.trim())
    expect(clauses).toEqual(
      expect.arrayContaining([
        "default-src 'none'",
        "script-src 'self'",
        "script-src-attr 'none'",
        "style-src 'self'",
        "base-uri 'none'",
        "object-src 'none'",
        "connect-src 'self' https://sandbox.invalid",
      ]),
    )
    expect(policy).not.toMatch(/unsafe-inline|unsafe-eval|script-src-elem/)
    expect(r.headers()['referrer-policy']).toBe('no-referrer')
    expect(r.headers()['permissions-policy']).toContain('camera=()')
    expect(await r.text()).not.toMatch(/PAY_PRIVATE|PAY_INTEGRITY/)
  }
  const r = await request.post('/api/transactions', {
    data: { card: 'dummy', token: 'not-a-token' },
  })
  expect(r.status()).toBe(400)
  expect(await r.text()).not.toContain('not-a-token')
  expect((await request.post('/api/transactions/status')).status()).toBe(400)
  expect((await request.get('/api/transactions')).status()).toBe(404)
})
