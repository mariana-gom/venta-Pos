/** Human operation names; preserve the server's reason and never expose SQL/internal errors here. */
export function operationFailureTitle(path,method='GET'){
 const route=path.split('?')[0],verb=method.toUpperCase();
 if(/^\/expenses\/evidence/.test(route))return verb==='GET'?'No se pudo cargar el comprobante del gasto':'No se pudo cargar la fotografía del gasto';
 if(/^\/expenses(?:\/|$)/.test(route)||/^\/cash-sessions\/[^/]+\/expenses$/.test(route))return verb==='GET'?'No se pudieron cargar los gastos':'No se pudo registrar el gasto';
 if(/^\/sales(?:\/|$)/.test(route))return verb==='GET'?'No se pudo cargar la venta o su historial':'No se pudo confirmar la venta';
 if(route==='/sale-drafts')return 'No se pudo iniciar la venta';
 if(/^\/collections(?:\/|$)/.test(route))return verb==='GET'?'No se pudieron cargar los abonos':'No se pudo registrar el abono';
 if(/^\/accounts(?:\/|$)/.test(route))return 'No se pudo cargar la cuenta del cliente';
 const resources={products:['el producto','los productos'],customers:['el cliente','los clientes'],users:['el usuario','los usuarios'],agents:['el vendedor','los vendedores'],routes:['la ruta','las rutas'],platforms:['el medio de pago','los medios de pago']};
 const resource=resources[route.split('/')[1]];
 if(resource)return verb==='GET'?`No se pudieron cargar ${resource[1]}`:`No se pudo ${verb==='POST'?'crear':verb==='DELETE'?'desactivar':'guardar'} ${resource[0]}`;
 if(/^\/deliveries/.test(route))return verb==='GET'?'No se pudieron cargar las entregas':'No se pudo registrar la entrega';
 if(/^\/inventory/.test(route))return verb==='GET'?'No se pudo cargar el inventario':'No se pudo guardar el ajuste de inventario';
 if(route==='/route/close')return 'No se pudo cerrar la ruta';
 if(/^\/route-cycles/.test(route))return verb==='GET'?'No se pudo cargar la información de rutas':'No se pudo abrir la ruta';
 if(/^\/cash-sessions/.test(route))return verb==='GET'?'No se pudo cargar la información de caja':route.endsWith('/close')?'No se pudo cerrar la caja':'No se pudo abrir la caja';
 if(/^\/auth\/login/.test(route))return 'No se pudo iniciar sesión';
 return verb==='GET'?'No se pudo cargar la información':'No se pudo completar la operación';
}
export function annotateOperationError(error,path,method){
 const failure=error instanceof Error?error:new Error('Ocurrió un error inesperado. Inténtalo nuevamente.');
 if(!failure.operationTitle)failure.operationTitle=operationFailureTitle(path,method);
 return failure;
}
