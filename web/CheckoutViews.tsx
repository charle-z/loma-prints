import { useState, useEffect, useRef, ReactNode } from 'react'
import { useSelector } from 'react-redux'
import { Product, Checkout, money } from '../shared/checkout'
import { usePaymentStatus } from './usePaymentStatus'
import { StateView, draft } from './store'
import type { Message } from './es'
import { Switch, useLocale } from './language'
import { size, Ticket } from './Print'

export function Sheet({
  children,
  close,
  step,
}: {
  children: ReactNode
  close?: () => void
  step: string
}) {
  const { t } = useLocale()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    el.querySelector('h2')?.focus()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby="heading"
      className={step}
      closedby={close ? 'closerequest' : 'none'}
      onClose={({ currentTarget }) => {
        if (!currentTarget.isConnected || currentTarget.open) return
        if (step === 'status') currentTarget.showModal()
        else close?.()
      }}
      onCancel={(e) => {
        e.preventDefault()
        close?.()
      }}
    >
      <div className="bar">
        <span>
          <b>Loma</b> · {t('sandbox')}
        </span>
        <Switch />
        {close && (
          <button onClick={close} aria-label={t('close')}>
            ×
          </button>
        )}
      </div>
      {children}
    </dialog>
  )
}
export function Summary({
  product,
  name,
  customer: currentCustomer,
  installments: currentPlan,
  amount,
  pay,
  edit,
  error,
}: {
  product: Product
  name: string
  customer?: Checkout['customer']
  installments?: number
  amount?: number
  pay: () => void
  edit: () => void
  error: Message | ''
}) {
  const { t, en } = useLocale()
  const [saved] = useState(draft)
  const customer = currentCustomer ?? saved
  const installments = currentPlan ?? saved.installments
  return (
    <>
      <h2 tabIndex={-1} id="heading">
        {t('summary')}
      </h2>
      <div className="thumb">
        <img width="70" height="52" src={'/' + product.id + '.webp'} alt="" />
        <p>
          <b>{name}</b>
          <br />
          {size}
          <br />
          {installments === 1 ? t('once') : installments + t('installments')}
        </p>
      </div>
      <p>
        <strong>
          {t('shipTo')} {customer.name}
        </strong>
        <br />
        {customer.address}, {customer.city}
        <br />
        {customer.email}
      </p>
      <Ticket product={product} />
      {error && <p role="alert">{t(error)}</p>}
      {amount !== undefined ? (
        <>
          <button className="cta" onClick={pay}>
            {t('pay')} {money(amount, en)}
          </button>
          <button className="edit" onClick={edit}>
            {t('edit')}
          </button>
        </>
      ) : (
        <>
          <p role="status">{t('reenterCard')}</p>
          <button className="cta" onClick={edit}>
            {t('enterCard')}
          </button>
        </>
      )}
    </>
  )
}

export function PaymentStatus({
  name,
  onClosed,
  home,
}: {
  name: string
  onClosed: () => void
  home: () => void
}) {
  const { t, en } = useLocale()
  const { step, key, receipt } = useSelector((s: StateView) => s.purchase)
  const result = receipt?.status ?? 'PENDING'
  const detail =
    result === 'REVIEW'
      ? 'manualReview'
      : result === 'PENDING'
        ? 'waiting'
        : result === 'APPROVED'
          ? 'assigned'
          : 'released'
  const { checking, unavailable, retry } = usePaymentStatus(
    step === 'status' && result === 'PENDING' ? key : undefined,
    !!receipt,
    onClosed,
  )

  return (
    <Sheet step="status" close={result === 'PENDING' ? undefined : () => home()}>
      <h2 tabIndex={-1} id="heading" aria-live="polite">
        {t(result)}
      </h2>
      {receipt && (
        <p className="receipt">
          <strong>
            {name} · {money(receipt.amount, en)} COP
          </strong>
          <br />
          {t('reference')} <code>{receipt.reference}</code>
        </p>
      )}
      {result === 'PENDING' && unavailable ? (
        <p role="alert">{t('statusUnavailable')}</p>
      ) : (
        <p>{t(detail)}</p>
      )}
      {result === 'PENDING' ? (
        <button className="cta" disabled={step === 'sending' || checking} onClick={retry}>
          {t(checking ? 'checking' : 'checkStatus')}
        </button>
      ) : (
        <button className="cta" onClick={() => home()}>
          {t('back')}
        </button>
      )}
    </Sheet>
  )
}
