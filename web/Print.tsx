import type { Message } from './es'
import type { ReactNode } from 'react'
import { posters, Product, money, total } from '../shared/checkout'
import { Switch, useLocale } from './language'
import colina from './thumbnails/colina.webp?inline'
import cumbre from './thumbnails/cumbre.webp?inline'
import rio from './thumbnails/rio.webp?inline'
import cristo from './thumbnails/cristo.webp?inline'
import gato from './thumbnails/gato.webp?inline'
import fernando from './thumbnails/fernando.webp?inline'

const thumbnails = { colina, cumbre, rio, cristo, gato, fernando }
export const size = '40 × 30 cm'
type Art = (typeof posters)[number]
function Gallery({ art, select }: { art: Art; select?: (id: string) => void }) {
  const { t } = useLocale()
  return (
    <section className="gallery" aria-label={t('selectPrint')}>
      <figure>
        <img
          key={art.id}
          className="photo"
          src={'/' + art.id + '.webp'}
          alt={t(art.id)}
          fetchPriority="high"
          width="864"
          height={art.height}
        />
        <figcaption>
          {t('credit')}{' '}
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
            title={x.name}
            disabled={!select}
            onClick={() => select?.(x.id)}
          >
            <img src={thumbnails[x.id]} alt="" width="80" height="56" />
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
        <dt>{t('onePrint')}</dt>
        <dd>{money(product.price, en)}</dd>
      </div>
      <div>
        <dt>{t('fee')}</dt>
        <dd>{money(product.fee, en)}</dd>
      </div>
      <div>
        <dt>{t('shipping')}</dt>
        <dd>{money(product.shipping, en)}</dd>
      </div>
      <div>
        <dt>{t('total')}</dt>
        <dd>{money(total(product), en)}</dd>
      </div>
    </dl>
  )
}

type PrintProps = {
  art: Art
  product?: Product
  select?: (id: string) => void
  error: Message | ''
  children: ReactNode
}

export function Print({ art, product, select, error, children }: PrintProps) {
  const { t } = useLocale()
  return (
    <>
      <header>
        <b>Loma</b>
        <span>{t('title')}</span>
        <Switch />
      </header>
      <main>
        <Gallery art={art} select={select} />
        <section className="description" aria-labelledby="place">
          <h1 id="place" aria-live="polite">
            {art.name}
          </h1>
          <p className="caption">{t(art.id)}</p>
          <p className="spec">
            {size} · {t('paper')}
          </p>
          {error && <p role="alert">{t(error)}</p>}
          {product && (
            <>
              <p className="stock">
                {product.stock === 0
                  ? t('soldOut')
                  : product.stock === 1
                    ? t('lastOne')
                    : product.stock + t('inStock')}
              </p>
              <Ticket product={product} />
            </>
          )}

          {children}
        </section>
      </main>
      <footer>
        {t('previews')}{' '}
        <a href="/tipografias.txt" target="_blank" rel="noreferrer">
          {t('credits')}
        </a>
      </footer>
    </>
  )
}
