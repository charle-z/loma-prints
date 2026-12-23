# Pago de prueba y límites de seguridad

Usa únicamente las dos tarjetas ficticias de la ayuda y datos de contacto inventados. Al pulsar **Revisar compra**, el navegador envía los campos de la tarjeta por HTTPS directamente al proveedor. A cambio recibe un token. Solo cuando confirmas la compra envía ese token a la tienda junto con los datos del pedido.

El navegador cifra los campos de la tarjeta con JSON Web Encryption (JWE) antes de enviarlos por HTTPS. La [implementación](../web/client.ts) usa `jose` con `RSA-OAEP-256` y `A256GCM`. El tokenizador recibe un único campo, `payload`. Si la llave falta o no se puede importar, el comprador puede reintentar la preparación del pago. Nunca se reenvían los campos sin cifrar.

La llave pública del comercio identifica la cuenta de prueba. La llave pública de cifrado se obtiene al abrir el formulario y solo se usa para proteger el mensaje. El código de la página todavía puede leer lo que se escribe en los controles. Por eso sigue siendo importante verificar qué scripts se ejecutan.

## Qué pasa con cada dato

| Dato                                 | En el navegador                                                                                                                                         | En el servidor de la tienda                                                                               |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Número de tarjeta                    | Se muestra al escribir. Al salir o tras 10 segundos sin editar solo se ven los últimos cuatro si está completo. Solo admite los dos números de ejemplo. | La compra no acepta una propiedad de tarjeta sin tokenizar.                                               |
| Código de seguridad, fecha y titular | Solo se usan para tokenizar con el proveedor. Se vacían los controles al iniciar ese envío. El código se captura oculto.                                | Fuera del contrato, la base de datos y los registros de aplicación.                                       |
| Token y aceptaciones                 | Memoria temporal de la compra, sin guardarlos en el borrador de entrega.                                                                                | Se envían al proveedor. El intento conserva una huella del contenido para detectar reuso con otros datos. |
| Nombre, correo, ciudad, dirección    | Borrador por pestaña con número de cuotas durante 15 minutos por paso. Sin cifrado frente a scripts del mismo origen. El plazo limita su reutilización. | Datos sintéticos de cliente con vencimiento a siete días. La eliminación de DynamoDB es asíncrona.        |
| Referencia y clave de recuperación   | El comprobante muestra la referencia. La clave aleatoria queda en la pestaña tras enviar. Mantenerla privada.                                           | Se consulta por la huella de la clave. El comprobante nunca incluye el domicilio.                         |

Tras diez segundos sin editar el número, al salir del campo, cambiar de ventana u ocultar la pestaña, el formulario sustituye los dígitos por viñetas y conserva el número en memoria para corregirlo o enviarlo a tokenizar. Si está incompleto, oculta todos los dígitos. Volver al campo mantiene la máscara hasta la siguiente edición. La máscara solo protege la visualización. El código de la página puede acceder al número hasta que se limpia.

Tras cinco minutos sin cambios en el formulario, se borran el número, el código de seguridad, el vencimiento y el titular. Se comprueba también el plazo al recuperar la visibilidad de la pestaña. Al abandonar la página se limpian esos campos antes de que el navegador pueda restaurarla.

El formulario y el resumen tienen un plazo de 15 minutos cada uno. Recargar o escribir conserva el vencimiento del paso. Al vencer se descartan el borrador y el token, incluso si el tokenizador responde tarde. Los pagos ya enviados conservan la clave de recuperación. Estos plazos son decisiones de la demo. Ver [PCI SSC, visualización del número de tarjeta](https://www.pcisecuritystandards.org/faqs/1071/).

La protección de campos de entrega ante un número pegado por accidente es una comprobación adicional de formato. No sustituye las reglas de manejo de datos. El navegador puede conservar copias transitorias en memoria. El código de la tienda se ejecuta en una página que captura datos y por eso la tokenización por sí sola no excluye esa página del alcance de PCI DSS.

## Inventario e integridad

- Hay un único módulo JavaScript propio que ejecuta React, Redux, el formulario y la tokenización. No incluye analítica, reproductores, píxeles, etiquetas de marketing ni un SDK remoto. El único CSS compilado controla diseño, lectura y estados del formulario. Las dos tipografías se sirven desde el mismo origen.
- El empaquetado rechaza cambios en el número esperado de scripts y estilos. Inserta atributos de integridad SHA-384 para que el navegador compruebe esos dos archivos. Un cambio intencional en ese inventario requiere revisión. Ver [script de compilación](../scripts/integrity.cjs) y [versiones de las dependencias](../pnpm-lock.yaml).
- La política CSP limita los scripts al origen propio y las conexiones a la tienda y al origen de pruebas. Bloquea complementos, formularios nativos, marcos, scripts de atributos y cambios de URL base. Se aplican HTTPS, HSTS, protección de tipo de contenido y política de referencias. No se conservan respuestas de la API en la caché HTTP.
- La página es estática y no hay scripts en línea. No usa un nonce. Cada compilación fija la integridad de los recursos y las pruebas de navegador verifican el inventario en el formulario y la política de conexiones. El análisis estático restringe la inserción directa de HTML. Una prueba comprueba que el nombre recuperado de la pestaña se muestra como texto.
- Las pruebas locales comprueban el contenido que sale hacia la API, el almacenamiento de la pestaña, campos ajenos al contrato, cabeceras y la entrega binaria de archivos. ESLint aporta análisis estático. Playwright aporta validación dinámica dirigida. Ninguno sustituye una evaluación completa.

### Control de la versión publicada

El [registro de la versión](../scripts/approved-page.json) contiene huellas SHA-256 del documento de la tienda, el módulo de pago, la hoja de estilos y la política de seguridad de contenido (CSP). El flujo de integración compara la compilación local con las huellas revisadas. Si cambia la pantalla, ejecutar `pnpm run build` y `node scripts/verify-live.cjs --manifest`. Revisar las diferencias de código, dependencias, cabeceras e inventario antes de modificar ese registro por pull request. Obtener la huella de la CSP de la política de despliegue revisada. Nunca usar la respuesta de la página pública para aprobarse a sí misma.

Después del despliegue, `pnpm run verify:live` compara la compilación y la publicación. El [control independiente](../.github/workflows/integrity.yml) corre desde la rama principal todos los días a las 13:37 UTC y admite ejecución manual. Usa la referencia aprobada y solo tres GET, sin permisos de escritura, código descargado en ejecución, datos de compra ni consultas al proveedor. Rechaza redirecciones, cambios de contenido, cambios de política y cabeceras inesperadas. Se excluyen los metadatos de transporte enumerados en el [verificador](../scripts/verify-live.cjs).

Si falla, revisar la ejecución en Actions, confirmar si hubo un despliegue autorizado y conservar la evidencia. Ante un cambio sin explicar, suspender la captura de datos, investigar y restaurar una versión verificada antes de reabrirla. Revisar la causa antes de aprobar una nueva referencia. La disponibilidad de los avisos depende de la [configuración de notificaciones](https://docs.github.com/en/actions/concepts/workflows-and-actions/notifications-for-workflow-runs). [GitHub puede suspender la programación](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) tras 60 días sin actividad en un repositorio público. Al retirar la demo, desactivar este flujo.

Es una comprobación externa del contenido recibido. No observa todas las sesiones, el DOM tras ejecutar el código, las extensiones ni las respuestas de terceros. Para un comercio se debe comprobar también la entrega de alertas a una persona responsable y detectar si deja de ejecutarse el control.

## Decisiones de la demo

DynamoDB y el parámetro SecureString usan claves de AWS KMS administradas por AWS. La función exige un parámetro cifrado y evita incluir fragmentos del valor en errores de configuración. [CloudWatch Logs](https://docs.aws.amazon.com/AmazonCloudWatch/latest/logs/encrypt-log-data-kms.html) usa el cifrado predeterminado del servicio. No se aprovisionaron claves propias ni trazas de X-Ray.

Los 400 días de retención cubren el plazo de diseño de los registros, pero por sí solos no demuestran cobertura de auditoría, revisión diaria ni protección contra borrado. El borrador, los datos de entrega y los registros operativos tienen plazos distintos.

El contenedor de pruebas se ejecuta una vez y termina con el resultado de la suite. Se comprueba el arranque de la base y del servidor antes de los recorridos. Por eso no se define una sonda Docker periódica de salud. Los avisos bajos permanecen visibles en el análisis local.

## Qué quedaría para operación real

El límite de solicitudes de la etapa no inspecciona ataques. [API Gateway HTTP API](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-vs-rest.html) no admite asociar AWS WAF directamente. Para pagos reales habría que validar una protección de aplicaciones web en la entrada y evitar el acceso directo al origen.

Antes de aceptar dinero habría que acordar el alcance con el adquirente, considerar campos alojados por el proveedor, mantener inventario y autorización de scripts por cambio, separar permisos de aprobación y despliegue, ampliar la supervisión a la página en ejecución y probar la respuesta ante incidentes, y validar retención, protección de datos, registros, controles de acceso y revisiones periódicas. No se declara conformidad ni certificación.

Referencias del PCI Security Standards Council sobre [seguridad de páginas de pago](https://blog.pcisecuritystandards.org/new-information-supplement-payment-page-security-and-preventing-e-skimming) y [códigos de verificación](https://www.pcisecuritystandards.org/faqs/are-merchants-allowed-to-request-card-verification-codes-values-from-cardholders/).
