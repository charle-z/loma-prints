import { posters } from '../../shared/checkout'
import '@testing-library/jest-dom'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Provider } from 'react-redux'
import App from '../../web/App'
import { makeStore, draft, remember } from '../../web/store'
import { brand, validate, tokenize, policies } from '../../web/client'
import { TextEncoder } from 'node:util'
import { importSPKI } from 'jose'
Object.assign(globalThis, { TextEncoder })
jest.mock('jose', () => ({
  importSPKI: jest.fn(async () => ({})),
  CompactEncrypt: class {
    setProtectedHeader() {
      return this
    }
    async encrypt() {
      return 'fixture'
    }
  },
}))
const products = posters.map(({ id }) => ({
  id,
  price: 4200000,
  shipping: 800000,
  fee: 200000,
  stock: 1,
}))
const terms = { acceptance_token: 'ok', permalink: 'https://example.com/policy' }
const data = { presigned_acceptance: terms, presigned_personal_data_auth: terms }
const config = { publicKey: 'demo', baseURL: 'https://sandbox.invalid/v1' }
const gateway = jest.fn()
const result = { reference: 'abc', amount: 5200000, product: 'colina', status: 'APPROVED' }
const reply = (payload: unknown, status = 200) => ({
  ok: status === 200,
  status,
  json: async () => payload,
})
const fetcher = jest.fn(async (url: string) => {
  if (url.endsWith('/products')) return reply({ products, ...config })
  if (url.endsWith('/tokenization-key')) return reply({ pem: 'fixture' })
  if (url.includes('merchants')) return reply({ data })
  if (url.endsWith('cards')) return reply({ data: { id: 'tok_test_123456' } })
  return gateway()
})
function open() {
  const store = makeStore()
  return render(
    <Provider store={store}>
      <App />
    </Provider>,
  )
}
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
  fetcher.mockClear()
  window.fetch = (url) => fetcher(String(url))
  sessionStorage.clear()
  gateway.mockReset().mockReturnValue(reply(result))
})
afterEach(() => {
  jest.restoreAllMocks()
  jest.useRealTimers()
})
const click = async (label: RegExp | string) =>
  fireEvent.click(await screen.findByRole('button', { name: label }))
const type = (name: string, value: string) =>
  fireEvent.change(document.querySelector('[name="' + name + '"]')!, { target: { value } })
const form = async () => {
  open()
  await click(/Pagar con tarjeta/)
  await screen.findAllByRole('checkbox')
}
const fields = () => {
  const values = {
    card: '4242424242424242',
    date: '1234',
    cvc: '123',
    holder: 'Prueba Demo',
    name: 'Carlos Prueba',
    email: 'qa@example.org',
    city: 'Cali',
    address: 'Calle 1',
  }
  Object.entries(values).forEach(([k, v]) => type(k, v))
  for (const box of screen.getAllByRole('checkbox')) fireEvent.click(box)
}
const summary = async () => {
  await form()
  fields()
  await click('Revisar compra')
  await screen.findByText('Revisa tu compra')
}
it('keeps the draft and skips tokenization when the API would reject the email', async () => {
  await form()
  fields()
  type('email', 'demo@cali')
  await click('Revisar compra')
  expect(await screen.findByRole('alert')).toHaveTextContent('correo')
  expect(screen.getByLabelText('Correo electrónico')).toHaveFocus()
  expect(draft().city).toBe('Cali')
  expect(fetcher.mock.calls.some(([url]) => url.endsWith('/tokens/cards'))).toBe(false)
  type('email', 'demo+shop@example.org')
  await click('Revisar compra')
  expect(await screen.findByText('Revisa tu compra')).toBeVisible()
})
it('switches languages mid-purchase without losing the entered delivery details or submitting twice', async () => {
  await form()
  fields()
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'English' }))
  expect(document.documentElement.lang).toBe('en')
  expect(screen.getByLabelText(/Card number/)).toHaveValue('•••• •••• •••• 4242')
  expect(screen.getByLabelText('City')).toHaveValue('Cali')
  await click('Review order')
  await screen.findByText('Review your order')
  await click('Pay $52,000')
  await screen.findByText('Payment approved')
  expect(screen.getByRole('dialog')).toHaveTextContent('assigned for delivery')
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Español' }))
  expect(screen.getByText('Pago aprobado')).toBeVisible()
  expect(gateway).toHaveBeenCalledTimes(1)
  await click('Volver a la tienda')
  await screen.findByText('1 disponible')
})
it('shows the number during editing, masks it on exit and clears payment details after inactivity', async () => {
  await form()
  jest.useFakeTimers()
  fields()
  const card = screen.getByLabelText(/Número de tarjeta/)
  act(() => card.focus())
  fireEvent.input(card, { target: { value: '4242 4242 4242 4242' } })
  expect(card).toHaveValue('4242 4242 4242 4242')
  fireEvent(window, new Event('blur'))
  expect(card).toHaveValue('•••• •••• •••• 4242')
  expect(screen.getByLabelText('CVC')).toHaveAttribute('type', 'password')
  act(() => jest.advanceTimersByTime(240000))
  fireEvent.input(screen.getByLabelText('Ciudad'), { target: { value: 'Palmira' } })
  act(() => jest.advanceTimersByTime(60000))
  expect(card).not.toHaveValue('')
  act(() => jest.advanceTimersByTime(240000))
  for (const key of ['card', 'date', 'cvc', 'holder'])
    expect(document.querySelector('[name=' + key + ']')).toHaveValue('')
  expect(screen.getByLabelText('Ciudad')).toHaveValue('Palmira')
  expect(screen.getByRole('alert')).toHaveTextContent('vuelve a ingresar')
  expect(screen.getByRole('button', { name: 'Revisar compra' })).toBeDisabled()
  expect(screen.queryByText('VISA')).toBeNull()
  expect(fetcher.mock.calls.some(([url]) => url.endsWith('/tokens/cards'))).toBe(false)
})
it('masks a paused card edit without moving the cursor or losing the suffix', async () => {
  await form()
  jest.useFakeTimers()
  const card = screen.getByLabelText<HTMLInputElement>(/Número de tarjeta/)
  act(() => card.focus())
  fireEvent.input(card, { target: { value: '4242424242424242' } })
  card.setSelectionRange(5, 6)
  act(() => jest.advanceTimersByTime(10000))
  expect(card).toHaveValue('•••• •••• •••• 4242')
  expect([card.selectionStart, card.selectionEnd]).toEqual([5, 6])
  fireEvent.input(card, { target: { value: '•••• ••• •••• 4242', selectionStart: 5 } })
  expect(card).toHaveValue('4242 2424 2424 242')
})
it('preserves the digits on both sides of a masked edit and expires a suspended tab', async () => {
  await form()
  jest.useFakeTimers()
  const card = screen.getByLabelText(/Número de tarjeta/)
  act(() => card.focus())
  type('card', '0123-4567 8901 2345')
  const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  try {
    fireEvent(document, new Event('visibilitychange'))
    expect(card).toHaveValue('•••• •••• •••• 2345')
    hidden.mockReturnValue(false)
    fireEvent.input(card, { target: { value: '•••• 9••• •••• 2345' } })
    expect(card).toHaveValue('0123 9567 8901 2345')
    fireEvent(window, new Event('blur'))
    jest.setSystemTime(Date.now() + 300001)
    fireEvent(document, new Event('visibilitychange'))
    expect(card).toHaveValue('')
    type('card', '4')
    expect(card).toHaveValue('4')
  } finally {
    hidden.mockRestore()
  }
})
it('clears card details before a page can be restored from the back cache', async () => {
  await form()
  fields()
  fireEvent(window, new Event('pagehide'))
  expect(screen.getByLabelText(/Número de tarjeta/)).toHaveValue('')
  expect(screen.getByLabelText('CVC')).toHaveValue('')
  expect(screen.getByLabelText('Ciudad')).toHaveValue('Cali')
})
it('rejects an extra digit after an otherwise valid test number before tokenization', async () => {
  await form()
  fields()
  type('card', '4242 4242 4242 4242 9')
  await click('Revisar compra')
  expect(await screen.findByRole('alert')).toHaveTextContent(/número/)
  expect(fetcher.mock.calls.some(([url]) => url.endsWith('cards'))).toBe(false)
})
it('selects each print and dismisses the form', async () => {
  open()
  await click('Río Cali')
  expect(screen.getByRole('heading')).toHaveTextContent('Río Cali')
  await click('Farallones')
  await click(/Pagar con tarjeta/)
  await click('Cerrar')
  await screen.findByText('1 disponible')
})
it('never preserves a card accidentally entered as an address', async () => {
  await form()
  fields()
  type('address', '4242 4242 4242 4242')
  expect(JSON.stringify(sessionStorage)).not.toContain('4242')
  expect(draft()).toMatchObject({ city: 'Cali', name: 'Carlos Prueba', email: 'qa@example.org' })
  expect(draft()).not.toHaveProperty('address')
  await click('Revisar compra')
  expect(await screen.findByRole('alert')).toHaveTextContent('datos de tarjeta')
  expect(gateway).not.toHaveBeenCalled()
})
it('validates, edits and exits a review', async () => {
  await form()
  fields()
  type('card', '1234')
  await click('Revisar compra')
  expect(await screen.findByRole('alert')).toHaveTextContent('número')
  expect(screen.getByLabelText(/Número de tarjeta/)).toHaveFocus()
  expect(screen.getByLabelText(/Número de tarjeta/)).toHaveAccessibleDescription(
    'Revisa el número de la tarjeta.',
  )
  const calls = fetcher.mock.calls.length
  for (const number of ['5555555555554444', '378282246310005', '30569309025904']) {
    type('card', number)
    await click('Revisar compra')
    expect(await screen.findByRole('alert')).toHaveTextContent('Visa de ejemplo')
    expect(fetcher).toHaveBeenCalledTimes(calls)
  }
  type('card', '4242424242424242')
  await click('Revisar compra')
  await click('Cambiar datos')
  expect(await screen.findByDisplayValue('Cali')).toBeVisible()
  expect(screen.getByLabelText(/Número/)).toHaveValue('')
  fireEvent(document.querySelector('dialog')!, new Event('cancel', { cancelable: true }))
  await screen.findByText('1 disponible')
})
it('restores a review without persisting a payment token or restoring consent', async () => {
  await summary()
  cleanup()
  open()
  await screen.findByText('Revisa tu compra')
  expect(screen.getByText(/Carlos Prueba/)).toBeVisible()
  expect(screen.queryByRole('button', { name: /Pagar \$/ })).toBeNull()
  await click('Ingresar tarjeta')
  expect(document.querySelector('[name=card]')).toHaveValue('')
  for (const box of await screen.findAllByRole('checkbox')) expect(box).not.toBeChecked()
  expect(gateway).not.toHaveBeenCalled()
})
it('expires an open review on time and never restores the address or authorizations', async () => {
  jest.useFakeTimers()
  await summary()
  const left = JSON.parse(sessionStorage.getItem('loma.v1')!).until - Date.now()
  act(() => jest.advanceTimersByTime(left - 1))
  expect(screen.getByText(/Carlos Prueba/)).toBeVisible()
  act(() => jest.advanceTimersByTime(1))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('alert')).toHaveTextContent(/venció/)
  expect(JSON.stringify(sessionStorage)).not.toMatch(/Carlos|Calle|@|tok_/)
  await click(/Pagar con tarjeta/)
  expect(screen.getByLabelText('Ciudad')).toHaveValue('')
  for (const box of await screen.findAllByRole('checkbox')) expect(box).not.toBeChecked()
  expect(gateway).not.toHaveBeenCalled()
})
it('checks the deadline again on pay even when the timer has not run', async () => {
  await summary()
  const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 901000)
  fireEvent.click(screen.getByRole('button', { name: /Pagar \$/ }))
  now.mockRestore()
  expect(gateway).not.toHaveBeenCalled()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(JSON.stringify(sessionStorage)).not.toContain('Calle')
})
it('keeps the shipping draft and original deadline when the catalog fails on reload', async () => {
  await form()
  fields()
  const until = JSON.parse(sessionStorage.getItem('loma.v1')!).until
  cleanup()
  fetcher.mockRejectedValueOnce(Error('offline'))
  open()
  await screen.findByText('Volver a consultar')
  fireEvent.click(screen.getByRole('button', { name: 'Río Cali' }))
  await click('Volver a consultar')
  expect(await screen.findByDisplayValue('Cali')).toBeVisible()
  expect(JSON.parse(sessionStorage.getItem('loma.v1')!).until).toBe(until)
  expect(screen.getByLabelText(/Número de tarjeta/)).toHaveValue('')
  type('date', '1/33')
  expect(screen.getByLabelText(/Vence/)).toHaveValue('01/33')
  expect(gateway).not.toHaveBeenCalled()
})
it('retains the original deadline across reloads and discards stale details on resume', async () => {
  await form()
  fields()
  const until = JSON.parse(sessionStorage.getItem('loma.v1')!).until
  cleanup()
  const now = jest.spyOn(Date, 'now').mockReturnValue(until - 20000)
  open()
  await screen.findByDisplayValue('Cali')
  type('city', 'Palmira')
  now.mockReturnValue(until)
  fireEvent(window, new Event('pageshow'))
  now.mockRestore()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(JSON.stringify(sessionStorage)).not.toContain('Palmira')
  expect(gateway).not.toHaveBeenCalled()
})
it('review to payment clears draft, preserves receipt access and sends no raw card', async () => {
  await summary()
  expect(JSON.stringify(sessionStorage)).not.toMatch(/424242|tok_test|cvc/)
  await click(/Pagar \$/)
  await screen.findByText('Pago aprobado')
  expect(gateway).toHaveBeenCalledTimes(1)
  const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 901000)
  fireEvent(window, new Event('pageshow'))
  now.mockRestore()
  expect(JSON.parse(sessionStorage.getItem('loma.v1')!).key).toBeTruthy()
  expect(JSON.stringify(sessionStorage)).not.toMatch(/@|Calle|tok_/)
  await click('Volver a la tienda')
  await screen.findByText('1 disponible')
  expect(sessionStorage.length).toBe(0)
})
it('keeps a payment under review recoverable while browsing and never charges again', async () => {
  remember({ step: 'sending', item: 'colina', key: 'demo' })
  gateway.mockResolvedValueOnce(reply({ ...result, status: 'REVIEW' }))
  open()
  await screen.findByText('Tu pago está en revisión')
  expect(screen.getByText(/requiere revisión manual/)).toBeVisible()
  await click('Volver a la tienda')
  await click('Río Cali')
  expect(screen.getByRole('heading', { name: 'Río Cali' })).toBeVisible()
  expect(screen.queryByRole('button', { name: /Pagar con tarjeta/ })).toBeNull()
  await click('English')
  expect(screen.getByRole('button', { name: 'View payment · San Antonio' })).toBeVisible()
  await click('Español')
  gateway.mockRejectedValueOnce(Error('offline'))
  await click('Ver pago · San Antonio')
  expect(await screen.findByRole('alert')).toHaveTextContent(/actualizar el estado/)
  expect(screen.getByText(/Tu pago está en revisión/)).toHaveTextContent(result.reference)
  await click('Ver pago · San Antonio')
  await screen.findByText('Pago aprobado')
  expect(screen.getByRole('dialog')).toHaveTextContent('San Antonio')
  expect(screen.getByRole('dialog')).toHaveTextContent(result.reference)
  expect(gateway).toHaveBeenCalledTimes(3)
  expect(fetcher.mock.calls.filter(([url]) => url.endsWith('/transactions'))).toHaveLength(0)
})
it.each(['form', 'summary'] as const)(
  'stops a restored %s if the last print was sold',
  async (step) => {
    remember(
      { step, item: 'colina' },
      {
        name: 'Demo',
        address: 'Calle 1',
        email: 'demo@example.org',
        city: 'Cali',
        installments: 1,
      },
    )
    fetcher.mockResolvedValueOnce(
      reply({ ...config, products: [{ ...products[0], stock: 0 }, ...products.slice(1)] }),
    )
    open()
    await screen.findByText('Agotado')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('button', { name: /Pagar con tarjeta/ })).toBeDisabled()
    expect(fetcher).toHaveBeenCalledTimes(1)
    await click('Río Cali')
    expect(screen.getByRole('button', { name: /Pagar con tarjeta/ })).toBeEnabled()
  },
)
it('recovers shipping only', async () => {
  remember({ step: 'summary', item: 'rio' }, { city: 'Cali' })
  open()
  expect(await screen.findByDisplayValue('Cali')).toBeVisible()
  await screen.findAllByRole('checkbox')
})
it.each(['SOLD_OUT', 'CHANGED'])('stops on %s', async (code) => {
  gateway.mockReturnValue(reply({ code }, 409))
  await summary()
  await click(/Pagar \$/)
  expect(await screen.findByRole('alert')).toHaveTextContent(/disponibilidad/)
  await screen.findByText('1 disponible')
})
it('handles a missing policy and retrying unavailable catalog', async () => {
  fetcher.mockRejectedValueOnce(Error('offline'))
  open()
  await click('Volver a consultar')
  await screen.findByText('1 disponible')
  fetcher.mockRejectedValueOnce(Error('offline'))
  await click(/Pagar con tarjeta/)
  expect(await screen.findByRole('alert')).toHaveTextContent('preparar el pago')
  type('city', 'Cali')
  expect(screen.getByRole('button', { name: 'Revisar compra' })).toBeDisabled()
  await click('Volver a intentar')
  expect(await screen.findAllByRole('checkbox')).toHaveLength(2)
  expect(screen.getByDisplayValue('Cali')).toBeVisible()
  const review = screen.getByRole('button', { name: 'Revisar compra' })
  expect(review).toBeDisabled()
  fields()
  expect(review).toBeEnabled()
  expect(gateway).not.toHaveBeenCalled()
})
it('focuses the incorrect delivery field before sending a card', async () => {
  await form()
  fields()
  const calls = fetcher.mock.calls.length
  type('name', 'A')
  type('email', 'invalid')
  await click('Revisar compra')
  expect(screen.getByLabelText(/Nombre de quien recibe/)).toHaveFocus()
  expect(await screen.findByRole('alert')).toHaveTextContent(/dos caracteres/)
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'English' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Check the name')
  expect(screen.getByLabelText(/Recipient/)).toHaveValue('A')
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Español' }))
  type('name', 'Li')
  expect(screen.queryByRole('alert')).toBeNull()
  await click('Revisar compra')
  expect(screen.getByLabelText('Correo electrónico')).toHaveFocus()
  type('email', 'qa@example.org')
  type('city', 'B')
  await click('Revisar compra')
  expect(screen.getByLabelText(/Ciudad/)).toHaveFocus()
  expect(fetcher).toHaveBeenCalledTimes(calls)
  type('city', 'Cali')
  await click('Revisar compra')
  await screen.findByText('Revisa tu compra')
})
it('distinguishes network interruption before tokenization from a rejected card', async () => {
  await form()
  fields()
  fetcher.mockRejectedValueOnce(new TypeError('Failed to fetch'))
  await click('Revisar compra')
  expect(await screen.findByRole('alert')).toHaveTextContent('No se creó ningún pedido')
  expect(screen.getByLabelText(/Número de tarjeta/)).toHaveValue('')
  expect(screen.getByDisplayValue('Cali')).toBeVisible()
  expect(gateway).not.toHaveBeenCalled()
})
it.each([422, 429, 503])(
  'explains tokenization HTTP %i before creating an order',
  async (code) => {
    await form()
    fields()
    fetcher.mockResolvedValueOnce(reply({}, code))
    await click('Revisar compra')
    expect(await screen.findByRole('alert')).toHaveTextContent(
      code === 422 ? 'validar la tarjeta' : 'El servicio de pagos no está disponible',
    )
    expect(screen.getByLabelText(/Número de tarjeta/)).toHaveValue('')
    expect(gateway).not.toHaveBeenCalled()
  },
)
it('keeps the form after a tokenization error', async () => {
  await form()
  fields()
  fetcher.mockRejectedValueOnce(Error('offline'))
  await click('Revisar compra')
  expect(await screen.findByRole('alert')).toHaveTextContent(/validar/)
})
it('recovers from gateway and transport delays without repeating purchase', async () => {
  gateway
    .mockRejectedValueOnce(Error('timeout'))
    .mockResolvedValueOnce(reply({ ...result, status: 'PENDING' }))
  await summary()
  await click(/Pagar \$/)
  await waitFor(() => expect(gateway).toHaveBeenCalledTimes(2))
  await screen.findByText('Pago aprobado', {}, { timeout: 4000 })
})
it('stops before paying if tab recovery is unavailable', async () => {
  await summary()
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw Error('quota')
  })
  await click(/Pagar \$/)
  await screen.findByRole('alert')
  expect(gateway).not.toHaveBeenCalled()
})
it('recovers an unknown receipt status by checking the same attempt', async () => {
  remember({ step: 'sending', item: 'colina', key: 'same-attempt' })
  gateway.mockResolvedValueOnce(reply({ ...result, status: 'UNKNOWN' }))
  open()
  await screen.findByText('Pago aprobado', {}, { timeout: 4000 })
  expect(gateway).toHaveBeenCalledTimes(2)
  expect(
    fetcher.mock.calls.filter(([url]) => url.includes('/transactions')).map(([url]) => url),
  ).toEqual(['/api/transactions/status', '/api/transactions/status'])
})
it('handles corrupt storage and expired information', () => {
  sessionStorage.setItem('loma.v1', '{')
  expect(draft()).toEqual({})
  expect(makeStore().getState().purchase.step).toBe('shop')
})
it('blocks card submission when the key cannot be imported', async () => {
  jest.mocked(importSPKI).mockRejectedValueOnce(Error('Invalid key'))
  open()
  await click(/Pagar con tarjeta/)
  expect(await screen.findByRole('alert')).toHaveTextContent('preparar el pago')
  expect(screen.getByRole('button', { name: 'Revisar compra' })).toBeDisabled()
  expect(fetcher.mock.calls.some(([url]) => url.endsWith('/tokens/cards'))).toBe(false)
  await click('Volver a intentar')
  expect(await screen.findAllByRole('checkbox')).toHaveLength(2)
})
it('rejects broken token or policy contracts', async () => {
  fetcher.mockResolvedValueOnce(reply({ data: {} }))
  await expect(
    tokenize(config, sample, await importSPKI('fixture', 'RSA-OAEP-256')),
  ).rejects.toThrow('TOKEN')
  fetcher.mockResolvedValueOnce(reply({ data: { ...data, presigned_acceptance: {} } }))
  await expect(policies(config)).rejects.toThrow()
})
const sample = {
  number: '4242424242424242',
  card_holder: 'Demo',
  exp_month: '12',
  exp_year: '34',
  cvc: '123',
}
it('recognizes card prefixes and supports the last day of expiry', () => {
  expect(brand('2221')).toBe('Mastercard')
  expect(brand('55')).toBe('Mastercard')
  expect(brand('34')).toBe('Amex')
  expect(brand('37')).toBe('Amex')
  for (const prefix of ['300', '305', '3095', '36', '38', '39'])
    expect(brand(prefix)).toBe('Diners Club')
  for (const prefix of ['3', '306', '309', '3096', '2220', '2721']) expect(brand(prefix)).toBe('')
  expect(brand('4')).toBe('VISA')
  expect(validate(sample, new Date(2034, 11, 31))).toBe('')
  expect(validate(sample, new Date(2035, 0, 1))).toBeTruthy()
})
it.each([
  { number: '4000000000000002' },
  { number: '1234' },
  { number: '4242424242424243' },
  { exp_month: '13' },
  { exp_year: 'ab' },
  { cvc: 'xx' },
  { card_holder: '' },
])('validates %p', (diff) => expect(validate({ ...sample, ...diff })).toBeTruthy())
it('keeps the key until the server confirms that no order was created', async () => {
  jest.useFakeTimers()
  remember({ step: 'sending', item: 'rio', key: 'lost' })
  gateway
    .mockResolvedValueOnce(reply({ code: 'MISSING' }, 404))
    .mockResolvedValueOnce(reply({ code: 'CLOSED' }, 409))
  open()
  await act(() => jest.advanceTimersByTimeAsync(1000))
  expect(sessionStorage.getItem('loma.v1')).toContain('lost')
  await act(() => jest.advanceTimersByTimeAsync(1100))
  expect(screen.getByRole('alert')).toHaveTextContent('No se creó el pedido')
  expect(screen.getByRole('heading')).toHaveTextContent('Río Cali')
  expect(JSON.parse(sessionStorage.getItem('loma.v1')!)).toEqual({ item: 'rio' })
  expect(fetcher.mock.calls.some(([url]) => url.endsWith('/transactions'))).toBe(false)
})
it('reports an interrupted status check and resumes the same payment', async () => {
  jest.useFakeTimers()
  remember({ step: 'status', key: 'test', item: 'colina' })
  gateway.mockRejectedValue(new TypeError('offline'))
  open()
  await act(() => jest.advanceTimersByTimeAsync(32000))
  expect(screen.getByRole('alert')).toHaveTextContent('No pudimos actualizar el estado')
  expect(gateway).toHaveBeenCalledTimes(5)
  gateway.mockResolvedValueOnce(reply(result))
  await click('Consultar estado')
  await act(() => jest.advanceTimersByTimeAsync(2500))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByText('Pago aprobado')).toBeVisible()
  expect(fetcher.mock.calls.some(([url]) => url.endsWith('/transactions'))).toBe(false)
})
it('lets users request another status after bounded polling', async () => {
  jest.useFakeTimers()
  remember({ step: 'status', key: 'test', item: 'colina' })
  gateway.mockResolvedValue(reply({ ...result, status: 'PENDING' }))
  open()
  await act(() => jest.advanceTimersByTimeAsync(32000))
  expect(screen.queryByRole('alert')).toBeNull()
  await click('Consultar estado')
  expect(screen.getByRole('button', { name: 'Consultando…' })).toBeDisabled()
  await act(() => jest.advanceTimersByTimeAsync(2500))
  expect(gateway.mock.calls.length).toBeGreaterThan(5)
})
