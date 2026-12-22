import { useState, useEffect, useRef, ReactNode } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { posters, Product, Checkout, Status, money, total } from '../shared/checkout'
import { Fields } from './Fields'
import { catalog, transact } from './client'
import { choose, enter, send, status, StateView, remember } from './store'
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
      onCancel={(e) => {
        e.preventDefault()
        close?.()
      }}
    >
      <div className="bar">
        <span>
          <b>Loma</b> · Compra de prueba
        </span>
        {close && (
          <button onClick={close} aria-label="Cerrar">
            ×
          </button>
        )}
      </div>
      {children}
    </dialog>
  )
}
function Ticket({ p }: { p: Product }) {
  return (
    <dl>
      <div>
        <dt>1 afiche</dt>
        <dd>{money(p.price)}</dd>
      </div>
      <div>
        <dt>Tarifa base</dt>
        <dd>{money(p.fee)}</dd>
      </div>
      <div>
        <dt>Envío nacional</dt>
        <dd>{money(p.shipping)}</dd>
      </div>
      <div>
        <dt>Total COP</dt>
        <dd>{money(total(p))}</dd>
      </div>
    </dl>
  )
}
const copy: Record<Status, string> = {
  APPROVED: 'Pago aprobado',
  DECLINED: 'Pago rechazado',
  ERROR: 'El pago no se completó',
  VOIDED: 'Pago anulado',
  PENDING: 'Estamos confirmando tu pago',
  REVIEW: 'Tu pago está en revisión',
}
export default function App() {
  const dispatch = useDispatch()
  const { item, step, key, receipt } = useSelector((s: StateView) => s.purchase)
  const [data, setData] = useState<Awaited<ReturnType<typeof catalog>>>()
  const [error, show] = useState('')
  const [order, setOrder] = useState<Checkout>()
  const [attempt, reset] = useState(0)
  const [checking, check] = useState(false)
  const lock = useRef(false)
  const art = posters.find((p) => p.id === item) ?? posters[0]
  const p = data?.products.find((p) => p.id === art.id)
  const result = receipt?.status ?? 'PENDING'
  const known = !!receipt
  const pending = result === 'PENDING' || result === 'REVIEW'
  useEffect(() => {
    let live = true
    catalog()
      .then((d) => {
        if (live) setData(d)
      })
      .catch(() => {
        if (live) show('No pudimos actualizar la disponibilidad.')
      })
    return () => {
      live = false
    }
  }, [attempt])
  useEffect(() => {
    if (step !== 'status' || !key || result !== 'PENDING') return
    let stopped = false,
      timer: ReturnType<typeof setTimeout>,
      n = 0
    async function poll() {
      check(true)
      try {
        const info = await transact(key!)
        if (stopped) return
        dispatch(status(info))
        if (info.status !== 'PENDING') return
      } catch {
        if (stopped) return
      }
      if (++n < 5) timer = setTimeout(poll, Math.min(8000, 2000 * n))
      else check(false)
    }
    timer = setTimeout(poll, known ? 2200 : 0)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [step, key, result, dispatch, attempt, known])
  function home(message = '') {
    lock.current = false
    setOrder(undefined)
    show(message)
    dispatch(choose(art.id))
    setData(undefined)
    reset((n) => n + 1)
  }
  async function pay() {
    if (!order || lock.current) return
    const id = crypto.randomUUID()
    if (!remember({ item, step: 'sending', key: id })) {
      show('Habilita el almacenamiento de esta pestaña antes de pagar.')
      return
    }
    lock.current = true
    show('')
    dispatch(send(id))
    setOrder(undefined)
    try {
      dispatch(status(await transact(id, order)))
    } catch (e) {
      if (e instanceof Error && e.message === 'INVALID')
        home('Revisa los datos de la compra antes de volver a intentar.')
      else if (e instanceof Error && ['SOLD_OUT', 'CHANGED'].includes(e.message))
        home('Cambió la disponibilidad o el precio. Revisa el producto antes de continuar.')
      else dispatch(status(undefined))
    }
  }
  return (
    <>
      <header>
        <b>Loma</b>
        <span>Fotografía impresa en Cali</span>
      </header>
      <main>
        <section className="gallery" aria-label="Elige la fotografía">
          <figure>
            <img
              className="photo"
              src={'/' + art.id + '.webp'}
              alt={art.caption}
              fetchPriority="high"
              width="864"
              height={art.id === 'colina' ? 578 : 648}
            />
            <figcaption>
              Foto de{' '}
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
                onClick={() => {
                  show('')
                  dispatch(choose(x.id))
                }}
              >
                <img src={'/' + x.id + '.webp'} alt="" width="80" height="56" />
                <span>{x.name}</span>
              </button>
            ))}
          </div>
        </section>
        <section className="description" aria-labelledby="place">
          <h1 id="place" aria-live="polite">
            {art.name}
          </h1>
          <p className="caption">{art.caption}</p>
          <p className="spec">{size} · Papel mate de 250 g · Sin marco</p>
          {error && step !== 'summary' && <p role="alert">{error}</p>}
          {p ? (
            <>
              <p className="stock">
                {p.stock === 0
                  ? 'Agotado'
                  : p.stock === 1
                    ? '1 disponible'
                    : p.stock + ' disponibles'}
              </p>
              <Ticket p={p} />
              <button
                className="cta"
                disabled={!p.stock}
                onClick={() => {
                  show('')
                  dispatch(enter('form'))
                }}
              >
                Pagar con tarjeta de crédito <span aria-hidden="true">→</span>
              </button>
              <p className="note">Compra de prueba, sin cobros reales.</p>
            </>
          ) : error ? (
            <button className="edit" onClick={() => home()}>
              Volver a consultar
            </button>
          ) : (
            <p role="status">Consultando existencias…</p>
          )}
        </section>
      </main>
      <footer>
        Las fotos se muestran en tamaño reducido.{' '}
        <a href="/tipografias.txt" target="_blank" rel="noreferrer">
          Créditos tipográficos
        </a>
      </footer>
      {step === 'form' && p && data && (
        <Sheet step={step} key={step} close={() => home()}>
          <Fields
            product={p}
            publicKey={data.publicKey}
            previous={order}
            review={(o) => {
              show('')
              setOrder(o)
              dispatch(enter('summary'))
            }}
          />
        </Sheet>
      )}
      {step === 'summary' && order && p && (
        <Sheet step={step} key={step} close={() => home()}>
          <h2 tabIndex={-1} id="heading">
            Revisa tu compra
          </h2>
          <div className="thumb">
            <img width="70" height="52" src={'/' + art.id + '.webp'} alt="" />
            <p>
              <b>{art.name}</b>
              <br />
              {size}
              <br />
              {order.installments === 1 ? 'Una cuota' : order.installments + ' cuotas'}
            </p>
          </div>
          <p>
            <strong>Entrega a {order.customer.name}</strong>
            <br />
            {order.customer.address}, {order.customer.city}
            <br />
            {order.customer.email}
          </p>
          <Ticket p={p} />
          {error && <p role="alert">{error}</p>}
          <button className="cta" onClick={pay}>
            Pagar {money(order.quoted)}
          </button>
          <button className="edit" onClick={() => dispatch(enter('form'))}>
            Cambiar datos
          </button>
        </Sheet>
      )}
      {(step === 'status' || step === 'sending') && (
        <Sheet step="status" close={pending ? undefined : () => home()}>
          <h2 tabIndex={-1} id="heading" aria-live="polite">
            {copy[result]}
          </h2>
          {receipt && (
            <p className="receipt">
              <strong>
                {art.name} · {money(receipt.amount)} COP
              </strong>
              <br />
              Referencia <code>{receipt.reference}</code>
            </p>
          )}
          <p>
            {pending
              ? 'Conservamos tu intento. No vuelvas a pagar mientras lo verificamos.'
              : result === 'APPROVED'
                ? 'Tu afiche quedó reservado. La entrega es de prueba.'
                : 'El afiche sigue disponible. Si quieres, prueba con otra tarjeta de ejemplo.'}
          </p>
          {pending ? (
            <button
              className="cta"
              disabled={step === 'sending' || checking || result === 'REVIEW'}
              onClick={() => reset((n) => n + 1)}
            >
              {result === 'REVIEW'
                ? 'Pendiente de conciliación'
                : checking
                  ? 'Consultando…'
                  : 'Consultar estado'}
            </button>
          ) : (
            <button className="cta" onClick={() => home()}>
              Volver a la tienda
            </button>
          )}
        </Sheet>
      )}
    </>
  )
}
