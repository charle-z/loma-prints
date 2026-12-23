# Operación de Loma

[Volver a la tienda y las pruebas](../README.md)

## Ejecutar localmente con la pasarela de pruebas

Con la aplicación ya compilada, inicia otra instancia de DynamoDB Local para uso manual en una terminal dedicada, desde la raíz del proyecto. Este ejemplo usa memoria volátil.

```sh
java "-Djava.library.path=.local/db/DynamoDBLocal_lib" -jar .local/db/DynamoDBLocal.jar -sharedDb -inMemory -disableTelemetry -port 8137
```

Crea un archivo local `.env` ignorado por Git con tus propios valores de pruebas para `PAY_PUBLIC`, `PAY_PRIVATE` y `PAY_INTEGRITY`. Añade `SANDBOX_URL` con la URL base HTTPS del entorno de pruebas suministrado, incluido el sufijo `/v1` sin barra final. No se admiten llaves de producción. En otra terminal ejecuta lo siguiente.

```sh
pnpm run build
pnpm run seed
pnpm start
```

Abre [la tienda local](http://127.0.0.1:3137/). La semilla inserta únicamente los productos que faltan. Al cerrar Java se pierde la información de esa sesión. Para simular compras sin contactar a la pasarela usa las pruebas de navegador.

## Contrato HTTP

La [colección de Postman](Loma.postman_collection.json) tiene seis solicitudes. Usa una copia local, sin sincronizar ni exportar valores privados. Ejecuta las solicitudes de una en una.

1. En `origin` deja la URL local o usa la [tienda publicada](https://2ta1ij7mll.execute-api.us-east-1.amazonaws.com/) sin la barra final. Ejecuta **Disponibilidad**. Comprueba que `baseURL` sea del sandbox y copia ese valor en `gateway`. Copia la llave pública en `publicKey`.
2. En **Consultar documentos de prueba**, abre los enlaces `permalink` de `data.presigned_acceptance` y `data.presigned_personal_data_auth`. Solo si aceptas, copia el `acceptance_token` de cada objeto en `acceptance` y `personal`, en ese orden.
3. Desde la raíz del proyecto, ejecuta `node scripts/demo-card.mjs approve` o `node scripts/demo-card.mjs decline`. Para el despliegue en AWS añade `aws` al final del comando. El programa pide la llave pública a la tienda y genera un mensaje cifrado con datos ficticios. Copia el resultado en `payload`, ejecuta **Tokenizar la tarjeta ficticia en sandbox** y guarda `data.id` en `token`. Genera un nuevo mensaje para cada intento.
4. Ejecuta **Comprar**. Si `key` está vacía, el script genera un UUID v4. Conserva la clave aunque se corte la conexión.
5. Consulta el estado del mismo intento. Si sigue pendiente, espera antes de volver a consultar.
6. Comprueba el cliente y la entrega. Solo debe haber entrega si se aprobó. Para otra compra, vacía `key` y genera un token nuevo.

| Operación                       | Resultado                                                                                                                                                            |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/products`             | 200 con nombre, descripción, existencias, precios, URL del entorno y llave pública del comercio                                                                      |
| `GET /api/tokenization-key`     | 200 con la llave pública de cifrado en `pem`. Si falla la consulta al proveedor o el formato es inesperado, devuelve 502 con `KEY_UNAVAILABLE`.                      |
| `POST /api/transactions`        | 200 con comprobante para resultados definitivos o 202 si queda pendiente o en revisión                                                                               |
| `POST /api/transactions/status` | 200 con el estado. Consulta pendientes vencidos y permite [revisar un pago tardío](arquitectura.md#si-se-interrumpe-un-pago)                                         |
| `GET /api/fulfillment`          | 200 con `customerRecorded` y `delivery`. La entrega solo se asigna después de aprobar y se ocultan los datos de contacto. Devuelve 404 si no hay registros vigentes. |

Los dos POST y la consulta de entrega requieren `Idempotency-Key`. Repetir la misma solicitud conserva el comprobante, incluso si el precio cambió después. La consulta admite un cuerpo vacío `{}`. Si recibes 400 con `INVALID_KEY`, revisa que `Idempotency-Key` sea un UUID v4. Con `INVALID`, revisa el cuerpo de la solicitud. Un 404 indica que falta el recurso y un 409 señala un conflicto de precio, inventario o clave. La consulta devuelve un comprobante sin datos de contacto. La ruta de compra admite un token y rechaza campos adicionales de tarjeta.

Si recibes `502 KEY_UNAVAILABLE`, revisa el evento `gateway_error` con operación `key`. Distingue entre problemas de transporte, tiempo de espera, estado HTTP y formato de la respuesta. En esta etapa aún no hay cobro ni reserva. Puedes volver a preparar el formulario.

### Qué pasa con la reserva

Las unidades disponibles, retenidas y vendidas suman el inventario inicial. Un rechazo definitivo devuelve la unidad una sola vez. Si la pasarela rechaza la creación por autenticación o por un campo inválido reconocido, el intento termina en `ERROR` y se libera la reserva.

Si se repite la referencia, se pierde la respuesta o falla la validación del mensaje, no se da por hecho que el cobro falló. Con un identificador externo se puede consultar el estado original. Sin él, el pago queda en `REVIEW` hasta que alguien lo concilie. La tienda no reenvía el cobro.

Cerrar la pestaña no detiene la conciliación de pagos pendientes. Si las consultas automáticas se agotan y se perdió la pestaña original, conserva la referencia del aviso y contrasta el identificador, la referencia, el importe y la moneda con el proveedor. Si hay diferencias o falta una confirmación definitiva, mantén la reserva. La demo no incluye una consola para ajustar pedidos manualmente. Evita editar el inventario por separado.

Un 429 o un 5xx de la pasarela genera `gateway_error`. Revisa la operación, el código HTTP y la duración. Para errores internos, contrasta la hora del aviso con los errores de Lambda y los registros de acceso. No hay trazas con el cuerpo del pedido ni con los mensajes originales de las excepciones.

Cuando falla dos veces el guardado inicial de un resultado con identificador externo, busca el evento `reconcile_attention` con motivo `save`. Consulta el pedido por su referencia antes de intervenir. La escritura pudo completarse aunque se perdiera la respuesta. Si la referencia sigue sin confirmación, conserva la reserva y verifica el estado con el proveedor. El adaptador limita los reintentos por conflicto de DynamoDB a dos por escritura.

### Si se corta la conexión al pagar

Una consulta que responde `404 MISSING` solo indica que aún no se encontró el intento. Si el navegador todavía no recibió un comprobante, en la siguiente consulta de estado pide `{"closeIfMissing":true}`. La reserva y el cierre compiten por la misma clave en DynamoDB.

- Si ya existe la reserva, el cierre no la modifica. Se recupera su estado sin volver a solicitar un cobro.
- Si el cierre gana, la API responde `409 CLOSED`. La tienda avisa que no se creó el pedido y permite iniciar otro. La marca de cierre bloquea una solicitud tardía con la clave anterior. Solo lleva la clave derivada, el indicador de cierre y el vencimiento de siete días. No crea cliente o entrega ni mueve stock.
- Si la red sigue sin responder tras cinco consultas, la tienda muestra un aviso y conserva la clave en la pestaña. **Consultar estado** recupera ese intento sin volver a cobrar.

## Medición local

`pnpm run bench` compila la tienda y arranca una base efímera, la API real de la aplicación y Chromium con conexiones limitadas al origen local. El puerto de pagos responde con datos sintéticos. Mide el catálogo, la disponibilidad de las imágenes y la apertura del formulario en 375 × 667. Envía diez pares de rechazos y aprobaciones y verifica el inventario después de cada par. Mide también la repetición de la misma compra y la consulta de estado.

Al final cuatro solicitudes simultáneas con una clave comparten un solo cobro. Otras cuatro con claves distintas disputan la última unidad. Debe haber una aprobación y tres conflictos. El comando falla si el inventario o el contador de cobros rompe esas condiciones. Informa mediana y p95 por rango más próximo. Para diez muestras ese p95 es el máximo. Los tiempos incluyen trabajo local de navegador o HTTP, según el indicador, y no representan la capacidad de la pasarela.

La prueba opcional de k6 en `tests/local-load.js` consulta solo el catálogo local con un usuario y veinte iteraciones. Requiere el servidor de desarrollo en ejecución. No cambies su destino a un entorno compartido.

## Integración continua

[GitHub Actions](../.github/workflows/verify.yml) comprueba cada propuesta a `main` y cada cambio integrado. Instala el archivo de bloqueo sin scripts de instalación, ejecuta `pnpm audit` con umbral moderado y valida la huella de DynamoDB Local 3.3.1 antes de abrir el ZIP. La [distribución oficial](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/DynamoDBLocal.DownloadingAndRunning.html) usa una URL que cambia de contenido. Si la huella cambia, revisar la versión y la suma del proveedor antes de actualizarla.

El trabajo ejecuta `pnpm run check`, comprueba el paquete de Lambda y la plantilla con `sam validate --lint`, y prueba la tienda local en tres navegadores. Tiene permiso de lectura del repositorio, sin credenciales de nube, cobros, pruebas de carga ni despliegue automático. La aprobación, el rechazo y la recuperación de un estado pendiente se simulan de forma independiente de la detección de la marca.

El [contenedor de pruebas](../scripts/Browser.Dockerfile) incluye las bibliotecas de Linux para los tres motores. El [script de ejecución](../scripts/check-browser.sh) monta Node, Java, los navegadores y la suite en modo de lectura. El proceso se ejecuta como usuario sin privilegios, sin red externa y sin capacidades de Linux. Tiene límites de dos CPU, 2 GiB de memoria y 512 procesos. Solo los directorios temporales de trabajo y capturas necesitan escritura. La tienda desplegada usa un ZIP de Lambda.

El pipeline comprueba las dependencias, secretos, configuración e imagen de pruebas con Trivy y bloquea hallazgos altos o críticos. pnpm verifica el archivo de bloqueo, desactiva los scripts de instalación y rechaza dependencias indirectas de orígenes no convencionales. Para nuevas versiones se exige un día de antigüedad. Las cinco excepciones exactas en `pnpm-workspace.yaml` son versiones ya instaladas y cotejadas por integridad al migrar.

El [detalle de seguridad](seguridad.md) explica los campos de tarjeta, los permisos de la página, el inventario de scripts y los límites de los controles. El [control de la versión publicada](../.github/workflows/integrity.yml) revisa diariamente la página, el script, el estilo y las cabeceras frente a las huellas aprobadas. Para comprobarlo después de compilar, ejecuta `pnpm run verify:live`.

## Despliegue

`pnpm run bundle` produce únicamente el paquete de ejecución en `dist/lambda`. La plantilla AWS SAM utiliza API Gateway HTTP API, Lambda ARM64, DynamoDB bajo demanda, EventBridge Scheduler, registros de CloudWatch y un presupuesto con notificaciones.

El despliegue necesita un parámetro privado SecureString con las tres variables de pruebas en JSON, la URL pública de la pasarela de pruebas en el parámetro `SandboxUrl`, un correo de alertas y autorización para crear los roles de la plantilla. Revisa los recursos y los costos antes de desplegar en otra cuenta.

Antes del despliegue, comprueba que la cuenta tenga una región de notificaciones activa en AWS User Notifications. Si no hay ninguna, [configura el centro regional](https://docs.aws.amazon.com/notifications/latest/userguide/getting-started.html) una sola vez. Usa un contacto de correo de la cuenta, confirma su activación y pasa su ARN en `OperationsContactArn`. La plantilla asocia las cuatro alarmas a ese contacto. Los avisos del presupuesto usan `AlertEmail` por separado.

Al instalar la tienda o añadir afiches, invoca la función con `{"task":"seed"}`. Solo crea los productos que faltan y conserva las existencias de los demás, incluso si están agotados. No hay una ruta HTTP de inicialización.
