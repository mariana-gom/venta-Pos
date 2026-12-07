# Versión 1.5.3: cliente Especial y comprobantes

La rama de actualización es `deploy/backend-pos`. Android conserva `com.ventapos.mobile`, con versión 1.5.3 y versionCode 24.

## Cambios

- Clientes: Normal, Mayorista y Especial, tanto en administración como durante la venta.
- Productos: precio especial independiente; al dejar el nuevo campo vacío usa el mayorista introducido. Los productos existentes reciben una copia inicial del mayorista al migrar. Si no hay precio mayorista, no se inventa uno: queda pendiente de configuración para vender a Especial.
- Cambiar el precio mayorista después de la migración no cambia un precio especial ya guardado. El precio aplicado se conserva en el borrador y en la venta histórica.
- Comprobantes: imágenes específicas para PDF de 640 px (aproximadamente 159 KB frente a 1,4 MB), con proporciones y contenido conservados. Caché de hasta 16 renderizados por conexión de base de datos para documentos antiguos, sin modificar los originales. Cambiar datos del comprobante invalida la entrada de caché.
- Compartir desde una venta ya consultada reutiliza sus datos para el nombre del archivo; evita consultar de nuevo el detalle. La descarga del PDF sigue autenticándose en el servidor.

## Actualización

1. Respaldar la base SQLite con el procedimiento de respaldo habitual.
2. Desplegar esta rama en el recurso backend-pos de Coolify conservando el volumen `/data`.
3. El arranque amplía la restricción de `customer_profiles` mediante una copia transaccional que conserva los perfiles existentes. Crea `product_special_pricing` y copia los precios mayoristas sin sobrescribir precios especiales ya configurados. No cambia ventas, pagos, inventario ni clientes existentes.
4. Instalar el APK 1.5.3 como actualización, sin desinstalar ni borrar datos. Se requiere el backend actualizado para registrar Especial; instalar solo el APK no actualiza el servidor.

## Verificación

Suite de servidor, TypeScript, exportación web y ensamblado Android. Pruebas específicas: migración desde el esquema anterior, reinicio sin sobrescribir precios especiales, ausencia de precios sin inventar valores, ventas Especial al precio correcto, cambio a Normal, precio histórico bloqueado, permisos, PDFs de ambos anchos y tamaño reducido, caché de documentos antiguos y cambios del cliente.

La velocidad real de WhatsApp, el servicio de impresión del dispositivo y la instalación física requieren verificación en la terminal. La aplicación continúa requiriendo internet para las operaciones.

## Corrección del cierre de ruta

El cierre ignora borradores que solo contienen vendedor/cliente y selectores por defecto, sin productos ni datos de pago. Conserva esos borradores en su apertura histórica; no los elimina ni los convierte en ventas. Los productos, importes, referencias de pago y observaciones siguen bloqueando el cierre, incluso cuando el total provisional indica cero. Una nueva apertura no recupera pestañas de la anterior.

Verificado con 58 pruebas y TypeScript, incluida creación de rutas y edición de un cliente existente a Especial. Este ajuste es del servidor y funciona con el APK 1.5.3.
