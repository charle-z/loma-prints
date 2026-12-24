# Loma · Afiches de Cali

[Abrir la tienda](https://2ta1ij7mll.execute-api.us-east-1.amazonaws.com/) · [English](https://2ta1ij7mll.execute-api.us-east-1.amazonaws.com/?lang=en) · [Postman](docs/Loma.postman_collection.json) · [Arquitectura](docs/arquitectura.md) · [Seguridad](docs/seguridad.md)

Elige una fotografía de Cali y compra un afiche de prueba. Cada pedido cuesta **$52.000 COP**. El afiche vale $42.000, la tarifa base $2.000 y el envío $8.000. El precio se calcula en el servidor y no se mueve dinero real.

## Probar la compra

1. Elige un afiche, fíjate en las unidades disponibles y pulsa **Pagar con tarjeta de crédito**.
2. Usa datos ficticios, una fecha futura y tres dígitos de seguridad. Elige una de estas tarjetas.
3. Revisa los documentos del formulario y pulsa **Revisar compra**. Confirma el total y la dirección antes de pagar.
4. Si la pasarela tarda, pulsa **Consultar estado**. Conserva la referencia y evita repetir el pago. Cuando veas el resultado, vuelve a la tienda y comprueba el inventario del afiche.

| Tarjeta de prueba     | Resultado esperado                                            |
| --------------------- | ------------------------------------------------------------- |
| `4242 4242 4242 4242` | Pago aprobado. Se asigna la entrega y queda una unidad menos. |
| `4111 1111 1111 1111` | Pago rechazado. La unidad vuelve a estar disponible.          |

El formulario reconoce Visa, Mastercard, Amex y Diners Club. Solo envía las dos Visa de la tabla a la pasarela de pruebas. Al abrir el formulario se cargan los documentos y la llave de cifrado. El navegador cifra la tarjeta y la envía directamente al proveedor. La tienda recibe el token al confirmar el pedido.

Si recargas el resumen, se conservan los datos de envío y las cuotas durante 15 minutos. Si se agotó el afiche, vuelves al catálogo. Si queda disponible, debes ingresar de nuevo la tarjeta y aceptar las condiciones. **Si ya confirmaste el pago, consulta su estado antes de volver a intentarlo.**

## Ejecutar las pruebas locales

Necesitas Node.js 22.13 o superior, pnpm 11.29.1 y Java 17 o superior. Descarga [DynamoDB Local 3.3.1](https://d1ni2b6xgvw0s0.cloudfront.net/v3.x/dynamodb_local_2026-07-31.zip), verifica la [suma de AWS](https://d1ni2b6xgvw0s0.cloudfront.net/v3.x/dynamodb_local_2026-07-31.zip.sha256) y extrae el JAR junto con sus bibliotecas en `.local/db`. Deja libres los puertos 8137 y 3137.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm run check
pnpm exec playwright install --only-shell chromium firefox webkit
pnpm run e2e
pnpm run bench
```

Las pruebas usan una base en memoria y simulan la pasarela. No requieren credenciales. Para una compra manual, sigue la [guía de configuración local](docs/operacion.md#ejecutar-localmente-con-la-pasarela-de-pruebas).

### Cobertura de Jest

| Área     | Casos | Sentencias |   Ramas | Funciones |  Líneas |
| -------- | ----: | ---------: | ------: | --------: | ------: |
| API      |    44 |    90,38 % | 84,06 % |   91,20 % | 91,44 % |
| Interfaz |    46 |    95,09 % | 92,21 % |   95,45 % | 96,75 % |

Pasaron 90 pruebas unitarias, 31 de integración y 21 de navegador en Chromium, Firefox y WebKit. El benchmark también comprueba que cuatro envíos con la misma clave generen un solo cobro y que, si cuatro compradores piden la última unidad, solo uno la obtenga.

Si falla el primer guardado de una respuesta confirmada, se reintenta solo la escritura, incluso si la pasarela rechazó la solicitud antes de cobrar. DynamoDB comprueba el estado y la versión para evitar una segunda entrega o una doble devolución de inventario. Si el guardado vuelve a fallar, queda una alerta con la referencia.

## Qué pasa al pagar

La interfaz usa React y Redux Toolkit. El controlador de NestJS delega la compra en [CheckoutService](api/checkout.ts). Este servicio reserva la unidad y guarda una referencia en estado `PENDING` antes de llamar a la pasarela. Al aprobar se asigna la entrega. Un rechazo definitivo libera la unidad una sola vez. Si se pierde la respuesta, la tienda consulta el intento original. Cuando el resultado sigue siendo incierto, la unidad queda retenida para revisión.

### API

| Operación                       | Función                                                     |
| ------------------------------- | ----------------------------------------------------------- |
| `GET /api/products`             | Obtiene los afiches, precios y existencias.                 |
| `GET /api/tokenization-key`     | Devuelve la llave pública para cifrar la tarjeta de prueba. |
| `POST /api/transactions`        | Recibe el token de la tarjeta y registra el intento.        |
| `POST /api/transactions/status` | Consulta el estado sin repetir el cobro.                    |
| `GET /api/fulfillment`          | Confirma el registro del cliente y si se asignó la entrega. |

Para comprar en Postman sigue los [seis pasos del sandbox](docs/operacion.md#contrato-http). El [generador de ejemplo](scripts/demo-card.mjs) prepara el mensaje cifrado con una de las dos tarjetas ficticias. Postman genera la `Idempotency-Key` si está vacía. Usa la misma clave al repetir una solicitud y al consultar el estado o la entrega.

### Modelo de datos en DynamoDB

| Entidad     | pk                 | sk                        | Campos principales                                          |
| ----------- | ------------------ | ------------------------- | ----------------------------------------------------------- |
| Inventario  | prints             | identificador de producto | precio, tarifa, envío, unidades                             |
| Transacción | huella del intento | payment                   | referencia, importe, estado, versión, identificador externo |
| Cliente     | huella del intento | customer                  | nombre, correo, ciudad, dirección de prueba                 |
| Entrega     | huella del intento | delivery                  | producto, referencia y asignación                           |

El índice `due-index` permite buscar pagos pendientes de revisión. Los registros de cliente y entrega se marcan para eliminación a los siete días.

Los [puertos](api/ports.ts) definen qué puede devolver cada operación. Si hay un conflicto en la [reserva](api/store.ts), el servicio consulta el intento. Si el pedido coincide, devuelve el recibo anterior sin llamar otra vez a la [pasarela](api/payments.ts). Si la misma clave identifica una compra distinta, la rechaza.

## Despliegue

La [plantilla de AWS](template.yaml) publica la tienda y la API con API Gateway y Lambda. Una tarea programada revisa pagos pendientes. [Configuración y alertas](docs/operacion.md#despliegue).

## Fotografías

Las fotos se redimensionaron y convirtieron a WebP.

- [San Antonio · Mario Carvajal](https://commons.wikimedia.org/wiki/File:San_Antonio_Church.jpg) · [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/)
- [Río Cali · Melissa Marin](https://commons.wikimedia.org/wiki/File:Puente_Ortiz_y_el_rio_Cali.jpg) · [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)
- [Farallones · Juan David Corrales Aguilar](https://commons.wikimedia.org/wiki/File:Farallones_de_cali_Vista_Monta%C3%B1as.jpg) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)
- [Cristo Rey · Reg Natarajan](https://commons.wikimedia.org/wiki/File:Cali_vista_desde_Cristo_rey.jpg) · [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/)
- [Gato del Río · Mario Carvajal](https://commons.wikimedia.org/wiki/File:El_Gato_del_R%C3%ADo.jpg) · [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/)
- [San Fernando · Javadumper](https://commons.wikimedia.org/wiki/File:Iglesia_de_San_fernando_cali_%281%29.JPG) · [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)

Para el diseño y la revisión de código usé Claude Code. Con Codex implementé la tienda, preparé las pruebas, revisé la documentación y desplegué en AWS.
