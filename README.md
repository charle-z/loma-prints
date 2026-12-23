# Loma · Afiches de Cali

[Abrir la tienda](https://2ta1ij7mll.execute-api.us-east-1.amazonaws.com/) · [English](https://2ta1ij7mll.execute-api.us-east-1.amazonaws.com/?lang=en) · [Postman](docs/Loma.postman_collection.json) · [Arquitectura](docs/arquitectura.md) · [Seguridad](docs/seguridad.md)

Elige una fotografía de Cali y compra un afiche de prueba. Cada pedido cuesta **$52.000 COP**. El afiche vale $42.000, la tarifa base $2.000 y el envío $8.000. El precio se calcula en el servidor y no se mueve dinero real.

## Probar la compra

1. Elige un afiche, fíjate en las unidades disponibles y pulsa **Pagar con tarjeta de crédito**.
2. Usa datos ficticios, una fecha futura y tres dígitos de seguridad. Elige una de estas tarjetas.
3. Revisa los documentos del formulario y pulsa **Revisar compra**. Confirma el total y la dirección antes de pagar.
4. Consulta el resultado y vuelve a la tienda. Comprueba el inventario del afiche que elegiste.

| Tarjeta de prueba     | Resultado esperado                                            |
| --------------------- | ------------------------------------------------------------- |
| `4242 4242 4242 4242` | Pago aprobado. Se asigna la entrega y queda una unidad menos. |
| `4111 1111 1111 1111` | Pago rechazado. La unidad vuelve a estar disponible.          |

El formulario identifica Visa y Mastercard. Para completar el pago en este entorno usa una de las dos Visa de la tabla.

Si recargas el resumen, se conservan los datos de envío y las cuotas durante 15 minutos. La tarjeta y las autorizaciones se piden de nuevo. **Si ya confirmaste el pago, consulta su estado antes de volver a intentarlo.**

## Ejecutar las pruebas locales

Necesitas Node.js 22.13 o superior, pnpm 11.29.1 y Java 17 o superior. Descarga [DynamoDB Local v3](https://d1ni2b6xgvw0s0.cloudfront.net/v3.x/dynamodb_local_latest.zip), verifica la [suma de AWS](https://d1ni2b6xgvw0s0.cloudfront.net/v3.x/dynamodb_local_latest.zip.sha256) y extrae el JAR junto con sus bibliotecas en `.local/db`. Deja libres los puertos 8137 y 3137.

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
| API      |    37 |    91,55 % | 86,09 % |   91,13 % | 92,43 % |
| Interfaz |    38 |    94,58 % | 90,88 % |   95,23 % | 96,23 % |

Pasaron 75 pruebas unitarias, 21 de integración y 21 de navegador en Chromium, Firefox y WebKit. El benchmark también comprueba que cuatro envíos con la misma clave generen un solo cobro y que, si cuatro compradores piden la última unidad, solo uno la obtenga.

Si se corta la escritura al guardar por primera vez el identificador de la pasarela, se vuelve a guardar el mismo resultado una vez. La condición sobre el estado y la versión evita duplicar la entrega o devolver dos veces la unidad. Si vuelve a fallar, se registra la referencia para revisión. El cobro queda fuera del reintento.

## Qué pasa al pagar

La interfaz usa React y Redux Toolkit. El controlador de NestJS delega la compra en [CheckoutService](api/checkout.ts). Este servicio reserva la unidad y guarda una referencia en estado `PENDING` antes de llamar a la pasarela. Al aprobar se asigna la entrega. Un rechazo definitivo libera la unidad una sola vez. Si se pierde la respuesta, la tienda consulta el intento original. Cuando el resultado sigue siendo incierto, la unidad queda retenida para revisión.

### API

| Operación                       | Función                                                     |
| ------------------------------- | ----------------------------------------------------------- |
| `GET /api/products`             | Obtiene los afiches, precios y existencias.                 |
| `POST /api/transactions`        | Recibe el token de la tarjeta y registra el intento.        |
| `POST /api/transactions/status` | Consulta el estado sin repetir el cobro.                    |
| `GET /api/fulfillment`          | Confirma el registro del cliente y si se asignó la entrega. |

Para comprar en Postman sigue los [seis pasos del sandbox](docs/operacion.md#contrato-http). Los dos pasos intermedios obtienen los documentos y el token de prueba. Postman genera la `Idempotency-Key` si está vacía. Usa la misma clave al repetir una solicitud y al consultar el estado o la entrega.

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

Para el diseño y la revisión de código usé Claude Code. Con Codex implementé la tienda, preparé las pruebas, revisé la documentación y desplegué en AWS.
