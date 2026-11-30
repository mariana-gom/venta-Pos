# POS 1.5.0: ventas provisionales, pestañas y sincronización

## Funcionamiento

Android descarga automáticamente el catálogo al iniciar sesión y al abrir/consultar su caja, con la ruta y apertura activas, clientes autorizados, vendedores y precios. Cada equipo puede guardar ventas en su propia SQLite sin dividir inventario entre celulares. Se necesita conexión para el primer acceso y para abrir la caja/ruta; después las ventas pueden continuar sin señal. La web conserva su funcionamiento conectado a la API y agrega los borradores con pestañas.

Cada confirmación Android guarda atómicamente el comprobante provisional y su evento antes de enviar. Un reintento recupera la misma operación. La sincronización comprueba usuario, cliente, vendedor, apertura original, caja, precio congelado, cantidades, referencias y stock compartido, dentro de transacciones.

- Con stock: registra una venta definitiva con consecutivo P y genera inventario, pagos y cartera una sola vez.
- Sin stock: conserva la operación en **Más → Ventas por validar**; no genera venta definitiva, ingreso, deuda ni descuento de inventario. Una entrega/ajuste suficiente provoca un nuevo intento automático.
- Otras novedades, como referencia duplicada o caja/apertura ya cerrada: revisión administrativa; no se ignoran estas validaciones.
- Administrador: puede reintentar, rechazar con motivo, o **Ajustar faltante y confirmar**. Esta última acción registra un ajuste positivo por el faltante y su auditoría antes de confirmar, todo atómicamente. Solo debe usarse si esa mercancía se entregó realmente. Si falla la confirmación, revierte también el ajuste.
- Rechazar conserva el registro y la decisión; no crea una devolución ficticia. Si se recibió dinero físicamente, el responsable debe resolverlo con el cliente.

El comprobante provisional muestra PROV y la advertencia de validación pendiente. Al confirmar, se reemplaza localmente por la venta definitiva. El dinero indicado en un comprobante provisional todavía no está contabilizado en caja: se incorpora una sola vez al confirmar.

La app reintenta al recuperar red, volver al primer plano y cada 30 segundos mientras está activa. Android también puede ejecutar una tarea de fondo, según las restricciones del sistema; no se garantiza un intervalo exacto con la aplicación cerrada. Las credenciales del dispositivo siguen protegidas en SecureStore. No borrar datos ni desinstalar con operaciones locales pendientes.

## Borradores y otras mejoras

- Pestañas independientes con vendedor, cliente fijo, precios, carrito, cantidades, medios de pago, referencias y demás campos. Guardado local y en servidor, por usuario, dispositivo y apertura. Reanudación al recargar. Finalizar/cancelar afecta únicamente esa pestaña; cancelación con información pide confirmación.
- Los borradores no generan ventas, caja, cartera ni stock definitivo. En web se validan los compromisos de otras pestañas al agregar/confirmar. En Android provisional se permite exceder el stock: la comprobación definitiva ocurre al sincronizar, como se solicitó.
- Cierres de ruta bloqueados con borradores no vacíos o provisionales conocidas pendientes; cierre de caja bloqueado con provisionales pendientes de esa caja. Cada terminal también comprueba su cola antes de cerrar. El servidor no puede detectar ventas que sigan únicamente en otro equipo desconectado: sincronizar **todos** los celulares antes del cierre. Si llega una venta de una apertura ya cerrada, queda para revisión; nunca se mueve silenciosamente a otra jornada.
- Stock actual filtrado por la apertura activa y sus entregas/ajustes. Cerrada o nueva sin entrega: lista vacía, sin borrar historia.
- PDF al descargar/compartir: `Factura_NombreCliente_DD-MM-AAAA.pdf`, nombre saneado y fecha original en Colombia. Se aplica también al archivo que Android comparte por WhatsApp.
- Historial: total, pago inicial y todas sus líneas de pago, saldo actualizado; contado con desglose completo.
- Recaudos: únicamente cobros independientes posteriores. Los pagos iniciales siguen en la venta y en los ingresos de caja, sin proyección duplicada en `/collections`, filtros ni totales de recaudos.

Las reservas de stock del protocolo anterior siguen siendo compatibles. No se liberan reservas de otros equipos ni se descartan colas antiguas desconocidas. La terminal de origen debe sincronizar y finalizar su reserva anterior para pasar automáticamente al nuevo catálogo.

## Base de datos y actualización

Migraciones automáticas y repetibles al arrancar el backend:

- `sale-workspaces-schema.sql`: `sale_workspaces`, índices por apertura y borrador; estado provisional mutable y revisión para evitar sobrescrituras viejas.
- `pending-sales-schema.sql`: `pending_route_sales`, índices y protección de origen inmutable/no eliminación. Guarda apertura, usuario, equipo, caja, catálogo emitido, entrada original, importe, estado y decisión.

No se reinicia la generación de datos ni se borran ventas, clientes, productos, pagos o históricos. Sin nuevas variables de entorno. La base SQLite y su volumen persistente se conservan. Desplegar primero el backend en `deploy/backend-pos` y después instalar el APK 1.5.0 **encima de la aplicación existente**.

Preflight sobre copia consistente de producción: 60 tablas existentes conservaron sus hashes al aplicar las migraciones dos veces; `integrity_check=ok`, sin errores de claves foráneas. Copia previa: `/data/backups/before-local-first-150-2026-11-30T03-46-34.565Z.sqlite`. La copia contenía 95 ventas, 52 clientes, 40 productos, 11 cajas y 351 movimientos de inventario. El ensayo no registró operaciones comerciales en producción.

## Validación

- Backend: 48 pruebas aprobadas en la suite completa, incluidos precios por cliente, pagos, referencias, crédito, abonos, evidencias, stock por ruta, permisos, cierres e históricos. Pruebas nuevas con dos dispositivos, solicitudes concurrentes, falta de stock, productos sin entrega, ajustes/entregas con reintento automático, rechazo y confirmación administrativa, sin duplicación ni stock negativo.
- SQLite local real en archivo: venta de 12 unidades con solo 10 en catálogo; crédito con efectivo/Bold, recuperación al reabrir, cola idempotente, estado pendiente tras recepción, confirmación posterior y rollback ante fallo de escritura. Antes de confirmar no afecta caja ni historial de ventas definitivas.
- E2E Playwright: tres pestañas, compromiso de stock, cambio y cancelación independientes, recarga conservando pagos y referencias; flujo existente de usuarios, dos vendedores, escáner teclado, mayorista, crédito, VARIOS, abonos, gasto/evidencia, cierres, PDF y reapertura. Anchos 320, 390, 768 y 1280 px. Descarga PDF comprobada con nombre del cliente/fecha. PDF ejemplo: una página, 58 mm reales y altura dinámica, render inspeccionado.
- TypeScript y compilación Android release verificadas. APK 1.5.0, versionCode 21, `com.ventapos.mobile`, ARMv7/ARM64, minSdk 24. Se conserva el certificado de las versiones instaladas: SHA-256 `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`.
- Pendiente real: instalar y probar modo avión, reconexión e impresión en la Neotek física. No había equipo ADB conectado. La prueba SQLite verifica la lógica local compartida; no sustituye la prueba física de Android.

## Archivos principales

Nuevos: `mobile/src/SaleTabs.tsx`, `SaleWorkspace.tsx`, `PendingSalesScreen.tsx`; `server/src/document-name.js`, `sale-workspaces.js`, `sale-workspaces-schema.sql`, `pending-sales.js`, `pending-sales-schema.sql`; `server/test/pos-workspaces-auto.test.js`.

Actualizados: App y tipos; SaleScreen, HistoryScreen, OperationsScreen, InventoryScreen, MenuScreen, RouteClosureScreen, DeviceSettings, Receipt; API, runtime nativo, store, route-store y formatos de impresión; app/package/lockfile de versión. Backend: app, db, commerce, service, sync, validation, route-operations, compatibilidad offline-route y lista de dependencias del mantenimiento existente. Pruebas: business-e2e y route-cycles-evidence.
