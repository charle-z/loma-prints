# Loma · mapa de despliegue

Región us-east-1. El sitio y la API se sirven bajo el mismo dominio. Usa solo datos ficticios.

```mermaid
flowchart LR
  B["Móvil o escritorio"] -->|HTTPS · mismo origen| G["API Gateway HTTP API · límite por etapa"]
  B -->|Tarjeta ficticia cifrada con JWE| P["Entorno de pruebas del proveedor"]
  subgraph AWS["Cuenta personal · us-east-1"]
    G -->|Invocación restringida| F["Lambda Node.js · React estático y Nest"]
    S["Programador · cada 5 min"] -->|Reconciliar sin repetir el cobro| F
    F -->|IAM · consulta y escritura condicional| D[("DynamoDB · inventario y pedidos")]
    F -->|GetParameter · arranque| K["Parameter Store · SecureString"]
    F -->|Estado y duración| L["CloudWatch Logs · 400 días"]
    G -->|Accesos| L
    L -->|Eventos de atención| M["Métricas operativas"]
    G --> M
    M -->|Cuatro alarmas| T["AWS User Notifications"]
    T -->|Requiere confirmar suscripción| E["Correo privado de alertas"]
    U["AWS Budgets · gasto mensual"] -->|50 y 100 por ciento| E
  end
  F -->|Consulta de la llave pública de cifrado| P
  F -->|Token, referencia, monto y firma| P
```

## Qué pasa si se corta la conexión al pagar

Supongamos que queda un solo afiche. Cuando confirmas la compra, la tienda reserva esa unidad y guarda el intento en una misma operación. Así, aunque dos personas confirmen al tiempo, solo una llega a solicitar el cobro.

Si se corta la conexión justo después, la pasarela pudo haber aprobado el pago. Por eso la tienda conserva la reserva y consulta el mismo intento. Si se confirma el pago, asigna la entrega. Si se confirma el rechazo, libera la unidad. Si falta información para decidir, el pedido queda en revisión.

## Cómo se organiza el código

El [controlador de NestJS](../api/http.ts) y la [tarea programada](../api/cloud.ts) llaman al mismo [servicio de compra](../api/checkout.ts). Ahí están las reglas para reservar, cobrar y decidir qué hacer con la respuesta. El servicio usa dos [puertos](../api/ports.ts). `Store` define las operaciones de [inventario y pedidos](../api/store.ts) y `Payments` las de la [pasarela](../api/payments.ts). En las pruebas podemos simular una pasarela que deja de responder y comprobar en la base qué pasó con la reserva.

Al iniciar la aplicación le pasamos al controlador la función que obtiene la llave pública. Así podemos simular una falla al cargar la llave y comprobar que el formulario se detenga antes de reservar una unidad.

La tienda le pide el cobro directamente a la pasarela para darle una respuesta al comprador en ese momento. Si el pago sigue pendiente y el comprador cierra la pestaña, la tarea programada sigue consultando el estado. Una cola añadiría otro paso y todavía habría que averiguar si la pasarela alcanzó a cobrar.

## Tráfico y acceso

Una primera visita usa siete solicitudes al mismo origen. Las seis miniaturas viajan con la aplicación y solo la foto seleccionada se descarga a tamaño completo. API Gateway admite una ráfaga de 30 solicitudes para dar margen a varias aperturas simultáneas. La tasa sostenida sigue en cinco por segundo para la demostración.

- Por HTTPS se exponen el sitio y [cinco operaciones](../README.md#api) para ver el catálogo, obtener la llave pública de cifrado, comprar, consultar el estado y comprobar la entrega. No hay ruta administrativa, listado de compradores o búsqueda por correo. La clave de recuperación viaja en el encabezado `Idempotency-Key`. El comprobante muestra solo referencia, artículo, importe y estado.
- Al abrir el formulario, la API obtiene la llave pública de cifrado del proveedor porque el navegador no puede leerla directamente desde el origen de la tienda. La ruta solo consulta una dirección fija del entorno de pruebas. El navegador usa esa llave para cifrar la tarjeta y envía el mensaje directamente al proveedor. La llave privada del comercio y el secreto de integridad se quedan en el servidor.
- El rol de la función solo necesita leer su parámetro, escribir sus registros y operar su tabla e índice. Sin rol administrador, URL pública de Lambda, bases abiertas, acceso SSH, NAT ni servidores permanentes. La tabla es un servicio administrado con autorización IAM. El tráfico saliente usa TLS. Sin VPC dedicada no existe filtrado de salida a nivel de red.
- El almacenamiento privado de artefactos de despliegue solo sirve para publicar el paquete. Nunca se suben archivos de entorno, comprobantes de UAT, el enunciado ni datos de la sesión.
- No hay análisis de terceros ni scripts externos. La política CSP limita scripts y conexiones. Los documentos de aceptación se cargan del comercio. El sitio de pruebas no acredita cumplimiento PCI DSS. Para operar en producción habría que revisar el alcance con el adquirente, priorizar campos alojados, gestionar integridad e inventario de scripts y detección de alteraciones, accesos, retención, alertas e incidentes.

## Modelo de datos

Una tabla, cuatro tipos de fila. El índice disperso contiene solo los pagos pendientes. Las claves de ejemplo son esquemáticas.

| PK                             | SK            | Información                                                              | Acceso                                          |
| ------------------------------ | ------------- | ------------------------------------------------------------------------ | ----------------------------------------------- |
| prints                         | id del afiche | Precio y tarifas en centavos, disponibilidad                             | Consulta consistente del catálogo de seis       |
| SHA-256 de la clave de intento | payment       | Estado, referencia local y externa, importes, versión y próxima revisión | Lectura consistente y actualización condicional |
| misma clave                    | customer      | Nombre, correo y destino ficticios                                       | Escritura conjunta con la reserva               |
| misma clave                    | delivery      | Producto y referencia de compra asignados                                | Solo al aprobar                                 |
| queue = pending                | due numérico  | Índice due-index de claves                                               | Consulta por vencimiento, hasta diez por ciclo  |

El borrado diferido de los datos temporales no libera inventario. Cada cambio monetario se expresa en enteros. Se conserva el desglose al reservar bajo condición de precio vigente. Un pedido equivale a una unidad.

## Invariantes

1. Disponibles + retenidas + vendidas = inventario al iniciar. PENDING y REVIEW retienen una unidad. No hay stock negativo.
2. Una clave de intento representa un contenido. Un cambio con la misma clave se rechaza. Solo la reserva ganadora solicita el cobro. La llamada HTTP ocurre fuera de la escritura de base de datos.
3. Solo una respuesta con referencia, centavos, moneda e identificador coherentes puede cerrar la operación. Un estado terminal no vuelve a pendiente.
4. APPROVED tiene una entrega única al confirmar. Un rechazo definitivo libera una vez. Una respuesta ambigua conserva la unidad. La información personal de la entrega de prueba se desecha tras el plazo de retención.
5. Se consulta por el identificador de la pasarela con esperas crecientes y un máximo de revisiones. Si falta el identificador tras un corte, hace falta conciliación humana por referencia en el comercio. Un proceso que muere antes del envío y otro que muere después pueden dejar el mismo estado local. No se asegura ejecución exactamente una vez entre sistemas distintos.
6. Las pestañas comparten inventario, no una identidad de comprador. Dos intentos deliberadamente diferentes constituyen dos compras. La protección de reintentos depende de conservar la clave original.
7. Si el pedido aún no existe y el cliente necesita recuperarse de un corte, un cierre condicional ocupa la misma clave de pago que usaría la reserva. Ambos exigen que la fila no exista. Solo uno puede ganarla. La marca de cierre se elimina de forma diferida tras siete días. No se indexa para conciliación. Una consulta ordinaria de una clave desconocida no crea filas.

## Si se interrumpe un pago

Si dos consultas coinciden en el último intento, una puede seguir viendo el pago pendiente mientras la otra ya tiene la aprobación o el rechazo. La primera deja el pedido en revisión con la marca `pollLimitReached`. La segunda puede resolverlo si corresponde al mismo pago y a esa versión. Una discrepancia en el importe o en la identidad del pago exige revisión manual. Ninguna consulta puede cambiar un resultado definitivo.

Cuando se agotan las consultas automáticas, **Ver pago** muestra el nombre del afiche original y permite volver a consultar el mismo identificador externo una vez por minuto. DynamoDB concede el turno a una sola petición. Si hay una discrepancia, falta el identificador o queda menos de un minuto antes del vencimiento de los datos de entrega, el caso queda para revisión manual.

Cada cinco minutos se leen hasta diez pedidos vencidos, del más antiguo al más reciente. Se procesan en serie. Cuando a Lambda le quedan menos de ocho segundos, se dejan los siguientes para otro ciclo. La consulta a la pasarela puede tardar hasta 4,5 segundos y hay que guardar la respuesta.

Si un pedido falla, se aplaza un minuto sin cobrar ni tocar existencias. Solo se aplaza si sigue pendiente y conserva la fecha leída. Si falla esa escritura, se registra el error y se continúa. La indexación es eventual.

## Recuperación de la tabla

DynamoDB conserva un día de historial. Para probar la recuperación, restaura el punto elegido en una tabla aparte. Comprueba las existencias por afiche, los importes y que cada pago aprobado tenga una sola entrega dentro del plazo de retención. La tienda puede seguir usando la tabla original durante el simulacro.

Si hay que sustituir la tabla, pausa las escrituras y la tarea programada antes del cambio. Restaurar datos no revierte cobros. Reconstruye los movimientos posteriores al punto elegido y concilia las diferencias por referencia con la pasarela. Verifica el índice, los permisos, las alertas y el cifrado. Vuelve a configurar el vencimiento de registros y la recuperación continua en la nueva tabla. Reactiva el tráfico cuando cuadren los pedidos y el inventario.

## Decisiones y coste

Para esta escala una sola función sirve los archivos y la API. Aprovecha HTTPS administrado, la misma política y el mismo origen. Se paga una invocación por archivo incluso si el proceso necesita arrancar en frío. Medir latencia y solicitudes estáticas antes de añadir una distribución CDN. El programador recupera operaciones con pestaña cerrada. Un cambio en el banco no modifica DynamoDB por sí mismo.

Los registros de la API y de la función se conservan 400 días. Cada acceso incluye hora, identificador de solicitud, método, estado HTTP y latencia. El formato omite ruta, cuerpo y cabeceras. La ampliación del plazo no recupera registros ya eliminados. El almacenamiento y las copias continuas pueden generar cargos.

CloudWatch vigila cuatro señales en periodos de cinco minutos. La API puede responder con un 5xx o tardar más de ocho segundos. Lambda puede fallar o agotar su tiempo, incluso en la conciliación programada. La cuarta alarma reúne pagos en revisión, consultas con diez minutos de retraso, fallos de conciliación y errores de la pasarela. Una credencial o firma rechazada genera un aviso sin registrar su valor. Un correo inválido por sí solo no lo genera. Un periodo sin datos no confirma que el programador siga activo.

AWS User Notifications filtra los cambios a ALARM por el nombre de las cuatro alarmas de esta tienda y la región del despliegue. Recibe los eventos desde EventBridge, por lo que las alarmas no necesitan acciones directas. El [servicio cifra los avisos](https://docs.aws.amazon.com/notifications/latest/userguide/data-protection.html) en reposo. La región donde se procesan las notificaciones es una configuración compartida de la cuenta y se administra fuera de la plantilla.

El contacto de correo se administra fuera de la tienda para poder reutilizarlo sin duplicarlo ni borrarlo al retirar la demo. Comprobar la regla de eventos, la asociación del correo y su activación. Validar la recepción con un simulacro controlado antes de depender del aviso. El presupuesto utiliza su propio canal.

Usar las métricas integradas de la etapa y de la función. Seguir 5xx, duración, throttles, invocaciones y errores. Separar la duración del proveedor del tiempo total. Los eventos de aplicación incluyen únicamente campos explícitos, sin cuerpos ni cabeceras. Buscar estados REVIEW para investigar pagos ambiguos. Las alertas de gasto se actualizan con retraso y no cortan el tráfico. Para retirar la demo, verificar los pendientes, retirar el stack y eliminar únicamente el parámetro y los artefactos de esta demo.
