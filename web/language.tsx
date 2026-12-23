import { createContext, useContext, useState, useEffect, ReactNode } from 'react'
const english = new Map<string, string>([
  ['Compra de prueba', 'Test purchase'],
  [
    'El tiempo para revisar la compra venció. Vuelve a ingresar tus datos.',
    'Your checkout expired. Enter your details again.',
  ],
  ['Cerrar', 'Close'],
  ['1 afiche', '1 print'],
  ['Tarifa base', 'Base fee'],
  ['Envío nacional', 'Shipping in Colombia'],
  ['Total COP', 'Total in COP'],
  ['Pago aprobado', 'Payment approved'],
  [
    'No se creó el pedido. Puedes volver a intentarlo.',
    'Your order wasn’t placed. You can try again.',
  ],
  ['Pago rechazado', 'Payment declined'],
  ['El pago no se completó', 'Payment unsuccessful'],
  ['Pago anulado', 'Payment voided'],
  ['Estamos confirmando tu pago', 'Confirming your payment'],
  ['Tu pago está en revisión', 'Your payment is under review'],
  ['No pudimos actualizar la disponibilidad.', 'We couldn’t refresh the stock.'],
  [
    'Habilita el almacenamiento de esta pestaña antes de pagar.',
    'Allow this tab to store your progress before paying.',
  ],
  [
    'Revisa los datos de la compra antes de volver a intentar.',
    'Check your order details and try again.',
  ],
  [
    'Cambió la disponibilidad o el precio. Revisa el producto antes de continuar.',
    'The price or availability changed. Review the print before continuing.',
  ],
  ['Fotografía de Cali', 'Photo prints from Cali'],
  ['Elige la fotografía', 'Choose a print'],
  ['Foto de', 'Photo by'],
  [
    'La capilla de San Antonio, vista desde la colina.',
    'San Antonio Chapel, seen from the hill.',
  ],
  ['El puente Ortiz con La Ermita al fondo.', 'Ortiz Bridge with La Ermita in the distance.'],
  ['El bosque de los Farallones entre la neblina.', 'Mist in the forests of the Farallones.'],
  ['Papel mate de 250 g · Sin marco', '250 gsm matte paper · Unframed'],
  ['Agotado', 'Sold out'],
  ['1 disponible', '1 left'],
  [' disponibles', ' left'],
  ['Pagar con tarjeta de crédito', 'Pay by credit card'],
  ['Compra de prueba, sin cobros reales.', 'Test purchase. You won’t be charged.'],
  ['Volver a consultar', 'Try again'],
  ['Consultando existencias…', 'Checking stock…'],
  ['Las fotos se muestran en tamaño reducido.', 'Photos are displayed at a smaller size.'],
  ['Créditos tipográficos', 'Font credits'],
  ['Revisa tu compra', 'Review your order'],
  ['Una cuota', 'One payment'],
  [' cuotas', ' installments'],
  ['Entrega a', 'Ship to'],
  ['Pagar', 'Pay'],
  [
    'Aún no has pagado. Por seguridad, vuelve a ingresar la tarjeta.',
    "You haven't paid yet. For your security, enter your card again.",
  ],
  ['Ingresar tarjeta', 'Enter card details'],
  ['Cambiar datos', 'Edit details'],
  ['Referencia', 'Reference'],
  [
    'Conservamos tu intento. No vuelvas a pagar mientras lo verificamos.',
    'We saved your payment attempt. Please don’t pay again while we check it.',
  ],
  [
    'Tu afiche quedó reservado. La entrega es de prueba.',
    'Your print is reserved. This is a simulated delivery.',
  ],
  [
    'Liberamos tu reserva. Puedes consultar la disponibilidad en la tienda.',
    'We released your reservation. Check the shop for current availability.',
  ],
  ['Ver estado del pago', 'View payment status'],
  ['Consultando…', 'Checking…'],
  ['Consultar estado', 'Check status'],
  ['Volver a la tienda', 'Back to the shop'],
  ['No cargaron los documentos.', 'We couldn’t load the terms.'],
  ['Volver a cargar los documentos', 'Retry loading the terms'],
  [
    'Revisa el nombre. Escribe al menos dos caracteres.',
    'Check the name. Enter at least two characters.',
  ],
  [
    'Revisa la ciudad. Escribe al menos dos caracteres.',
    'Check the city. Enter at least two characters.',
  ],
  [
    'Escribe al menos dos caracteres. Omite el teléfono y los datos de tarjeta. Si incluyes el código postal, sepáralo con una coma.',
    'Enter at least two characters. Leave out phone and card numbers. Put a comma before the postal code if you include it.',
  ],
  [
    'No se pudo conectar con la pasarela. No se creó ningún pedido. Verifica tu conexión y vuelve a ingresar la tarjeta de prueba.',
    'We couldn’t reach the payment service. No order was created. Check your connection and re-enter the test card.',
  ],
  [
    'No pudimos validar la tarjeta. Verifica los datos de prueba y vuelve a intentar.',
    'We couldn’t verify this card. Check the test details and try again.',
  ],
  ['Pago y envío', 'Payment and shipping'],
  [
    'Usa los números de ejemplo y una dirección ficticia.',
    'Use a test card and a fictional address in Colombia.',
  ],
  ['Ver tarjetas de prueba', 'View test cards'],
  ['Aprobada', 'Approved'],
  ['Rechazada', 'Declined'],
  [
    'Reconocimos tu Mastercard. Para esta prueba, elige una Visa de ejemplo.',
    'Mastercard detected. Please use a sample Visa for this test.',
  ],
  [
    'Usa una fecha futura y tres dígitos de seguridad.',
    'Use a future expiration date and a three-digit security code.',
  ],
  ['Tarjeta de crédito', 'Credit card'],
  ['Número de tarjeta', 'Card number'],
  [
    'Por seguridad, vuelve a ingresar los datos de la tarjeta.',
    'For your security, please enter your card details again.',
  ],
  ['Vence', 'Expires'],
  ['MM/AA', 'MM/YY'],
  ['Nombre en la tarjeta', 'Name on card'],
  ['Cuotas', 'Installments'],
  ['Envío en Colombia', 'Shipping within Colombia'],
  ['Nombre de quien recibe', 'Recipient’s name'],
  ['Correo electrónico', 'Email address'],
  [
    'Revisa el correo. Usa un formato como nombre@ejemplo.com.',
    'Check your email. Use a format like name@example.com.',
  ],
  ['Ciudad', 'City'],
  ['Dirección de entrega', 'Street address'],
  ['Autorizo el ', 'I consent to the '],
  ['Acepto los ', 'I accept the '],
  ['tratamiento de datos personales', 'processing of my personal data'],
  ['términos del servicio', 'terms of service'],
  ['Validando tarjeta…', 'Checking card…'],
  ['Revisar compra', 'Review order'],
  ['Revisa el número de la tarjeta.', 'Check your card number.'],
  [
    'Para probar el pago, usa una de las dos Visa de ejemplo.',
    'Use one of the two sample Visa cards for this test.',
  ],
  ['Revisa la fecha de vencimiento.', 'Check the expiration date.'],
  ['El código de seguridad tiene tres dígitos.', 'Enter a three-digit security code.'],
  ['Escribe el nombre del titular.', 'Enter the name on the card.'],
])
const Locale = createContext({ en: false, t: (text: string) => text, change: () => {} })
export const useLocale = () => useContext(Locale)
export function Language({ children }: { children: ReactNode }) {
  const [en, set] = useState(() => new URLSearchParams(location.search).get('lang') === 'en')
  useEffect(() => {
    document.documentElement.lang = en ? 'en' : 'es-CO'
    document.title = en ? 'Loma · Cali photo prints' : 'Loma · Fotografías de Cali'
  }, [en])
  function change() {
    history.replaceState(null, '', location.pathname + (en ? '' : '?lang=en'))
    set(!en)
  }
  return (
    <Locale.Provider
      value={{ en, change, t: (text) => (en ? (english.get(text) ?? text) : text) }}
    >
      {children}
    </Locale.Provider>
  )
}
export function Switch() {
  const { en, change } = useLocale()
  return (
    <button type="button" className="language" lang={en ? 'es' : 'en'} onClick={change}>
      {en ? 'Español' : 'English'}
    </button>
  )
}
