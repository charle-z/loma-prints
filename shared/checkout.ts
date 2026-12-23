import { regexes } from 'zod/v4/core'
export const captions = {
  colina: 'La capilla de San Antonio, vista desde la colina.',
  rio: 'El puente Ortiz con La Ermita al fondo.',
  cumbre: 'El bosque de los Farallones entre la neblina.',
  cristo: 'Cali desde el mirador de Cristo Rey.',
  gato: 'El Gato de Tejada a la orilla del río Cali.',
  fernando: 'La torre de piedra de la iglesia de San Fernando.',
}
export const posters = [
  {
    id: 'colina',
    name: 'San Antonio',
    caption: captions.colina,
    height: 578,
    author: 'Mario Carvajal',
    source: 'https://commons.wikimedia.org/wiki/File:San_Antonio_Church.jpg',
    license: 'CC BY 2.0',
    terms: 'https://creativecommons.org/licenses/by/2.0/',
  },
  {
    id: 'rio',
    name: 'Río Cali',
    caption: captions.rio,
    height: 648,
    author: 'Melissa Marin',
    source: 'https://commons.wikimedia.org/wiki/File:Puente_Ortiz_y_el_rio_Cali.jpg',
    license: 'CC BY-SA 3.0',
    terms: 'https://creativecommons.org/licenses/by-sa/3.0/',
  },
  {
    id: 'cumbre',
    name: 'Farallones',
    caption: captions.cumbre,
    height: 648,
    author: 'Juan David Corrales Aguilar',
    source: 'https://commons.wikimedia.org/wiki/File:Farallones_de_cali_Vista_Monta%C3%B1as.jpg',
    license: 'CC BY-SA 4.0',
    terms: 'https://creativecommons.org/licenses/by-sa/4.0/',
  },
  {
    id: 'cristo',
    name: 'Cristo Rey',
    caption: captions.cristo,
    height: 576,
    author: 'Reg Natarajan',
    source: 'https://commons.wikimedia.org/wiki/File:Cali_vista_desde_Cristo_rey.jpg',
    license: 'CC BY 2.0',
    terms: 'https://creativecommons.org/licenses/by/2.0/',
  },
  {
    id: 'gato',
    name: 'Gato del Río',
    caption: captions.gato,
    height: 578,
    author: 'Mario Carvajal',
    source: 'https://commons.wikimedia.org/wiki/File:El_Gato_del_R%C3%ADo.jpg',
    license: 'CC BY 2.0',
    terms: 'https://creativecommons.org/licenses/by/2.0/',
  },
  {
    id: 'fernando',
    name: 'San Fernando',
    caption: captions.fernando,
    height: 648,
    author: 'Javadumper',
    source: 'https://commons.wikimedia.org/wiki/File:Iglesia_de_San_fernando_cali_%281%29.JPG',
    license: 'CC BY-SA 3.0',
    terms: 'https://creativecommons.org/licenses/by-sa/3.0/',
  },
] as const
export type Product = { id: string; price: number; stock: number; fee: number; shipping: number }
export const total = (p: Product) => p.price + p.fee + p.shipping
export const statuses = ['PENDING', 'APPROVED', 'DECLINED', 'ERROR', 'VOIDED', 'REVIEW'] as const
export type Status = (typeof statuses)[number]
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
export const looksLikeCard = (text: string) => /\d{13,}/.test(text.replace(/[\s.()-]/g, ''))
export const validEmail = (s: string) =>
  s.length <= 150 && regexes.email.test(s) && !looksLikeCard(s)
export const validShippingText = (s: string) =>
  s.length >= 2 && s.length <= 90 && !/[<>\r\n]/.test(s) && !looksLikeCard(s)
export const path = '/api/transactions'
export const money = (cents: number, en = false) =>
  '$' + (cents / 100).toLocaleString(en ? 'en-US' : 'es-CO')
