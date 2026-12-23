# Loma · mapa de despliegue

Región us-east-1. El sitio y la API se sirven bajo el mismo dominio. Usa solo datos ficticios.

```mermaid
flowchart LR
  B["Móvil o escritorio"] -->|HTTPS · mismo origen| G["API Gateway HTTP API · límite por etapa"]
  B -->|Tarjeta ficticia y llave pública| P["Entorno de pruebas del proveedor"]
  subgraph AWS["Cuenta personal · us-east-1"]
    G -->|Invocación restringida| F["Lambda Node.js · React estático y Nest"]
    S["Programador · cada 5 min"] -->|Reconciliar sin repetir el cobro| F
    F -->|IAM · consulta y escritura condicional| D[("DynamoDB · inventario y pedidos")]
    F -->|GetParameter · arranque| K["Parameter Store · SecureString"]
    F -->|Estado y duración| L["CloudWatch Logs · 400 días"]
    G -->|Accesos| L
    L -->|Eventos de atención| M["Métricas operativas"]
    G --> M
    M -->|Tres alarmas| T["AWS User Notifications"]
    T -->|Requiere confirmar suscripción| E["Correo privado de alertas"]
    U["AWS Budgets · gasto mensual"] -->|50 y 100 por ciento| E
  end
  F -->|Token, referencia, monto y firma| P
```

## Límites

Una primera visita usa siete solicitudes al mismo origen. Las seis miniaturas viajan con la aplicación y solo la foto seleccionada se descarga a tamaño completo. API Gateway admite una ráfaga de 30 solicitudes para dar margen a varias aperturas simultáneas. La tasa sostenida sigue en cinco por segundo para la demostración.

El controlador HTTP y la tarea programada llaman al mismo servicio de compra. Este depende de dos puertos, inventario y pagos. Cambiar la pasarela por una simulación no cambia las reglas de reserva, entrega ni conciliación. Los errores de negocio interrumpen la operación antes del siguiente efecto. Por ejemplo, un importe modificado se rechaza antes de reservar. Un fallo de transporte después de cobrar puede tener un resultado incierto y requiere conciliación.

El comprador necesita una referencia enseguida. La solicitud de pago es directa y la conciliación periódica usa un evento programado. Agregar una cola al cobro exigiría distinguir publicación, recepción y reintentos sin resolver por sí solo un tiempo de espera de la pasarela.

- Público por HTTPS solo el sitio y las tres operaciones de compra. No hay ruta administrativa, listado de compradores o búsqueda por correo. La clave UUID de recuperación viaja en un encabezado, nunca en la URL. El comprobante muestra solo referencia, artículo, importe y estado.
- Solo el navegador transmite el número ficticio y el CVC al tokenizador. La API rechaza campos extra. La llave pública se facilita al cliente, la privada y el secreto de integridad nunca salen del servidor. El proceso no necesita permisos de escritura en Parameter Store.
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
| queue = pending                | due numérico  | Índice due-index de claves                                               | Consulta por vencimiento, hasta tres por ciclo  |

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

Cada cinco minutos se consultan hasta tres pedidos vencidos en orden de fecha. Si la lectura o el procesamiento de uno falla, se pospone su próxima consulta un minuto. La escritura exige que siga pendiente y que conserve la fecha observada. Así, si cambia entre consultas, prevalece la actualización concurrente. La reprogramación no cobra, no altera el inventario ni consume una comprobación de la pasarela. Un cuarto pedido vencido puede avanzar en el siguiente ciclo. Si tampoco se puede escribir en la base, el proceso registra el fallo y continúa con el lote. La indexación es eventual.

Se configura una ventana de recuperación de un día en DynamoDB. Si hay que restaurar, detener nuevas escrituras y el programador, restaurar en una tabla aparte y comparar pedidos, reservas y entregas con los movimientos posteriores al punto elegido. Conciliar las diferencias por referencia con la pasarela antes de cambiar de tabla. Verificar permisos, índice y vencimientos y reactivar el tráfico solo cuando el saldo cuadre. Restaurar una tabla no revierte cobros externos.

## Decisiones y coste

Para esta escala una sola función sirve los archivos y la API. Aprovecha HTTPS administrado, la misma política y el mismo origen. Se paga una invocación por archivo incluso si el proceso necesita arrancar en frío. Medir latencia y solicitudes estáticas antes de añadir una distribución CDN. El programador recupera operaciones con pestaña cerrada. Un cambio en el banco no modifica DynamoDB por sí mismo.

Los registros de la API y de la función se conservan 400 días. Cada acceso incluye hora, identificador de solicitud, método, estado HTTP y latencia. El formato omite ruta, cuerpo y cabeceras. La ampliación del plazo no recupera registros ya eliminados. El almacenamiento y las copias continuas pueden generar cargos.

Hay tres alarmas en la consola de CloudWatch. En periodos de cinco minutos se vigila si la API da un error 5xx, si alguna respuesta supera ocho segundos y si aparece un evento de atención. El filtro de registros agrupa errores de transporte o contrato, pagos en revisión, fallos de conciliación y pedidos cuya consulta tiene diez minutos de retraso. La métrica carece de dimensiones por cliente o pedido. Son umbrales de la demo. Un periodo sin datos no dispara la alarma ni demuestra que el programador siga activo.

AWS User Notifications filtra los cambios a ALARM por el nombre de las tres alarmas de esta tienda y la región del despliegue. Recibe los eventos desde EventBridge, por lo que las alarmas no necesitan acciones directas. El [servicio cifra los avisos](https://docs.aws.amazon.com/notifications/latest/userguide/data-protection.html) en reposo. La región donde se procesan las notificaciones es una configuración compartida de la cuenta y se administra fuera de la plantilla.

El contacto de correo se administra fuera de la tienda para poder reutilizarlo sin duplicarlo ni borrarlo al retirar la demo. Comprobar la regla de eventos, la asociación del correo y su activación. Validar la recepción con un simulacro controlado antes de depender del aviso. El presupuesto utiliza su propio canal.

Usar las métricas integradas de la etapa y de la función. Seguir 5xx, duración, throttles, invocaciones y errores. Separar la duración del proveedor del tiempo total. Los eventos de aplicación incluyen únicamente campos explícitos, sin cuerpos ni cabeceras. Buscar estados REVIEW para investigar pagos ambiguos. Las alertas de gasto se actualizan con retraso y no cortan el tráfico. Para retirar la demo, verificar los pendientes, retirar el stack y eliminar únicamente el parámetro y los artefactos de esta demo.
