import { useState, useEffect, useRef, useCallback, ReactNode } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { posters, Product, Checkout, Status, money, total } from '../shared/checkout'
import { usePaymentStatus } from './usePaymentStatus'
import { Fields } from './Fields'
import { catalog, transact, ApiError } from './client'
import { choose, enter, send, status, StateView, remember, draft } from './store'
import { Language, Switch, useLocale } from './language'
const size = '40 × 30 cm'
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
          <b>Loma</b> · {t('Compra de prueba')}
        </span>
        <Switch />
        {close && (
          <button onClick={close} aria-label={t('Cerrar')}>
            ×
          </button>
        )}
      </div>
      {children}
    </dialog>
  )
}
function Gallery({
  art,
  select,
}: {
  art: (typeof posters)[number]
  select?: (id: string) => void
}) {
  const { t } = useLocale()
  return (
    <section className="gallery" aria-label={t('Elige la fotografía')}>
      <figure>
        <img
          className="photo"
          src={'/' + art.id + '.webp'}
          alt={t(art.caption)}
          fetchPriority="high"
          width="864"
          height={art.id === 'colina' ? 578 : 648}
        />
        <figcaption>
          {t('Foto de')}{' '}
          <a href={art.source} rel="noreferrer" target="_blank">
            {art.author}
          </a>
          <a className="license" href={art.terms} rel="noreferrer" target="_blank">
            {art.license}
          </a>
        </figcaption>
      </figure>
      <div className="selector">
        {posters.map((x) => (
          <button
            key={x.id}
            aria-pressed={art.id === x.id}
            aria-label={x.name}
            disabled={!select}
            onClick={() => select?.(x.id)}
          >
            <img src={'/' + x.id + '.webp'} alt="" width="80" height="56" />
            <span>{x.name}</span>
          </button>
        ))}
      </div>
    </section>
  )
}
function Ticket({ p }: { p: Product }) {
  const { t, en } = useLocale()
  return (
    <dl>
      <div>
        <dt>{t('1 afiche')}</dt>
        <dd>{money(p.price, en)}</dd>
      </div>
      <div>
        <dt>{t('Tarifa base')}</dt>
        <dd>{money(p.fee, en)}</dd>
      </div>
      <div>
        <dt>{t('Envío nacional')}</dt>
        <dd>{money(p.shipping, en)}</dd>
      </div>
      <div>
        <dt>{t('Total COP')}</dt>
        <dd>{money(total(p), en)}</dd>
      </div>
    </dl>
  )
}
const copy = new Map(
  Object.entries({
    APPROVED: 'Pago aprobado',
    DECLINED: 'Pago rechazado',
    ERROR: 'El pago no se completó',
    VOIDED: 'Pago anulado',
    PENDING: 'Estamos confirmando tu pago',
    REVIEW: 'Tu pago está en revisión',
  } satisfies Record<Status, string>),
)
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
  const { t, en } = useLocale()
  const dispatch = useDispatch()
  const { item, step, receipt, until } = useSelector((s: StateView) => s.purchase)
  const { data, failed, refresh } = useCatalog()
  const [error, setError] = useState('')
  const [order, setOrder] = useState<Checkout>()
  const lock = useRef(false)
  const [preview, setPreview] = useState<string>()
  const art = posters.find((p) => p.id === (preview ?? item)) ?? posters[0]
  const p = data?.products.find((p) => p.id === art.id)
  const saved = step === 'summary' && !order ? draft() : undefined
  const customer = order?.customer ?? saved
  const installments = order?.installments ?? saved?.installments
  const expired = useCallback(() => {
    if (!until || lock.current || Date.now() < until) return false
    setOrder(undefined)
    dispatch(choose(item))
    setError('El tiempo para revisar la compra venció. Vuelve a ingresar tus datos.')
    return true
  }, [until, dispatch, item])
  useExpiry(until, expired)
  const onClosed = useCallback(() => {
    lock.current = false
    dispatch(choose(item))
    setError('No se creó el pedido. Puedes volver a intentarlo.')
    refresh()
  }, [dispatch, item, refresh])
  function home(message = '') {
    lock.current = false
    setOrder(undefined)
    setError(message)
    if (receipt?.status === 'REVIEW') setPreview(item)
    else dispatch(choose(art.id))
    refresh()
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
      setError('Habilita el almacenamiento de esta pestaña antes de pagar.')
      return
    }
    lock.current = true
    setError('')
    dispatch(send(id))
    setOrder(undefined)
    try {
      dispatch(status(await transact(id, order)))
    } catch (e) {
      if (e instanceof ApiError && ['INVALID', 'INVALID_KEY'].includes(e.code))
        home('Revisa los datos de la compra antes de volver a intentar.')
      else if (e instanceof ApiError && ['SOLD_OUT', 'CHANGED'].includes(e.code))
        home('Cambió la disponibilidad o el precio. Revisa el producto antes de continuar.')
      else dispatch(status(undefined))
    }
  }
  return (
    <>
      <header>
        <b>Loma</b>
        <span>{t('Fotografía de Cali')}</span>
        <Switch />
      </header>
      <main>
        <Gallery
          art={art}
          select={
            preview
              ? setPreview
              : step === 'shop'
                ? (id) => {
                    if (data) setError('')
                    dispatch(choose(id))
                  }
                : undefined
          }
        />
        <section className="description" aria-labelledby="place">
          <h1 id="place" aria-live="polite">
            {art.name}
          </h1>
          <p className="caption">{t(art.caption)}</p>
          <p className="spec">
            {size} · {t('Papel mate de 250 g · Sin marco')}
          </p>
          {error && (step !== 'summary' || !p) && <p role="alert">{t(error)}</p>}
          {p && (
            <>
              <p className="stock">
                {p.stock === 0
                  ? t('Agotado')
                  : p.stock === 1
                    ? t('1 disponible')
                    : p.stock + t(' disponibles')}
              </p>
              <Ticket p={p} />
            </>
          )}
          {preview ? (
            <>
              <button className="cta" onClick={() => setPreview(undefined)}>
                {t('Ver estado del pago')}
              </button>
              <p className="note">{t('Tu pago está en revisión')}</p>
            </>
          ) : p ? (
            <>
              <button
                className="cta"
                disabled={!p.stock || step !== 'shop'}
                onClick={() => {
                  setError('')
                  dispatch(enter('form'))
                }}
              >
                {t('Pagar con tarjeta de crédito')} <span aria-hidden="true">→</span>
              </button>
              <p className="note">{t('Compra de prueba, sin cobros reales.')}</p>
            </>
          ) : failed ? (
            <>
              <p role="alert">{t('No pudimos actualizar la disponibilidad.')}</p>
              <button className="edit" onClick={refresh}>
                {t('Volver a consultar')}
              </button>
            </>
          ) : (
            <p role="status">{t('Consultando existencias…')}</p>
          )}
        </section>
      </main>
      <footer>
        {t('Las fotos se muestran en tamaño reducido.')}{' '}
        <a href="/tipografias.txt" target="_blank" rel="noreferrer">
          {t('Créditos tipográficos')}
        </a>
      </footer>
      {step === 'form' && p && data && (
        <Sheet step={step} key={step} close={() => home()}>
          <Fields
            product={p}
            gateway={data}
            expired={expired}
            review={(o) => {
              setError('')
              setOrder(o)
              dispatch(enter('summary'))
            }}
          />
        </Sheet>
      )}
      {step === 'summary' && customer && p && (
        <Sheet step={step} key={step} close={() => home()}>
          <h2 tabIndex={-1} id="heading">
            {t('Revisa tu compra')}
          </h2>
          <div className="thumb">
            <img width="70" height="52" src={'/' + art.id + '.webp'} alt="" />
            <p>
              <b>{art.name}</b>
              <br />
              {size}
              <br />
              {installments === 1 ? t('Una cuota') : installments + t(' cuotas')}
            </p>
          </div>
          <p>
            <strong>
              {t('Entrega a')} {customer.name}
            </strong>
            <br />
            {customer.address}, {customer.city}
            <br />
            {customer.email}
          </p>
          <Ticket p={p} />
          {error && <p role="alert">{t(error)}</p>}
          {order ? (
            <>
              <button className="cta" onClick={pay}>
                {t('Pagar')} {money(order.quoted, en)}
              </button>
              <button className="edit" onClick={edit}>
                {t('Cambiar datos')}
              </button>
            </>
          ) : (
            <>
              <p role="status">
                {t('Aún no has pagado. Por seguridad, vuelve a ingresar la tarjeta.')}
              </p>
              <button className="cta" onClick={edit}>
                {t('Ingresar tarjeta')}
              </button>
            </>
          )}
        </Sheet>
      )}
      {!preview && (step === 'status' || step === 'sending') && (
        <PaymentStatus name={art.name} onClosed={onClosed} home={home} />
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
  const pending = result === 'PENDING' || result === 'REVIEW'
  const { checking, retry } = usePaymentStatus(
    step === 'status' && result === 'PENDING' ? key : undefined,
    !!receipt,
    onClosed,
  )

  return (
    <Sheet step="status" close={result === 'PENDING' ? undefined : () => home()}>
      <h2 tabIndex={-1} id="heading" aria-live="polite">
        {t(copy.get(result) ?? 'Tu pago está en revisión')}
      </h2>
      {receipt && (
        <p className="receipt">
          <strong>
            {name} · {money(receipt.amount, en)} COP
          </strong>
          <br />
          {t('Referencia')} <code>{receipt.reference}</code>
        </p>
      )}
      <p>
        {t(
          pending
            ? 'Conservamos tu intento. No vuelvas a pagar mientras lo verificamos.'
            : result === 'APPROVED'
              ? 'Tu afiche quedó reservado. La entrega es de prueba.'
              : 'Liberamos tu reserva. Puedes consultar la disponibilidad en la tienda.',
        )}
      </p>
      {result === 'PENDING' ? (
        <button className="cta" disabled={step === 'sending' || checking} onClick={retry}>
          {t(checking ? 'Consultando…' : 'Consultar estado')}
        </button>
      ) : (
        <button className="cta" onClick={() => home()}>
          {t('Volver a la tienda')}
        </button>
      )}
    </Sheet>
  )
}
