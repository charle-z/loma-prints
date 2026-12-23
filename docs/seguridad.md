# Pago de prueba y límites de seguridad

La tienda solo admite las tarjetas ficticias que aparecen en la ayuda. No se deben introducir datos reales de personas ni tarjetas. El objetivo es que el servidor del comercio no reciba el número de tarjeta ni el código de seguridad en el flujo normal.

## Qué pasa con cada dato

| Dato                                 | En el navegador                                                                                                                                | En el servidor de la tienda                                                                               |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Número de tarjeta                    | Se muestra al escribir. Al salir quedan visibles los últimos cuatro dígitos si está completo. Solo admite los dos números de ejemplo.          | La compra no acepta una propiedad de tarjeta sin tokenizar.                                               |
| Código de seguridad, fecha y titular | Solo se usan para tokenizar con el proveedor. Se vacían los controles al iniciar ese envío. El código se captura oculto.                       | Fuera del contrato, la base de datos y los registros de aplicación.                                       |
| Token y aceptaciones                 | Memoria temporal de la compra, sin guardarlos en el borrador de entrega.                                                                       | Se envían al proveedor. El intento conserva una huella del contenido para detectar reuso con otros datos. |
| Nombre, correo, ciudad, dirección    | Borrador por pestaña con número de cuotas durante 15 minutos. Sin cifrado frente a scripts del mismo origen. El plazo limita su reutilización. | Datos sintéticos de cliente con vencimiento a siete días. La eliminación de DynamoDB es asíncrona.        |
| Referencia y clave de recuperación   | El comprobante muestra la referencia. La clave aleatoria queda en la pestaña tras enviar. Mantenerla privada.                                  | Se consulta por la huella de la clave. El comprobante nunca incluye el domicilio.                         |

Al salir del campo, cambiar de ventana u ocultar la pestaña, el formulario sustituye los dígitos por viñetas y conserva el número en memoria para corregirlo o enviarlo a tokenizar. Si está incompleto, oculta todos los dígitos. Volver al campo mantiene la máscara hasta la siguiente edición. La máscara solo protege la visualización. El código de la página puede acceder al número hasta que se limpia.

Tras cinco minutos sin cambios en el formulario, se borran el número, el código de seguridad, el vencimiento y el titular. Se comprueba también el plazo al recuperar la visibilidad de la pestaña. Al abandonar la página se limpian esos campos antes de que el navegador pueda restaurarla. La dirección y las cuotas siguen las reglas del borrador. Los cinco minutos son una decisión de la demo. Ver [PCI SSC, visualización del número de tarjeta](https://www.pcisecuritystandards.org/faqs/1071/).

La protección de campos de entrega ante un número pegado por accidente es una comprobación adicional de formato. No sustituye las reglas de manejo de datos. El navegador puede conservar copias transitorias en memoria. El código de la tienda se ejecuta en una página que captura datos y por eso la tokenización por sí sola no excluye esa página del alcance de PCI DSS.

## Inventario e integridad

- Hay un único módulo JavaScript propio que ejecuta React, Redux, el formulario y la tokenización. No incluye analítica, reproductores, píxeles, etiquetas de marketing ni un SDK remoto. El único CSS compilado controla diseño, lectura y estados del formulario. Las dos tipografías se sirven desde el mismo origen.
- El empaquetado rechaza cambios en el número esperado de scripts y estilos. Inserta atributos de integridad SHA-384 para que el navegador compruebe esos dos archivos. Un cambio intencional en ese inventario requiere revisión. Ver [script de compilación](../scripts/integrity.cjs) y [versiones de las dependencias](../pnpm-lock.yaml).
- La política CSP limita los scripts al origen propio y las conexiones a la tienda y al origen de pruebas. Bloquea complementos, formularios nativos, marcos, scripts de atributos y cambios de URL base. Se aplican HTTPS, HSTS, protección de tipo de contenido y política de referencias. No se conservan respuestas de la API en la caché HTTP.
- `pnpm run verify:live` consulta el documento publicado y sus dos recursos activos contra una compilación aprobada de la misma revisión. Solo lee esas tres rutas de la demo. Rechaza redirecciones y da error si cambian bytes o cabeceras comprobadas. Ejecutarlo con la rama recién compilada y verificar el resultado antes de compartir. Es una comprobación puntual, sin supervisión continua. Nunca aprobar una diferencia actualizando la línea base sin revisar su causa.
- Las pruebas locales comprueban el contenido que sale hacia la API, el almacenamiento de la pestaña, campos ajenos al contrato, cabeceras y la entrega binaria de archivos. ESLint aporta análisis estático. Playwright aporta validación dinámica dirigida. Ninguno sustituye una evaluación completa.

## Qué quedaría para operación real

## Decisiones de la demo

Los grupos de registros usan el cifrado del servicio y la tabla usa la clave administrada por AWS. Trivy recomienda claves administradas por el cliente y trazas de X-Ray. Para este volumen se conservan los identificadores de petición, métricas y registros de siete días. La aplicación no necesita administrar claves propias ni enviar segmentos de trazas. Al pasar a un entorno de pagos reales habría que revisar ambas decisiones con el responsable de seguridad.

El contenedor de pruebas se ejecuta una vez y termina con el resultado de la suite. Se comprueba el arranque de la base y del servidor antes de los recorridos. Por eso no se define una sonda Docker periódica de salud. Los avisos bajos permanecen visibles en el análisis local.

Antes de aceptar dinero habría que acordar el alcance con el adquirente, considerar campos alojados por el proveedor, mantener inventario y autorización de scripts por cambio, separar permisos de aprobación y despliegue, automatizar comprobaciones independientes del contenido que recibe el navegador con alertas y respuesta a incidentes, y validar retención, protección de datos, registros, controles de acceso y revisiones periódicas. No se declara conformidad ni certificación.

Referencias del PCI Security Standards Council sobre [seguridad de páginas de pago](https://blog.pcisecuritystandards.org/new-information-supplement-payment-page-security-and-preventing-e-skimming) y [códigos de verificación](https://www.pcisecuritystandards.org/faqs/are-merchants-allowed-to-request-card-verification-codes-values-from-cardholders/).
