# Actualizaciones automáticas y copias de seguridad (1.6.0)

## Actualizaciones automáticas de la app

Desde el APK **1.6.0**, los cambios de pantallas, textos y lógica llegan solos a las terminales. Ya no hace falta pasar el APK por LocalSend.

### Cómo publicar un cambio
1. Haz y prueba el cambio en `mobile/`.
2. Ejecuta `npm run publish:update`. Este comando:
   - exporta la app para Android;
   - firma el paquete con la llave privada `secrets/updates-keys/private-key.pem`;
   - lo deja en `server/updates/<runtimeVersion>/android`.
3. Sube los cambios a GitHub. Coolify despliega el servidor, que publica el paquete.
4. La terminal descarga el paquete al abrir la app o al volver a ella, y muestra **"Hay una actualización lista · Reiniciar"**. No se reinicia sola, para no interrumpir una venta.

### Cuándo sí hace falta un APK nuevo
- Solo cuando cambia algo **nativo**: módulos (impresora, escáner), permisos o dependencias de Expo.
- En ese caso, sube `runtimeVersion` en `mobile/app.json` (por ejemplo, `dok-1` → `dok-2`), compila el APK e instálalo.
- Las terminales con el APK anterior no reciben paquetes de la nueva versión nativa. Así se evita que un paquete use código nativo que no tienen.

### Seguridad
- La app **solo acepta paquetes firmados** con la llave privada. El certificado público está en `mobile/certs/certificate.pem` y va dentro del APK.
- La llave privada **no se sube a GitHub** (`secrets/` está en `.gitignore`). Guarda una copia en un lugar seguro.
- **Si se pierde la llave**, no se pueden publicar más actualizaciones: hay que generar otra y volver a instalar un APK con el nuevo certificado.

## Copias de seguridad de la base de datos

- El servidor crea **una copia completa diaria**: al arrancar y revisando cada hora si ya existe la del día (hora de Colombia).
- La copia usa la API de respaldo de SQLite, que es consistente aunque haya ventas en curso.
- Incluye las evidencias de gastos.
- Se guardan en `BACKUP_DIR`, por defecto `/data/backups`, dentro del volumen persistente.
- Se conserva **la copia más reciente de cada uno de los últimos 14 días**. Para cambiarlo, usa `BACKUP_KEEP_DAYS`. Las copias manuales hechas con `npm run backup` también entran en esa limpieza.
- `BACKUP_SCHEDULE=off` desactiva las copias automáticas.
- El administrador las ve en **Perfil y configuración → Copias de seguridad**, donde puede:
  - revisar la fecha de la última copia;
  - **crear una copia ahora**;
  - **descargarlas**.
- Las copias están en el mismo servidor que la base. Por eso conviene **descargar una cada semana** y guardarla fuera: en Drive o en una USB.
- **Para restaurar:** detén el servidor, reemplaza `/data/pos.sqlite` por la copia descargada y vuelve a iniciarlo.

## Venta rápida y actualizar precios en una venta en curso

- **Repetir pedido:** al elegir un cliente aparece su último pedido no anulado. "Repetir pedido" lo carga en el carrito con los **precios vigentes de hoy** y omite lo que no está disponible. Las cantidades se pueden editar antes de cobrar.
- **Más vendidos:** los 6 productos más vendidos de la ruta en los últimos 30 días, para agregarlos con un toque.
- **Clientes recientes:** al elegir cliente, los últimos atendidos por el usuario aparecen primero.
- **Actualizar precios y productos:** cada venta congela los precios y los productos disponibles al elegir el cliente. Si el administrador corrige un precio o entrega un producto nuevo mientras la venta está abierta, este botón crea un borrador nuevo con lo vigente para el mismo cliente y vendedor.
  - Se conservan el carrito y la pestaña.
  - La app avisa qué precios cambiaron.
  - El borrador anterior queda como historial; los borradores son inmutables.
  - Una venta ya registrada no cambia de precio.
