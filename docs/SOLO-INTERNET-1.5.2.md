# Conexión obligatoria — POS 1.5.2

Las ventas y operaciones nuevas de Android pasan directamente por la API autenticada, igual que en web. No se usa la respuesta del catálogo local para autorizar operaciones ni se encolan ventas nuevas como PROV. Para continuar una sesión al abrir la aplicación se valida el acceso con el servidor.

Una venta nueva se considera confirmada al recibir del servidor su ID y consecutivo P. El backend conserva sus transacciones, validación de inventario, precios y referencias. La pérdida de respuesta conserva la misma referencia en el formulario para reintentar idempotentemente; no se interpreta como una venta provisional nueva ni se descuenta stock local. Los borradores pueden conservarse en el dispositivo, pero requieren conexión y validación del servidor para finalizar.

Si se detecta pérdida de conexión, Vender muestra conexión obligatoria y permite comprobarla nuevamente. El error de transporte explica que se necesita internet y acceso al servidor. No se habilitan nuevas reservas del modo offline desde esta versión. Se retiraron las instrucciones que ofrecían vender sin conexión. Actualizar **todos los celulares**; una instalación antigua desconectada no puede conocer este cambio.

## Ventas anteriores

No se borran SQLite, eventos, perfiles, catálogos, borradores, recibos ni autorizaciones de versiones anteriores. La sincronización antigua permanece únicamente como mecanismo de recuperación. Los PROV previos siguen pendientes hasta que el servidor valide esas mismas operaciones; no se les cambia el nombre ni se los duplica.

Más → Ventas por validar combina las operaciones recibidas por el servidor con las que sigan exclusivamente en el celular del usuario. Estas últimas muestran su bloqueo y no ofrecen una aprobación administrativa contra un registro que aún no existe en el servidor. El botón Recuperar ventas anteriores reintenta la sincronización y actualiza la consulta. La autorización para registrar nuevas ventas sigue siendo responsabilidad del backend.

El rechazo de un borrador antiguo por un error HTTP de cliente no detiene por sí solo el envío de las demás operaciones financieras en la cola. La fila del borrador y su error se conservan. Las operaciones financieras siguen respetando su orden y requieren acuse explícito; no se omiten rechazos ni se liberan reservas de otros dispositivos.

Un cierre se bloquea mientras existan operaciones locales antiguas o provisionales pendientes de validar. Se conservan las restricciones de cierre en el backend. No se hicieron ajustes de stock ni aprobaciones/rechazos de las dos ventas reportadas: requieren su recuperación y validación reales en el equipo de origen.

## Verificación

- Pruebas del adaptador conectado con SQLite real: venta, borrador, catálogo, cliente, apertura de caja, gasto, abono y consulta rechazan falta de red sin crear registros locales ni cambiar el PROV anterior.
- Una respuesta definitiva P se conserva como confirmada; una respuesta PROV no se acepta como confirmación nueva.
- Listado combinado sin duplicados, motivos de bloqueo y protección de cierres.
- E2E: interrupción de la solicitud de venta deja cero ventas en el servidor; al reintentar con la misma referencia se confirma una sola vez. Continúa el flujo de pagos, gastos, cartera y cierres.
- TypeScript y compilación Android. Mismo applicationId y certificado; versión 1.5.2, código 23. Sin migraciones ni reinicios de datos. No se necesita cambiar el backend para el modo conectado.
- Pendiente físico: instalación en Neotek, corte/restablecimiento de red y recuperación de los PROV reales. No hay equipo ADB conectado al entorno de desarrollo.

## Archivos

`mobile/src/offline/connected-requests.js` y su prueba `server/test/connected-requests.test.js`; runtime nativo y web, API, transport, SaleScreen, DeviceSettings y PendingSalesScreen; E2E y metadatos de versión.

La prueba local DIAN permanece separada del despliegue de esta actualización; no se activa facturación electrónica.
