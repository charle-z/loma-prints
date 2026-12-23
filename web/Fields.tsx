import { useState, useEffect, FormEvent } from 'react'
import { useSelector } from 'react-redux'
import {
  Checkout,
  Product,
  Shipping,
  total,
  money,
  looksLikeCard,
  validEmail,
  validShippingText,
} from '../shared/checkout'
import { type Gateway, policies, tokenize, validate } from './client'
import { draft, remember, StateView } from './store'
import { useLocale } from './language'
import { field, useCardInput } from './useCardInput'
const get = (f: HTMLFormElement, k: string) => field(f, k).value.trim()
const expiry = (value: string) => value.replace(/^(\d\d)(\d)/, '$1/$2')
function shipping(f: HTMLFormElement): Shipping {
  return {
    name: get(f, 'name'),
    email: get(f, 'email'),
    city: get(f, 'city'),
    address: get(f, 'address'),
  }
}
const shippingErrors = {
  name: 'Revisa el nombre. Escribe al menos dos caracteres.',
  city: 'Revisa la ciudad. Escribe al menos dos caracteres.',
  address:
    'Escribe al menos dos caracteres. Omite el teléfono y los datos de tarjeta. Si incluyes el código postal, sepáralo con una coma.',
}
type Props = {
  product: Product
  gateway: Gateway
  review: (order: Checkout) => void
  expired: () => boolean
}
export function Fields({ product, gateway, review, expired }: Props) {
  const { t, en } = useLocale()
  const [terms, setTerms] = useState<Awaited<ReturnType<typeof policies>> | null>()
  const [error, show] = useState<string | ReturnType<typeof validate>>('')
  const problem = typeof error === 'string' ? null : error
  const invalid = (name: string) =>
    problem?.field === name
      ? ({ 'aria-invalid': true, 'aria-describedby': 'payment-error' } as const)
      : {}
  const feedback = (...names: string[]) =>
    problem &&
    names.includes(problem.field) && (
      <p id="payment-error" role="alert">
        {t(problem.message)}
      </p>
    )
  const [busy, setBusy] = useState(false)
  const { form, issuer, updateNumber, cardNumber, clearCard } = useCardInput(show)
  const customer = draft()
  const state = useSelector((s: StateView) => s.purchase)
  useEffect(() => {
    if (terms !== undefined) return
    let live = true
    policies(gateway)
      .then((t) => {
        if (live) setTerms(t)
      })
      .catch(() => {
        if (live) setTerms(null)
      })
    return () => {
      live = false
    }
  }, [gateway, terms])
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!terms || busy || expired()) return
    const f = e.currentTarget
    const [exp_month, exp_year] = expiry(get(f, 'date')).split('/')
    const card = {
      number: cardNumber(f),
      card_holder: get(f, 'holder'),
      exp_month,
      exp_year,
      cvc: get(f, 'cvc'),
    }
    const issue = validate(card)
    if (issue) {
      show(issue)
      field(f, issue.field).focus()
      return
    }
    const person = shipping(f)
    if (!validEmail(person.email)) {
      show({
        field: 'email',
        message: 'Revisa el correo. Usa un formato como nombre@ejemplo.com.',
      })
      field(f, 'email').focus()
      return
    }
    for (const [name, message] of Object.entries(shippingErrors)) {
      if (validShippingText(get(f, name))) continue
      show({ field: name, message })
      field(f, name).focus()
      return
    }
    setBusy(true)
    show('')
    try {
      const request = tokenize(gateway, card)
      clearCard(f)
      const token = await request
      if (!f.isConnected || expired()) return
      const installments = Number(get(f, 'installments'))
      remember(state, { ...person, installments })
      review({
        customer: person,
        product: product.id,
        quoted: total(product),
        token,
        installments,
        acceptance: terms[0].acceptance_token,
        personal: terms[1].acceptance_token,
      })
    } catch (e) {
      const disconnected =
        e instanceof TypeError ||
        (e instanceof Error && ['TimeoutError', 'AbortError'].includes(e.name))
      show(
        disconnected
          ? 'No se pudo conectar con la pasarela. No se creó ningún pedido. Verifica tu conexión y vuelve a ingresar la tarjeta de prueba.'
          : 'No pudimos validar la tarjeta. Verifica los datos de prueba y vuelve a intentar.',
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      ref={form}
      method="post"
      autoComplete="off"
      onSubmit={submit}
      onChange={(e) => {
        const target = e.target
        if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) return
        if (target.name === problem?.field) show('')
        if (!['name', 'email', 'address', 'city', 'installments'].includes(target.name)) return
        const safeFields = Object.entries(shipping(e.currentTarget)).filter(
          ([, value]) => !looksLikeCard(value),
        )
        const installments = Number(get(e.currentTarget, 'installments'))
        remember(state, { ...Object.fromEntries(safeFields), installments })
      }}
    >
      <h2 id="heading" tabIndex={-1}>
        {t('Pago y envío')}
      </h2>
      <p className="hint">{t('Usa los números de ejemplo y una dirección ficticia.')}</p>
      <details>
        <summary>{t('Ver tarjetas de prueba')}</summary>
        <p>
          Visa · {t('Aprobada')} · 4242 4242 4242 4242
          <br />
          Visa · {t('Rechazada')} · 4111 1111 1111 1111
          <br />
          {t('Usa una fecha futura y tres dígitos de seguridad.')}
        </p>
      </details>
      <fieldset disabled={busy}>
        <legend>{t('Tarjeta de crédito')}</legend>
        <label>
          {t('Número de tarjeta')}{' '}
          <strong className="issuer" data-network={issuer} aria-live="polite">
            {issuer}
          </strong>
          <input
            name="card"
            {...invalid('card')}
            type="text"
            spellCheck={false}
            autoComplete="off"
            required
            inputMode="numeric"
            placeholder="0000 0000 0000 0000"
            onChange={(e) => updateNumber(e.currentTarget)}
          />
        </label>
        {feedback('card')}
        {issuer === 'Mastercard' && problem?.field !== 'card' && (
          <p role="status" className="hint">
            {t('Reconocimos tu Mastercard. Para esta prueba, elige una Visa de ejemplo.')}
          </p>
        )}
        <div className="pair">
          <label>
            {t('Vence')}
            <input
              name="date"
              {...invalid('date')}
              required
              pattern="[0-9]{2}/?[0-9]{2}"
              placeholder={t('MM/AA')}
              maxLength={5}
              autoComplete="off"
              inputMode="numeric"
              onBlur={({ currentTarget }) => {
                currentTarget.value = expiry(currentTarget.value)
              }}
              onChange={(e) => {
                if (e.target.selectionStart !== e.target.value.length) return
                e.target.value = expiry(
                  e.target.value.replace(/^(\d)\//, '0$1/').replace(/\D/g, ''),
                )
              }}
            />
          </label>
          <label>
            CVC
            <input
              name="cvc"
              {...invalid('cvc')}
              type="password"
              autoComplete="off"
              required
              maxLength={3}
              inputMode="numeric"
              placeholder="•••"
            />
          </label>
        </div>
        {feedback('date', 'cvc')}
        <div className="pair owner">
          <label>
            {t('Nombre en la tarjeta')}
            <input
              {...invalid('holder')}
              required
              name="holder"
              maxLength={70}
              autoComplete="off"
            />
          </label>
          <label>
            {t('Cuotas')}
            <select name="installments" defaultValue={customer.installments || 1}>
              {[1, 2, 3, 6, 12, 18, 24, 36].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
        </div>
        {feedback('holder')}
      </fieldset>
      <fieldset disabled={busy}>
        <legend>{t('Envío en Colombia')}</legend>
        <label>
          {t('Nombre de quien recibe')}
          <input
            required
            autoComplete="name"
            {...invalid('name')}
            name="name"
            maxLength={90}
            defaultValue={customer.name}
          />
        </label>
        {feedback('name')}
        <label>
          {t('Correo electrónico')}
          <input
            required
            type="email"
            {...invalid('email')}
            name="email"
            autoComplete="email"
            maxLength={150}
            defaultValue={customer.email}
          />
        </label>
        {feedback('email')}
        <label>
          {t('Ciudad')}
          <input
            required
            autoComplete="address-level2"
            {...invalid('city')}
            name="city"
            maxLength={90}
            defaultValue={customer.city}
          />
        </label>
        {feedback('city')}
        <label>
          {t('Dirección de entrega')}
          <input
            required
            autoComplete="street-address"
            {...invalid('address')}
            name="address"
            maxLength={90}
            defaultValue={customer.address}
          />
        </label>
        {feedback('address')}
        {terms === null && (
          <div role="alert">
            <p>{t('No cargaron los documentos.')}</p>
            <button type="button" className="edit" onClick={() => setTerms(undefined)}>
              {t('Volver a cargar los documentos')}
            </button>
          </div>
        )}
        {terms?.map((term, i) => (
          <label className="consent" key={term.permalink + i}>
            <input required type="checkbox" />
            <span>
              {t(i ? 'Autorizo el ' : 'Acepto los ')}
              <a href={term.permalink} target="_blank" rel="noopener noreferrer">
                {t(i ? 'tratamiento de datos personales' : 'términos del servicio')}
              </a>
              .
            </span>
          </label>
        ))}
      </fieldset>
      {typeof error === 'string' && error && (
        <p
          role="alert"
          ref={(el) => {
            el?.scrollIntoView?.({ block: 'nearest' })
          }}
        >
          {t(error)}
        </p>
      )}
      <div className="next">
        <strong>{money(total(product), en)} COP</strong>
        <button className="cta" disabled={!terms || busy}>
          {t(busy ? 'Validando tarjeta…' : 'Revisar compra')}
        </button>
      </div>
    </form>
  )
}
