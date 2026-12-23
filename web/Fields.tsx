import { useState, useEffect, useRef, FormEvent } from 'react'
import { useSelector } from 'react-redux'
import { regexes } from 'zod/v4/core'
import { Checkout, Product, Shipping, total, money, looksLikeCard } from '../shared/checkout'
import { brand, type Gateway, policies, tokenize, validate } from './client'
import { draft, remember, StateView } from './store'
import { useLocale } from './language'
const field = (form: HTMLFormElement, key: string) =>
  form.elements.namedItem(key) as HTMLInputElement
const get = (f: HTMLFormElement, k: string) => field(f, k).value.trim()
const cardFields = ['card', 'holder', 'date', 'cvc']
const idleMs = 5 * 60 * 1000
const maskMs = 10000
function formatNumber(input: HTMLInputElement, prior: string) {
  const value = input.value
  const caret = input.selectionStart ?? value.length
  // Unchanged masked digits before the edit align from the start, those after it from the end.
  const raw = value.replace(/•/g, (_, i: number) =>
    prior.charAt(i < caret ? i : prior.length - (value.length - i)),
  )
  const left = raw.slice(0, caret).replace(/\D/g, '').length
  const digits = raw.replace(/\D/g, '').slice(0, 16)
  const formatted = digits.replace(/(.{4})(?=.)/g, '$1 ')
  if (formatted !== value) {
    input.value = formatted
    const pos = left + Math.max(0, Math.floor((left - 1) / 4))
    input.setSelectionRange(pos, pos)
  }
  return digits
}
function shipping(f: HTMLFormElement): Shipping {
  return {
    name: get(f, 'name'),
    email: get(f, 'email'),
    city: get(f, 'city'),
    address: get(f, 'address'),
  }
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
  const [busy, wait] = useState(false)
  const [issuer, setIssuer] = useState('')
  const form = useRef<HTMLFormElement>(null)
  const concealed = useRef('')
  function conceal(input: HTMLInputElement) {
    if (!input.value || concealed.current) return
    const { selectionStart, selectionEnd } = input
    concealed.current = input.value
    const split = input.value.length === 19 ? 15 : input.value.length
    input.value = input.value.slice(0, split).replace(/\d/g, '•') + input.value.slice(split)
    if (input === document.activeElement) input.setSelectionRange(selectionStart, selectionEnd)
  }
  function clearCard(f: HTMLFormElement) {
    concealed.current = ''
    for (const key of cardFields) field(f, key).value = ''
    setIssuer('')
  }
  const customer = draft()
  const state = useSelector((s: StateView) => s.purchase)
  useEffect(() => {
    const f = form.current!
    const input = field(f, 'card')
    const mask = () => conceal(input)
    let timer = 0
    let maskTimer = 0
    let deadline = 0
    function discard() {
      window.clearTimeout(timer)
      if (!cardFields.some((key) => field(f, key).value)) return
      clearCard(f)
      show('Por seguridad, vuelve a ingresar los datos de la tarjeta.')
    }
    function edited(e: Event) {
      if (e.target === input) {
        window.clearTimeout(maskTimer)
        maskTimer = window.setTimeout(mask, maskMs)
      }
      window.clearTimeout(timer)
      deadline = Date.now() + idleMs
      timer = window.setTimeout(discard, idleMs)
    }
    function checkExpiry() {
      if (document.hidden) mask()
      if (deadline && Date.now() >= deadline) discard()
    }
    input.addEventListener('blur', mask)
    window.addEventListener('blur', mask)
    f.addEventListener('input', edited)
    window.addEventListener('pagehide', discard)
    document.addEventListener('visibilitychange', checkExpiry)
    return () => {
      window.clearTimeout(timer)
      window.clearTimeout(maskTimer)
      input.removeEventListener('blur', mask)
      window.removeEventListener('blur', mask)
      f.removeEventListener('input', edited)
      window.removeEventListener('pagehide', discard)
      document.removeEventListener('visibilitychange', checkExpiry)
    }
  }, [])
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
    const [exp_month, exp_year] = get(f, 'date').split('/')
    const card = {
      number: (concealed.current || get(f, 'card')).replaceAll(' ', ''),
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
    if (!regexes.email.test(person.email)) {
      show({
        field: 'email',
        message: 'Revisa el correo. Usa un formato como nombre@ejemplo.com.',
      })
      field(f, 'email').focus()
      return
    }
    if (Object.values(person).some((x) => x.length < 3 || /[<>]/.test(x) || looksLikeCard(x))) {
      show('Revisa los datos de entrega.')
      return
    }
    wait(true)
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
    } catch {
      show('No pudimos validar la tarjeta. Verifica los datos de prueba y vuelve a intentar.')
    } finally {
      wait(false)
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
        const person = shipping(e.currentTarget)
        const installments = Number(get(e.currentTarget, 'installments'))
        remember(
          state,
          Object.values(person).some(looksLikeCard) ? undefined : { ...person, installments },
        )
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
            onChange={(e) => {
              const digits = formatNumber(e.currentTarget, concealed.current)
              concealed.current = ''
              setIssuer(brand(digits))
              if (document.activeElement !== e.currentTarget) conceal(e.currentTarget)
            }}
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
              pattern="[0-9]{2}/[0-9]{2}"
              placeholder={t('MM/AA')}
              maxLength={5}
              autoComplete="off"
              inputMode="numeric"
              onChange={(e) => {
                e.target.value = e.target.value.replace(/\D/g, '').replace(/^(\d\d)(\d)/, '$1/$2')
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
            name="name"
            maxLength={90}
            defaultValue={customer.name}
          />
        </label>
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
            name="city"
            maxLength={90}
            defaultValue={customer.city}
          />
        </label>
        <label>
          {t('Dirección de entrega')}
          <input
            required
            autoComplete="street-address"
            name="address"
            maxLength={90}
            defaultValue={customer.address}
          />
        </label>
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
