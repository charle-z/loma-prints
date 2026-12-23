import { useEffect, useRef, useState } from 'react'
import { brand } from './client'
export const field = (form: HTMLFormElement, key: string) =>
  form.elements.namedItem(key) as HTMLInputElement
const cardFields = ['card', 'holder', 'date', 'cvc']
const idleMs = 5 * 60 * 1000
const maskMs = 10000
function formatNumber(input: HTMLInputElement, prior: string) {
  const value = input.value
  const caret = input.selectionStart ?? value.length
  // Unchanged masked digits before the edit align from the start, those after it from the end.
  const raw = value.replace(/•/g, (_, i: number) =>
    prior.charAt(i < caret ? i : prior.length - (value.length - i)),
  )
  const left = raw.slice(0, caret).replace(/\D/g, '').length
  const digits = raw.replace(/\D/g, '').slice(0, 16)
  const formatted = digits.replace(/(.{4})(?=.)/g, '$1 ')
  if (formatted !== value) {
    input.value = formatted
    const pos = left + Math.max(0, Math.floor((left - 1) / 4))
    input.setSelectionRange(pos, pos)
  }
  return digits
}

export function useCardInput(show: (message: string) => void) {
  const [issuer, setIssuer] = useState('')
  const form = useRef<HTMLFormElement>(null)
  const concealed = useRef('')
  function conceal(input: HTMLInputElement) {
    if (!input.value || concealed.current) return
    const { selectionStart, selectionEnd } = input
    concealed.current = input.value
    const split = input.value.length === 19 ? 15 : input.value.length
    input.value = input.value.slice(0, split).replace(/\d/g, '•') + input.value.slice(split)
    if (input === document.activeElement) input.setSelectionRange(selectionStart, selectionEnd)
  }
  function clearCard(f: HTMLFormElement) {
    concealed.current = ''
    for (const key of cardFields) field(f, key).value = ''
    setIssuer('')
  }
  useEffect(() => {
    const f = form.current!
    const input = field(f, 'card')
    const mask = () => conceal(input)
    let timer = 0
    let maskTimer = 0
    let deadline = 0
    function discard() {
      window.clearTimeout(timer)
      if (!cardFields.some((key) => field(f, key).value)) return
      clearCard(f)
      show('Por seguridad, vuelve a ingresar los datos de la tarjeta.')
    }
    function edited(e: Event) {
      if (e.target === input) {
        window.clearTimeout(maskTimer)
        maskTimer = window.setTimeout(mask, maskMs)
      }
      window.clearTimeout(timer)
      deadline = Date.now() + idleMs
      timer = window.setTimeout(discard, idleMs)
    }
    function checkExpiry() {
      if (document.hidden) mask()
      if (deadline && Date.now() >= deadline) discard()
    }
    input.addEventListener('blur', mask)
    window.addEventListener('blur', mask)
    f.addEventListener('input', edited)
    window.addEventListener('pagehide', discard)
    document.addEventListener('visibilitychange', checkExpiry)
    return () => {
      window.clearTimeout(timer)
      window.clearTimeout(maskTimer)
      input.removeEventListener('blur', mask)
      window.removeEventListener('blur', mask)
      f.removeEventListener('input', edited)
      window.removeEventListener('pagehide', discard)
      document.removeEventListener('visibilitychange', checkExpiry)
    }
  }, [show])

  function updateNumber(input: HTMLInputElement) {
    const digits = formatNumber(input, concealed.current)
    concealed.current = ''
    setIssuer(brand(digits))
    if (document.activeElement !== input) conceal(input)
  }
  function cardNumber(f: HTMLFormElement) {
    return (concealed.current || field(f, 'card').value).replaceAll(' ', '')
  }
  return { form, issuer, updateNumber, cardNumber, clearCard }
}
