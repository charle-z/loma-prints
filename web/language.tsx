import { createContext, useContext, useState, useEffect, ReactNode } from 'react'
import { spanish, type Message } from './es'
import { english } from './en'

function translator(messages: typeof spanish) {
  const labels = new Map(Object.entries(messages))
  return (key: Message) => labels.get(key) ?? key
}
const es = translator(spanish)
const enUS = translator(english)
const Locale = createContext({ en: false, t: es, change: () => {} })
export const useLocale = () => useContext(Locale)
export function Language({ children }: { children: ReactNode }) {
  const [en, set] = useState(() => new URLSearchParams(location.search).get('lang') === 'en')
  useEffect(() => {
    document.documentElement.lang = en ? 'en' : 'es-CO'
    document.title = en ? english.pageTitle : spanish.pageTitle
  }, [en])
  function change() {
    history.replaceState(null, '', location.pathname + (en ? '' : '?lang=en'))
    set(!en)
  }
  return <Locale.Provider value={{ en, change, t: en ? enUS : es }}>{children}</Locale.Provider>
}
export function Switch() {
  const { en, change, t } = useLocale()
  return (
    <button type="button" className="language" lang={en ? 'es' : 'en'} onClick={change}>
      {t('nextLanguage')}
    </button>
  )
}
