import { createHash } from 'node:crypto'
import { z } from 'zod'
import { posters, validEmail, validShippingText } from '../shared/checkout'
import { fail, success } from './ports'

const text = z.string().trim().refine(validShippingText)
export const recovery = z.strictObject({ closeIfMissing: z.boolean().optional() })
const consent = z.string().min(16).max(4096)
export const checkoutInput = z.strictObject({
  product: z.enum(posters.map((p) => p.id)),
  quoted: z.int().positive(),
  customer: z.strictObject({
    email: z.string().trim().refine(validEmail),
    name: text,
    address: text,
    city: text,
  }),
  installments: z.int().min(1).max(36),
  token: z.string().min(1).max(256),
  acceptance: consent,
  personal: consent,
})

export const hash = (value: string) => createHash('sha256').update(value).digest('hex')
export const attemptKey = (value: unknown) =>
  z.uuidv4().safeParse(value).success ? success(hash(String(value))) : fail('INVALID_KEY')
