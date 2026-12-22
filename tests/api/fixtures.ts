import { createHash } from 'node:crypto'
import type { Checkout } from '../../shared/checkout'
import type { Order, Payment } from '../../api/checkout'
export const input: Checkout = {
  product: 'colina',
  quoted: 5200000,
  customer: {
    name: 'Persona Demo',
    email: 'demo@example.com',
    address: 'Calle de prueba 123',
    city: 'Cali',
  },
  token: 'tok_test_example',
  acceptance: 'a'.repeat(20),
  personal: 'b'.repeat(25),
  installments: 1,
}
export const payment = (o: Order, status: Payment['status'] = 'APPROVED'): Payment => ({
  id: 'p1',
  status,
  currency: 'COP',
  amount_in_cents: o.amount,
  reference: o.reference,
})
export const hashed = (k: string) => createHash('sha256').update(k).digest('hex')
