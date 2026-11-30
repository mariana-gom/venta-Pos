# Avisos de operaciones — 1.5.1

Los errores de las acciones realizadas con el control común de operaciones ahora se muestran también dentro de los formularios modales. Antes, el aviso principal quedaba detrás de la hoja abierta, aunque el servidor ya devolvía el motivo correcto.

La alerta incluye el nombre de la operación y conserva el motivo del servidor. Ejemplo: **No se pudo crear el producto** / **El código 00001 ya pertenece a otro producto.** El formulario permanece abierto y conserva nombre, código y precios; se puede corregir el código y guardar nuevamente. No se cambia la validación de códigos únicos del backend.

Las operaciones de productos, clientes, usuarios, vendedores, rutas, inventarios, ventas, abonos, caja y gastos reciben títulos comprensibles. Los errores de una consulta posterior al guardado se identifican como fallos al cargar información, sin afirmar que una creación ya confirmada haya fallado.

En gastos, un error de consulta muestra su motivo y un botón para reintentar. No se confunde con una consulta exitosa sin gastos. Los fallos al cargar los datos de la caja se indican por separado. La carga de fotografías conserva los campos y la vista previa al fallar; permite volver a intentar. Una respuesta malformada no deja el formulario esperando indefinidamente. No se registra el gasto antes de confirmar su fotografía. Se mantienen los identificadores idempotentes para reintentar sin duplicación.

## Archivos

- Nuevos: `mobile/src/OperationFeedback.tsx` (estado compartido de avisos), `mobile/src/operation-errors.js` (títulos y contexto) y `server/test/operation-errors.test.js`.
- Actualizados: `mobile/App.tsx`, `mobile/src/ui.tsx`, `mobile/src/api.ts`, `mobile/src/ExpensesScreen.tsx`, `scripts/business-e2e.mjs` y metadatos de versión (`mobile/app.json`, `mobile/package.json`, `package-lock.json`).
- Sin migraciones ni cambios de datos o reglas financieras/inventario del backend. La actualización visual de Android requiere instalar el APK nuevo; un despliegue de Coolify por sí solo no cambia los formularios incluidos en un APK ya instalado.

## Pruebas

- Prueba de mensajes: conserva motivo, estado HTTP y detalles; diferencia crear/editar/cargar y fallos de actualización posteriores a una operación exitosa.
- Playwright: creación con código duplicado rechazada sin insertar producto; alerta visible dentro del modal en 320/390/768/1280 px; conserva campos; corrección del código y creación exitosa.
- Playwright: fallo HTTP al consultar gastos muestra aviso y reintento, sin mostrar un falso estado vacío; recuperación posterior correcta.
- Playwright: fallo al subir fotografía conserva descripción, importe e imagen y no crea un gasto. El flujo existente de respuesta perdida/reintento sigue registrando un único gasto.
- El resto del flujo E2E de negocio pasó: vendedores, mayoristas, pestañas, pagos/crédito, cartera, gastos/evidencias, cierres, PDF y reapertura.
- TypeScript y compilación Android release comprobados. Misma aplicación y certificado; versión 1.5.1, código 22. Pendiente: comprobación visual en la Neotek física, sin dispositivo ADB conectado.
