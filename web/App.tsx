import { useState, useEffect, useRef, useCallback } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { posters, Checkout } from '../shared/checkout'
import { Sheet, Summary, PaymentStatus } from './CheckoutViews'
import { Fields } from './Fields'
import { catalog, transact, ApiError } from './client'
import { choose, enter, send, status, StateView, remember } from './store'
import type { Message } from './es'
import { Language, useLocale } from './language'
import { Print } from './Print'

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
  const { item, step, receipt, until, key } = useSelector((s: StateView) => s.purchase)
  const { data, failed, refresh } = useCatalog()
  const [error, setError] = useState<Message | ''>('')
  const [order, setOrder] = useState<Checkout>()
  const lock = useRef(false)
  const [preview, setPreview] = useState<string>()
  const [checkingReview, setCheckingReview] = useState(false)
  const art = posters.find((poster) => poster.id === (preview ?? item)) ?? posters[0]
  const paymentArt = posters.find((poster) => poster.id === receipt?.product) ?? art
  const product = data?.products.find((item) => item.id === art.id)
  useEffect(() => {
    if (product?.stock === 0 && (step === 'form' || step === 'summary')) dispatch(choose(item))
  }, [product, step, dispatch, item])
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
  async function viewStatus() {
    if (!key || checkingReview) return
    setCheckingReview(true)
    setError('')
    try {
      const current = await transact(key)
      dispatch(status(current))
      setPreview(undefined)
    } catch {
      setError('statusUnavailable')
    } finally {
      setCheckingReview(false)
    }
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
            <button className="cta" disabled={checkingReview} onClick={viewStatus}>
              {t(checkingReview ? 'checking' : 'viewStatus')} · {paymentArt.name}
            </button>
            <p className="note">
              {t('REVIEW')} · {receipt?.reference}
            </p>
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
      {step === 'form' && product && product.stock > 0 && data && (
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
      {step === 'summary' && product && product.stock > 0 && (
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
        <PaymentStatus name={paymentArt.name} onClosed={onClosed} home={home} />
      )}
    </>
  )
}
