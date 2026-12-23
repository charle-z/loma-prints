# Loma · Afiches de Cali

[Abrir la tienda](https://2ta1ij7mll.execute-api.us-east-1.amazonaws.com/) · [Colección de Postman](docs/Loma.postman_collection.json) · [Arquitectura y operación](docs/arquitectura.md) · [Infraestructura](template.yaml)

[Open the shop in English](https://2ta1ij7mll.execute-api.us-east-1.amazonaws.com/?lang=en) · [Payment controls](docs/seguridad.md)

This test store sells one print at a time. Prices are in Colombian pesos and shipping is within Colombia. Use fictional details and the test numbers in the form. Select English or Español at any step. To verify the project locally, install the prerequisites below and run `pnpm run check`, `pnpm run e2e` and `pnpm run bench`. See the [system map](docs/arquitectura.md) and [API collection](docs/Loma.postman_collection.json).

Se vende un afiche por pedido. La tienda muestra las unidades disponibles y calcula en pesos colombianos el afiche ($42.000), la tarifa base ($2.000) y el envío ($8.000). Total de prueba **$52.000 COP**. El servidor calcula el importe en centavos a partir de su catálogo.

## Probar la tienda

1. Elige una de las tres láminas. Pulsa **Pagar con tarjeta de crédito**.
2. Usa únicamente información ficticia. Para una aprobación usa `4242 4242 4242 4242`. Para un rechazo, `4111 1111 1111 1111`. Usa una fecha futura, tres dígitos de prueba y un correo de ejemplo. El formulario reconoce Visa y Mastercard mientras escribes. Para ver el logo de Mastercard basta con escribir `55`. Para pagar, el formulario solo envía a tokenizar las dos Visa de prueba indicadas. Una tarjeta de otra franquicia puede tener un número válido y no estar habilitada en este entorno.
3. Revisa los documentos de aceptación. Al pulsar **Revisar compra** el navegador obtiene un token y muestra el resumen. Revisa dirección, número de cuotas y total.
4. Confirma el pago una sola vez. La aplicación reserva una unidad, registra el intento como pendiente y solicita el cobro de prueba. Si tarda, consulta el estado con la misma referencia.
5. Revisa el resultado y vuelve a la tienda. Una aprobación asigna una entrega. Un rechazo definitivo devuelve la unidad al inventario.

El número se muestra en grupos de cuatro mientras escribes. Al salir del campo o después de diez segundos sin editar el número solo se ven los últimos cuatro dígitos de un número completo. Si faltan dígitos, se oculta todo el número. El código de seguridad permanece oculto. Tras cinco minutos sin cambios en el formulario se borran los datos de la tarjeta.

La pestaña conserva el afiche elegido. El formulario y el resumen tienen 15 minutos cada uno. Recargar recupera las cuotas y los datos de entrega sin ampliar el plazo. Al vencer el paso, la tienda borra el borrador y vuelve a la selección. Si se recupera el resumen, el botón de pago queda sustituido por **Ingresar tarjeta**. Vuelve a escribir la tarjeta y revisa las autorizaciones antes de confirmar. Después de confirmar se guarda únicamente la selección y la clave aleatoria de recuperación en la pestaña. Si se pierde la respuesta, consultar el estado evita volver a cobrar. Cerrar la pestaña puede perder esa clave. Si la operación requiere revisión manual, se puede consultar el catálogo sin perder la referencia. El botón de compra se sustituye por «Ver estado del pago» mientras ese intento sigue en revisión en la pestaña. Si fallan los documentos de aceptación, puedes volver a cargarlos sin cerrar el formulario. Al cerrarlo expresamente se descarta el borrador.

## Fotografías de Cali

La edición reúne tres fotografías reales. Las copias para web conservan la proporción del original, se redujeron a 864 px de ancho y se convirtieron a WebP. Las miniaturas pueden mostrar solo parte del encuadre. Cada fotografía y su versión web conservan su licencia individual. La compra es una simulación.

- [San Antonio · Mario Carvajal](https://commons.wikimedia.org/wiki/File:San_Antonio_Church.jpg) · [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/)
- [Río Cali · Melissa Marin](https://commons.wikimedia.org/wiki/File:Puente_Ortiz_y_el_rio_Cali.jpg) · [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)
- [Farallones · Juan David Corrales Aguilar](https://commons.wikimedia.org/wiki/File:Farallones_de_cali_Vista_Monta%C3%B1as.jpg) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)

## Instalar y verificar sin credenciales

Usa Node.js 22.13 o superior, pnpm 11.29.1 y Java 17 o superior. Si usas Corepack con Node 22, ejecuta `corepack enable pnpm` para respetar la versión de `packageManager`. Descarga [DynamoDB Local v3](https://d1ni2b6xgvw0s0.cloudfront.net/v3.x/dynamodb_local_latest.zip), verifica la [suma publicada por AWS](https://d1ni2b6xgvw0s0.cloudfront.net/v3.x/dynamodb_local_latest.zip.sha256) y extrae el JAR y su directorio de bibliotecas juntos en `.local/db`. Para utilizar otra carpeta define `DYNAMO_LOCAL` con su ruta absoluta. Si Java no está en PATH configura `JAVA_HOME`. No se necesita Docker.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm run check
pnpm exec playwright install --only-shell chromium firefox webkit
pnpm run e2e
```

En Linux instala también las dependencias del sistema de Playwright si faltan. Deja libres los puertos locales 8137 y 3137. Las pruebas de integración y navegador levantan y detienen su propia base de datos en memoria. Ejecuta los comandos en orden. La verificación compila primero el código que usa Playwright. Los casos de navegador sustituyen la pasarela con respuestas controladas.

### Integración continua

[GitHub Actions](.github/workflows/verify.yml) comprueba cada propuesta a `main` y cada cambio integrado. Instala el archivo de bloqueo sin scripts de instalación, ejecuta `pnpm audit` con umbral moderado y valida la huella de DynamoDB Local 3.3.1 antes de abrir el ZIP. La [distribución oficial](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/DynamoDBLocal.DownloadingAndRunning.html) usa una URL que cambia de contenido. Si la huella cambia, revisar la versión y la suma del proveedor antes de actualizarla.

El trabajo ejecuta `pnpm run check`, comprueba el paquete de Lambda y la plantilla con `sam validate --lint`, y prueba la tienda local en tres navegadores. Tiene permiso de lectura del repositorio, sin credenciales de nube, cobros, pruebas de carga ni despliegue automático. La aprobación, el rechazo y la recuperación de un estado pendiente se simulan de forma independiente de la detección de la marca.

El [contenedor de pruebas](scripts/Browser.Dockerfile) incluye las bibliotecas de Linux para los tres motores. El [script de ejecución](scripts/check-browser.sh) monta Node, Java, los navegadores y la suite en modo de lectura. El proceso se ejecuta como usuario sin privilegios, sin red externa y sin capacidades de Linux. Tiene límites de dos CPU, 2 GiB de memoria y 512 procesos. Solo los directorios temporales de trabajo y capturas necesitan escritura. La tienda desplegada usa un ZIP de Lambda.

El pipeline comprueba las dependencias, secretos, configuración e imagen de pruebas con Trivy y bloquea hallazgos altos o críticos. pnpm verifica el archivo de bloqueo, desactiva los scripts de instalación y rechaza dependencias indirectas de orígenes no convencionales. Para nuevas versiones se exige un día de antigüedad. Las cinco excepciones exactas en `pnpm-workspace.yaml` son versiones ya instaladas y cotejadas por integridad al migrar.

### Resultados reproducibles

Jest mide por separado el backend y el frontend, incluido el código compartido en ambos. El mínimo configurado para cada columna es 81 %. Las cifras de abajo corresponden a `pnpm run test:api` y `pnpm run test:web`. Prueban el dominio, los adaptadores y los componentes en memoria. Las llamadas a AWS y a la pasarela se sustituyen con dobles. El servidor local, la base de datos y los navegadores se prueban aparte.

| Área     | Casos | Sentencias |   Ramas | Funciones |  Líneas |
| -------- | ----: | ---------: | ------: | --------: | ------: |
| API      |    34 |    90,93 % | 83,69 % |   91,04 % | 92,06 % |
| Interfaz |    34 |    94,05 % | 90,03 % |   95,09 % | 95,86 % |

Los 18 casos de `pnpm run test:integration` verifican el contrato HTTP y las escrituras en DynamoDB Local. Cubren, entre otros, dos compradores que disputan el último afiche, una clave repetida, la entrega tras aprobación y la devolución del inventario tras rechazo. Fuerzan una segunda confirmación mientras la primera espera a la pasarela y comprueban que una respuesta tardía no revierta una aprobación. También simulan una caída antes de solicitar el cobro y la pérdida de la respuesta del almacén antes y después de guardar una aprobación. Se ejecutan después de medir cobertura y sus líneas no suman en la tabla.

La suite de API incluye una prueba de propiedades con 250 secuencias reproducibles (semilla 42736). Combina esperas, respuestas inconsistentes y estados finales para comprobar que la conciliación conserva el identificador, deja de escribir al llegar a un estado terminal y nunca solicita otro cobro.

Los 21 casos de Playwright pasan en Chromium, WebKit y Firefox, siete por motor. Incluyen cambios de idioma durante el pago, recarga, interrupción antes de reservar, aprobación, rechazo, espera, controles HTTP y comprobaciones con axe en vistas seleccionadas. Las pruebas visuales cubren anchos de 320 a 1440 px, incluidos 375 × 667 y orientación horizontal. Los controles automáticos de accesibilidad requieren revisión manual complementaria.

## Ejecutar localmente con la pasarela de pruebas

Con la aplicación ya compilada, inicia otra instancia de DynamoDB Local para uso manual en una terminal dedicada, desde la raíz del proyecto. Este ejemplo usa memoria volátil.

```sh
java -Djava.library.path=.local/db/DynamoDBLocal_lib -jar .local/db/DynamoDBLocal.jar -sharedDb -inMemory -disableTelemetry -port 8137
```

Crea un archivo local `.env` ignorado por Git con tus propios valores de pruebas para `PAY_PUBLIC`, `PAY_PRIVATE` y `PAY_INTEGRITY`. Añade `SANDBOX_URL` con la URL base HTTPS del entorno de pruebas suministrado, incluido el sufijo `/v1` sin barra final. No se admiten llaves de producción. En otra terminal ejecuta lo siguiente.

```sh
pnpm run build
pnpm run seed
pnpm start
```

Abre [la tienda local](http://127.0.0.1:3137/). La semilla inserta únicamente los productos que faltan. Al cerrar Java se pierde la información de esa sesión. Para simular compras sin contactar a la pasarela usa las pruebas de navegador.

### Medición local

`pnpm run bench` compila la tienda y arranca una base efímera, la API real de la aplicación y Chromium con conexiones limitadas al origen local. El puerto de pagos responde con datos sintéticos. Mide el catálogo, la disponibilidad de las imágenes y la apertura del formulario en 375 × 667. Envía diez pares de rechazos y aprobaciones y verifica el inventario después de cada par. Mide también la repetición de la misma compra y la consulta de estado.

Al final cuatro solicitudes simultáneas con una clave comparten un solo cobro. Otras cuatro con claves distintas disputan la última unidad. Debe haber una aprobación y tres conflictos. El comando falla si el inventario o el contador de cobros rompe esas condiciones. Informa mediana y p95 por rango más próximo. Para diez muestras ese p95 es el máximo. Los tiempos incluyen trabajo local de navegador o HTTP, según el indicador, y no representan la capacidad de la pasarela.

La prueba opcional de k6 en `tests/local-load.js` consulta solo el catálogo local con un usuario y veinte iteraciones. Requiere el servidor de desarrollo en ejecución. No cambies su destino a un entorno compartido.

## Contrato HTTP

La colección usa por defecto el origen local. Define `key` como un UUID v4 nuevo por intento. Conserva la misma clave al consultar. Para comprar desde Postman necesitas `token`, `acceptance` y `personal` válidos del entorno de pruebas. Evita exportar esos valores. Desde la tienda el navegador gestiona este paso.

| Operación                       | Resultado                                                                                                                                                            |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/products`             | 200 con nombre, descripción, existencias, precios, URL del entorno y llave pública de tokenización                                                                   |
| `POST /api/transactions`        | 200 con comprobante para resultados definitivos o 202 si queda pendiente o en revisión                                                                               |
| `POST /api/transactions/status` | 200 con el estado. Puede conciliar una operación pendiente si ya venció la espera                                                                                    |
| `GET /api/fulfillment`          | 200 con `customerRecorded` y `delivery`. La entrega solo se asigna después de aprobar y se ocultan los datos de contacto. Devuelve 404 si no hay registros vigentes. |

Los dos POST y la consulta de entrega requieren `Idempotency-Key`. Repetir la misma solicitud conserva el comprobante, incluso si el precio cambió después. La consulta admite un cuerpo vacío `{}`. La API devuelve 400 ante datos inválidos, 404 si no encuentra el recurso y 409 por precio desactualizado, inventario agotado o reutilización de la clave con datos distintos. La consulta devuelve un comprobante sin datos de contacto. La ruta de compra admite un token y rechaza campos adicionales de tarjeta.

### Si se corta la conexión al pagar

Una consulta que responde `404 MISSING` solo indica que aún no se encontró el intento. Si el navegador todavía no recibió un comprobante, en la siguiente consulta de estado pide `{"closeIfMissing":true}`. La reserva y el cierre compiten por la misma clave en DynamoDB.

- Si ya existe la reserva, el cierre no la modifica. Se recupera su estado sin volver a solicitar un cobro.
- Si el cierre gana, la API responde `409 CLOSED`. La tienda avisa que no se creó el pedido y permite iniciar otro. La marca de cierre bloquea una solicitud tardía con la clave anterior. Solo lleva la clave derivada, el indicador de cierre y el vencimiento de siete días. No crea cliente o entrega ni mueve stock.
- Si la red sigue sin responder, la tienda conserva la clave. Un error de conexión no es evidencia suficiente para volver a cobrar.

## Modelo de datos y consistencia

Una tabla DynamoDB con clave de partición `pk` y clave de ordenación `sk`. Los tres registros de un pedido comparten la huella SHA-256 de la clave de intento. El índice disperso `due-index` ordena los pendientes por su próxima hora de revisión.

| Entidad     | pk                 | sk                        | Campos principales                                          |
| ----------- | ------------------ | ------------------------- | ----------------------------------------------------------- |
| Inventario  | prints             | identificador de producto | precio, tarifa, envío, unidades                             |
| Transacción | huella del intento | payment                   | referencia, importe, estado, versión, identificador externo |
| Cliente     | huella del intento | customer                  | nombre, correo, ciudad, dirección de prueba                 |
| Entrega     | huella del intento | delivery                  | producto, referencia y asignación                           |

La primera transacción de base de datos reserva una unidad y crea el pago y los datos de entrega del comprador. Solo el ganador llama a la pasarela, fuera de la operación de base de datos. Otra escritura condicional guarda el resultado y crea la entrega o devuelve la unidad. Los datos de cliente y entrega se marcan para eliminación automática a los siete días en AWS. La eliminación es asíncrona.

**Invariante principal**. Las unidades disponibles, retenidas y vendidas suman el inventario inicial. Un tiempo de espera vencido por sí solo no permite concluir que el cobro falló. Si falta una respuesta fiable y se desconoce el identificador externo, la operación pasa a `REVIEW` y requiere conciliación manual. El sistema no promete ejecución exactamente una vez entre redes distintas.

El [detalle de seguridad](docs/seguridad.md) explica los campos de tarjeta, los permisos de la página, el inventario de scripts y los límites de los controles. El [control de la versión publicada](.github/workflows/integrity.yml) revisa diariamente la página, el script, el estilo y las cabeceras frente a las huellas aprobadas. Para comprobarlo después de compilar, ejecuta `pnpm run verify:live`.

## Cómo orientarse en el código

- `web/` agrupa la aplicación React, el estado de compra con Redux Toolkit y el cliente de tokenización. `shared/` contiene el contrato y la regla del total.
- `api/checkout.ts` define los casos de uso y los puertos de inventario y pagos. Cada paso devuelve un resultado de éxito o de error. Un error esperado corta la secuencia antes del siguiente efecto. Las indisponibilidades de infraestructura siguen la ruta de excepción.
- `api/store.ts` y `api/payments.ts` adaptan DynamoDB y la pasarela. `api/http.ts` traduce el contrato a HTTP con NestJS. `api/cloud.ts` conecta el mismo núcleo a Lambda y al programador.
- `pnpm run check` comprueba formato, ESLint con reglas de seguridad y accesibilidad, TypeScript, compilación y Jest. `pnpm audit` revisa dependencias contra el registro. El alcance de la demo es de pruebas y no acredita certificación PCI DSS.

## Despliegue

`pnpm run bundle` produce únicamente el paquete de ejecución en `dist/lambda`. La plantilla AWS SAM utiliza API Gateway HTTP API, Lambda ARM64, DynamoDB bajo demanda, EventBridge Scheduler, registros de CloudWatch y un presupuesto con notificaciones. El despliegue necesita un parámetro privado SecureString con las tres variables de pruebas en JSON, la URL pública de la pasarela de pruebas en el parámetro `SandboxUrl`, un correo de alertas y autorización para crear los roles de la plantilla. Revisa los recursos y los costos antes de desplegar en otra cuenta. Antes del despliegue, comprueba que la cuenta tenga una región de notificaciones activa en AWS User Notifications. Si no hay ninguna, [configura el centro regional](https://docs.aws.amazon.com/notifications/latest/userguide/getting-started.html) una sola vez. Usa un contacto de correo de la cuenta, confirma su activación y pasa su ARN en `OperationsContactArn`. La plantilla solo gestiona la asociación a las tres alarmas. Los avisos del presupuesto usan `AlertEmail` por separado. Solo en una instalación nueva, invoca la función una vez con `{"task":"seed"}` para inicializar los productos. No hay una ruta HTTP de inicialización.

Se usó Claude Code para explorar opciones de diseño y Codex para implementar el flujo, preparar pruebas, revisar la documentación y desplegar la tienda. Los resultados de las simulaciones y los del entorno de pruebas de la pasarela se distinguen en la verificación.
