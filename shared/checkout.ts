export const posters = [
  {
    id: 'colina',
    name: 'San Antonio',
    caption: 'El sol baja por la colina y las fachadas se tiñen de naranja.',
  },
  {
    id: 'rio',
    name: 'Río Cali',
    caption: 'Las luces del centro se alargan en el río al anochecer.',
  },
  {
    id: 'cumbre',
    name: 'Farallones',
    caption: 'La neblina deja asomar las primeras cumbres del día.',
  },
] as const
export type Product = { id: string; price: number; stock: number; fee: number; shipping: number }
export const total = (p: Product) => p.price + p.fee + p.shipping
export type Status = 'PENDING' | 'APPROVED' | 'DECLINED' | 'ERROR' | 'VOIDED' | 'REVIEW'
export type Receipt = { reference: string; product: string; amount: number; status: Status }
export type Shipping = { name: string; email: string; address: string; city: string }
export type Checkout = {
  product: string
  quoted: number
  customer: Shipping
  token: string
  installments: number
  acceptance: string
  personal: string
}
export const baseURL = 'https://api-sandbox.co.uat.wompi.dev/v1'
export const path = '/api/transactions'
export const money = (cents: number) => '$' + (cents / 100).toLocaleString('es-CO')
