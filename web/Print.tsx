import type { ReactNode } from 'react'
import { posters, Product, money, total } from '../shared/checkout'
import { Switch, useLocale } from './language'

export const size = '40 × 30 cm'
type Art = (typeof posters)[number]
function Gallery({ art, select }: { art: Art; select?: (id: string) => void }) {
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
export function Ticket({ product }: { product: Product }) {
  const { t, en } = useLocale()
  return (
    <dl>
      <div>
        <dt>{t('1 afiche')}</dt>
        <dd>{money(product.price, en)}</dd>
      </div>
      <div>
        <dt>{t('Tarifa base')}</dt>
        <dd>{money(product.fee, en)}</dd>
      </div>
      <div>
        <dt>{t('Envío nacional')}</dt>
        <dd>{money(product.shipping, en)}</dd>
      </div>
      <div>
        <dt>{t('Total COP')}</dt>
        <dd>{money(total(product), en)}</dd>
      </div>
    </dl>
  )
}

type PrintProps = {
  art: Art
  product?: Product
  select?: (id: string) => void
  error: string
  children: ReactNode
}

export function Print({ art, product, select, error, children }: PrintProps) {
  const { t } = useLocale()
  return (
    <>
      <header>
        <b>Loma</b>
        <span>{t('Fotografía de Cali')}</span>
        <Switch />
      </header>
      <main>
        <Gallery art={art} select={select} />
        <section className="description" aria-labelledby="place">
          <h1 id="place" aria-live="polite">
            {art.name}
          </h1>
          <p className="caption">{t(art.caption)}</p>
          <p className="spec">
            {size} · {t('Papel mate de 250 g · Sin marco')}
          </p>
          {error && <p role="alert">{t(error)}</p>}
          {product && (
            <>
              <p className="stock">
                {product.stock === 0
                  ? t('Agotado')
                  : product.stock === 1
                    ? t('1 disponible')
                    : product.stock + t(' disponibles')}
              </p>
              <Ticket product={product} />
            </>
          )}

          {children}
        </section>
      </main>
      <footer>
        {t('Las fotos se muestran en tamaño reducido.')}{' '}
        <a href="/tipografias.txt" target="_blank" rel="noreferrer">
          {t('Créditos tipográficos')}
        </a>
      </footer>
    </>
  )
}
