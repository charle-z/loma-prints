import { useState, useEffect, useRef, useCallback, ReactNode } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { posters, Product, Checkout, money } from '../shared/checkout'
import { usePaymentStatus } from './usePaymentStatus'
import { Fields } from './Fields'
import { catalog, transact, ApiError } from './client'
import { choose, enter, send, status, StateView, remember, draft } from './store'
import type { Message } from './es'
import { Language, Switch, useLocale } from './language'
import { Print, size, Ticket } from './Print'
function Sheet({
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
export default function App() {
  return (
    <Language>
      <Shop />
    </Language>
  )
}
function useCatalog() {
  const [data, setData] = useState<Awaited<ReturnType<typeof catalog>>>()
  const [failed, setFailed] = useState(false)
  const [version, setVersion] = useState(0)
  const refresh = useCallback(() => {
    setData(undefined)
    setFailed(false)
    setVersion((n) => n + 1)
  }, [])
  useEffect(() => {
    let live = true
    catalog()
      .then((d) => {
        if (live) setData(d)
      })
      .catch(() => {
        if (live) setFailed(true)
      })
    return () => {
      live = false
    }
  }, [version])
  return { data, failed, refresh }
}
function useExpiry(until: number | undefined, expired: () => boolean) {
  useEffect(() => {
    if (!until) return
    const timer = window.setTimeout(expired, Math.max(0, until - Date.now()))
    window.addEventListener('pageshow', expired)
    window.addEventListener('focus', expired)
    document.addEventListener('visibilitychange', expired)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pageshow', expired)
      window.removeEventListener('focus', expired)
      document.removeEventListener('visibilitychange', expired)
    }
  }, [until, expired])
}

function Shop() {
  const { t } = useLocale()
  const dispatch = useDispatch()
  const { item, step, receipt, until } = useSelector((s: StateView) => s.purchase)
  const { data, failed, refresh } = useCatalog()
  const [error, setError] = useState<Message | ''>('')
  const [order, setOrder] = useState<Checkout>()
  const lock = useRef(false)
  const [preview, setPreview] = useState<string>()
  const art = posters.find((poster) => poster.id === (preview ?? item)) ?? posters[0]
  const product = data?.products.find((item) => item.id === art.id)
  const payButton = useRef<HTMLButtonElement>(null)
  const restoreFocus = useRef(false)
  useEffect(() => {
    if (step !== 'shop') restoreFocus.current = true
    else if (restoreFocus.current && product) {
      payButton.current?.focus()
      restoreFocus.current = false
    }
  }, [step, product])
  const expired = useCallback(() => {
    if (!until || lock.current || Date.now() < until) return false
    setOrder(undefined)
    dispatch(choose(item))
    setError('expired')
    return true
  }, [until, dispatch, item])
  useExpiry(until, expired)
  const onClosed = useCallback(() => {
    lock.current = false
    dispatch(choose(item))
    setError('notCreated')
    refresh()
  }, [dispatch, item, refresh])
  function home(message: Message | '' = '') {
    lock.current = false
    setOrder(undefined)
    setError(message)
    if (receipt?.status === 'REVIEW') setPreview(item)
    else dispatch(choose(art.id))
    if (message || step === 'status') refresh()
  }
  function select(id: string) {
    if (data) setError('')
    dispatch(choose(id))
  }
  function edit() {
    if (expired()) return
    setOrder(undefined)
    dispatch(enter('form'))
  }
  async function pay() {
    if (!order || lock.current || expired()) return
    const id = crypto.randomUUID()
    if (!remember({ item, step: 'sending', key: id })) {
      setError('enableStorage')
      return
    }
    lock.current = true
    setError('')
    dispatch(send(id))
    setOrder(undefined)
    try {
      dispatch(status(await transact(id, order)))
    } catch (e) {
      if (e instanceof ApiError && ['INVALID', 'INVALID_KEY'].includes(e.code)) home('checkOrder')
      else if (e instanceof ApiError && ['SOLD_OUT', 'CHANGED'].includes(e.code))
        home('unavailable')
      else dispatch(status(undefined))
    }
  }
  return (
    <>
      <Print
        art={art}
        product={product}
        select={preview ? setPreview : step === 'shop' ? select : undefined}
        error={step === 'summary' && product ? '' : error}
      >
        {preview ? (
          <>
            <button className="cta" onClick={() => setPreview(undefined)}>
              {t('viewStatus')}
            </button>
            <p className="note">{t('REVIEW')}</p>
          </>
        ) : product ? (
          <>
            <button
              className="cta"
              ref={payButton}
              disabled={!product.stock || step !== 'shop'}
              onClick={() => {
                setError('')
                dispatch(enter('form'))
              }}
            >
              {t('payByCard')} <span aria-hidden="true">→</span>
            </button>
            <p className="note">{t('sandbox')}</p>
          </>
        ) : failed ? (
          <>
            <p role="alert">{t('stockUnavailable')}</p>
            <button className="edit" onClick={refresh}>
              {t('retry')}
            </button>
          </>
        ) : (
          <p role="status">{t('loadingStock')}</p>
        )}
      </Print>
      {step === 'form' && product && data && (
        <Sheet step={step} key={step} close={() => home()}>
          <Fields
            product={product}
            gateway={data}
            expired={expired}
            review={(checkout) => {
              setError('')
              setOrder(checkout)
              dispatch(enter('summary'))
            }}
          />
        </Sheet>
      )}
      {step === 'summary' && product && (
        <Sheet step={step} key={step} close={() => home()}>
          <Summary
            product={product}
            name={art.name}
            error={error}
            customer={order?.customer}
            installments={order?.installments}
            amount={order?.quoted}
            pay={pay}
            edit={edit}
          />
        </Sheet>
      )}
      {!preview && (step === 'status' || step === 'sending') && (
        <PaymentStatus name={art.name} onClosed={onClosed} home={home} />
      )}
    </>
  )
}
function Summary({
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

function PaymentStatus({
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
          ? 'reserved'
          : 'released'
  const { checking, retry } = usePaymentStatus(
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
      <p>{t(detail)}</p>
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
