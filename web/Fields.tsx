import { useState, useEffect, FormEvent } from 'react'
import { useSelector } from 'react-redux'
import { Checkout, Product, Shipping, total, money, looksLikeCard } from '../shared/checkout'
import { brand, policies, tokenize, validate } from './client'
import { draft, remember, StateView } from './store'
const field = (form: HTMLFormElement, key: string) =>
  form.elements.namedItem(key) as HTMLInputElement
const get = (f: HTMLFormElement, k: string) => field(f, k).value.trim()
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
  publicKey: string
  review: (order: Checkout) => void
  previous?: Checkout
}
export function Fields({ product, publicKey, review, previous }: Props) {
  const [terms, setTerms] = useState<Awaited<ReturnType<typeof policies>>>()
  const [error, show] = useState('')
  const [busy, wait] = useState(false)
  const [issuer, setIssuer] = useState('')
  const customer = previous?.customer || draft()
  const state = useSelector((s: StateView) => s.purchase)
  useEffect(() => {
    let live = true
    policies(publicKey)
      .then((t) => {
        if (live) setTerms(t)
      })
      .catch(() => {
        if (live) show('No cargaron los documentos. Cierra y vuelve a abrir el formulario.')
      })
    return () => {
      live = false
    }
  }, [publicKey])
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!terms || busy) return
    const f = e.currentTarget
    const [exp_month, exp_year] = get(f, 'date').split('/')
    const card = {
      number: get(f, 'card').replaceAll(' ', ''),
      card_holder: get(f, 'holder'),
      exp_month,
      exp_year,
      cvc: get(f, 'cvc'),
    }
    const issue = validate(card)
    if (issue) {
      show(issue)
      return
    }
    const person = shipping(f)
    if (Object.values(person).some((x) => x.length < 3 || /[<>]/.test(x) || looksLikeCard(x))) {
      show('Revisa los datos de entrega.')
      return
    }
    wait(true)
    show('')
    try {
      const request = tokenize(publicKey, card)
      for (const key of ['card', 'holder', 'date', 'cvc']) field(f, key).value = ''
      setIssuer('')
      const token = await request
      if (f.isConnected)
        review({
          customer: person,
          product: product.id,
          quoted: total(product),
          token,
          installments: Number(get(f, 'installments')),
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
      method="post"
      autoComplete="off"
      onSubmit={submit}
      onChange={(e) => {
        const target = e.target
        if (
          target instanceof HTMLInputElement &&
          ['name', 'email', 'address', 'city'].includes(target.name)
        ) {
          const person = shipping(e.currentTarget)
          remember(state, Object.values(person).some(looksLikeCard) ? undefined : person)
        }
      }}
    >
      <h2 id="heading" tabIndex={-1}>
        Pago y envío
      </h2>
      <p className="hint">Usa los números de ejemplo y una dirección ficticia.</p>
      <details>
        <summary>Ver tarjetas de prueba</summary>
        <p>
          Aprobada · 4242 4242 4242 4242
          <br />
          Rechazada · 4111 1111 1111 1111
          <br />
          Mastercard · 5555 5555 5555 4444 permite probar la detección. El entorno puede
          rechazarla al validar.
          <br />
          Usa una fecha futura y tres dígitos de seguridad.
        </p>
      </details>
      <fieldset disabled={busy}>
        <legend>Tarjeta de crédito</legend>
        <label>
          Número de tarjeta{' '}
          <strong className="issuer" data-network={issuer} aria-live="polite">
            {issuer}
          </strong>
          <input
            name="card"
            autoComplete="off"
            required
            inputMode="numeric"
            onFocus={(e) => {
              e.currentTarget.type = 'text'
            }}
            onBlur={(e) => {
              e.currentTarget.type = 'password'
            }}
            placeholder="0000 0000 0000 0000"
            onChange={(e) => {
              const digits = e.currentTarget.value.replace(/\D/g, '').slice(0, 16)
              e.currentTarget.value = digits.replace(/(.{4})(?=.)/g, '$1 ')
              setIssuer(brand(digits))
            }}
          />
        </label>
        <div className="pair">
          <label>
            Vence
            <input
              name="date"
              required
              pattern="[0-9]{2}/[0-9]{2}"
              placeholder="MM/AA"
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
              type="password"
              autoComplete="off"
              required
              maxLength={3}
              inputMode="numeric"
              placeholder="•••"
            />
          </label>
        </div>
        <div className="pair owner">
          <label>
            Nombre en la tarjeta
            <input required name="holder" maxLength={70} autoComplete="off" />
          </label>
          <label>
            Cuotas
            <select name="installments" defaultValue={previous?.installments || 1}>
              {[1, 2, 3, 6, 12, 18, 24, 36].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
        </div>
      </fieldset>
      <fieldset disabled={busy}>
        <legend>Envío en Colombia</legend>
        <label>
          Nombre de quien recibe
          <input
            required
            autoComplete="name"
            name="name"
            maxLength={90}
            defaultValue={customer.name}
          />
        </label>
        <label>
          Correo electrónico
          <input
            required
            type="email"
            name="email"
            autoComplete="email"
            maxLength={150}
            defaultValue={customer.email}
          />
        </label>
        <label>
          Ciudad
          <input
            required
            autoComplete="address-level2"
            name="city"
            maxLength={90}
            defaultValue={customer.city}
          />
        </label>
        <label>
          Dirección de entrega
          <input
            required
            autoComplete="street-address"
            name="address"
            maxLength={90}
            defaultValue={customer.address}
          />
        </label>
        {terms?.map((t, i) => (
          <label className="consent" key={t.permalink + i}>
            <input required type="checkbox" />
            <span>
              {i ? 'Autorizo el ' : 'Acepto los '}
              <a href={t.permalink} target="_blank" rel="noopener noreferrer">
                {i ? 'tratamiento de datos personales' : 'términos del servicio'}
              </a>
              .
            </span>
          </label>
        ))}
      </fieldset>
      {error && (
        <p
          role="alert"
          ref={(el) => {
            el?.scrollIntoView?.({ block: 'nearest' })
          }}
        >
          {error}
        </p>
      )}
      <div className="next">
        <strong>{money(total(product))} COP</strong>
        <button className="cta" disabled={!terms || busy}>
          {busy ? 'Validando tarjeta…' : 'Revisar compra'}
        </button>
      </div>
    </form>
  )
}
