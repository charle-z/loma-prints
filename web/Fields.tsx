import type { Message } from './es'
import { useState, useEffect, useCallback, FormEvent } from 'react'
import { useSelector } from 'react-redux'
import { Checkout, Product, total, money } from '../shared/checkout'
import { ApiError, type Gateway, preparePayment, tokenize, validate } from './client'
import { draft, remember, StateView } from './store'
import { useLocale } from './language'
import { useCardInput } from './useCardInput'
import {
  field,
  expiry,
  firstMissing,
  missingSection,
  deliveryDraft,
  readCheckout,
} from './checkoutForm'

type Props = {
  product: Product
  gateway: Gateway
  review: (order: Checkout) => void
  expired: () => boolean
}
export function Fields({ product, gateway, review, expired }: Props) {
  const { t, en } = useLocale()
  const [payment, setPayment] = useState<Awaited<ReturnType<typeof preparePayment>> | null>()
  const [error, show] = useState<Message | ReturnType<typeof validate>>('')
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
  const [missing, setMissing] = useState<Message | ''>('missingCard')
  const onExpiry = useCallback(() => {
    setMissing('missingCard')
    show('cardExpired')
  }, [])
  const { form, issuer, updateNumber, cardNumber, clearCard } = useCardInput(onExpiry)
  const [customer] = useState(draft)
  const state = useSelector((s: StateView) => s.purchase)
  useEffect(() => {
    if (payment !== undefined) return
    let live = true
    preparePayment(gateway)
      .then((t) => {
        if (live) setPayment(t)
      })
      .catch(() => {
        if (live) setPayment(null)
      })
    return () => {
      live = false
    }
  }, [gateway, payment])
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!payment || missing || busy || expired()) return
    const f = e.currentTarget
    const data = readCheckout(f, cardNumber(f))
    if (data.issue) {
      show(data.issue)
      field(f, data.issue.field).focus()
      return
    }
    const { card, person, installments } = data
    setBusy(true)
    show('')
    try {
      const request = tokenize(gateway, card, payment.key)
      clearCard(f)
      setMissing('missingCard')
      const token = await request
      if (!f.isConnected || expired()) return
      remember(state, { ...person, installments })
      review({
        customer: person,
        product: product.id,
        quoted: total(product),
        token,
        installments,
        acceptance: payment.terms[0].acceptance_token,
        personal: payment.terms[1].acceptance_token,
      })
    } catch (e) {
      if (e instanceof ApiError && e.code === 'UNAVAILABLE') return show('serviceUnavailable')
      const disconnected =
        e instanceof TypeError ||
        (e instanceof Error && ['TimeoutError', 'AbortError'].includes(e.name))
      show(disconnected ? 'connectionFailed' : 'tokenFailed')
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      ref={form}
      method="post"
      noValidate
      autoComplete="off"
      onSubmit={submit}
      onChange={(e) => {
        const target = e.target
        if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) return
        setMissing(missingSection(e.currentTarget))
        if (target.name === problem?.field) show('')
        const delivery = deliveryDraft(e.currentTarget, target.name)
        if (delivery) remember(state, delivery)
      }}
    >
      <h2 id="heading" tabIndex={-1}>
        {t('paymentAndShipping')}
      </h2>
      <p className="hint">{t('testHint')}</p>
      <details>
        <summary>{t('testCards')}</summary>
        <p>
          Visa · {t('approvedExample')} · 4242 4242 4242 4242
          <br />
          Visa · {t('declinedExample')} · 4111 1111 1111 1111
          <br />
          {t('exampleHint')}
        </p>
      </details>
      <fieldset disabled={busy}>
        <legend>{t('creditCard')}</legend>
        <label>
          {t('cardNumber')}{' '}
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
        {issuer && issuer !== 'VISA' && problem?.field !== 'card' && (
          <p role="status" className="hint">
            {t('useTestVisa')}
          </p>
        )}
        <div className="pair">
          <label>
            {t('expires')}
            <input
              name="date"
              {...invalid('date')}
              required
              placeholder={t('expiryFormat')}
              maxLength={5}
              autoComplete="off"
              inputMode="numeric"
              onBlur={({ currentTarget }) => {
                currentTarget.value = expiry(currentTarget.value)
              }}
              onChange={(e) => {
                if (e.target.selectionStart !== e.target.value.length) return
                e.target.value = expiry(e.target.value)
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
            {t('holder')}
            <input
              {...invalid('holder')}
              required
              name="holder"
              maxLength={70}
              autoComplete="off"
            />
          </label>
          <label>
            {t('paymentPlan')}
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
        <legend>{t('delivery')}</legend>
        <label>
          {t('recipient')}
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
          {t('email')}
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
          {t('city')}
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
          {t('address')}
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
        {payment === null && (
          <div role="alert">
            <p>{t('termsFailed')}</p>
            <button type="button" className="edit" onClick={() => setPayment(undefined)}>
              {t('loadTerms')}
            </button>
          </div>
        )}
        {payment?.terms.map((term, i) => (
          <label className="consent" key={term.permalink + i}>
            <input required type="checkbox" />
            <span>
              {t(i ? 'authorize' : 'accept')}
              <a href={term.permalink} target="_blank" rel="noopener noreferrer">
                {t(i ? 'privacy' : 'terms')}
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
        <div>
          <strong>{money(total(product), en)} COP</strong>
          {missing && payment && !busy && (
            <button
              type="button"
              className="missing"
              onClick={() => firstMissing(form.current!)?.focus()}
            >
              {t(missing)}
            </button>
          )}
        </div>
        <button className="cta" disabled={!payment || busy || !!missing}>
          {t(busy ? 'checkingCard' : 'review')}
        </button>
      </div>
    </form>
  )
}
