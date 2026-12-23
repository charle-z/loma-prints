import { looksLikeCard, validEmail, validShippingText, type Shipping } from '../shared/checkout'
import { validate } from './client'
import type { Message } from './es'

export const field = (form: HTMLFormElement, key: string) =>
  form.elements.namedItem(key) as HTMLInputElement
const get = (f: HTMLFormElement, k: string) => field(f, k).value.trim()
export const expiry = (value: string) =>
  value
    .replace(/^(\d)\//, '0$1/')
    .replace(/\D/g, '')
    .replace(/^(\d\d)(\d)/, '$1/$2')
export function firstMissing(form: HTMLFormElement) {
  return Array.from(form.querySelectorAll<HTMLInputElement>('input[required]')).find((input) =>
    input.type === 'checkbox' ? !input.checked : !input.value.trim(),
  )
}

export function missingSection(form: HTMLFormElement): Message | '' {
  const input = firstMissing(form)
  if (!input) return form.querySelector('input[type=checkbox]') ? '' : 'missingConsent'
  if (input.type === 'checkbox') return 'missingConsent'
  return ['card', 'holder', 'date', 'cvc'].includes(input.name)
    ? 'missingCard'
    : 'missingDelivery'
}

function shipping(f: HTMLFormElement): Shipping {
  return {
    name: get(f, 'name'),
    email: get(f, 'email'),
    city: get(f, 'city'),
    address: get(f, 'address'),
  }
}

const deliveryFields = [
  ['name', validShippingText, 'invalidRecipient'],
  ['email', validEmail, 'invalidEmail'],
  ['city', validShippingText, 'invalidCity'],
  ['address', validShippingText, 'invalidAddress'],
] as const

export function deliveryDraft(form: HTMLFormElement, changed: string) {
  if (changed !== 'installments' && !deliveryFields.some(([name]) => name === changed)) return
  const safe = Object.entries(shipping(form)).filter(([, value]) => !looksLikeCard(value))
  return { ...Object.fromEntries(safe), installments: Number(get(form, 'installments')) }
}

export function readCheckout(form: HTMLFormElement, number: string) {
  const [exp_month, exp_year] = expiry(get(form, 'date')).split('/')
  const card = {
    number,
    card_holder: get(form, 'holder'),
    exp_month,
    exp_year,
    cvc: get(form, 'cvc'),
  }
  const issue = validate(card)
  if (issue) return { issue }
  for (const [field, valid, message] of deliveryFields) {
    if (!valid(get(form, field))) return { issue: { field, message } }
  }
  return { card, person: shipping(form), installments: Number(get(form, 'installments')) }
}
