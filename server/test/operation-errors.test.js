import test from 'node:test';
import assert from 'node:assert/strict';
import {operationFailureTitle,annotateOperationError} from '../../mobile/src/operation-errors.js';
test('Mensajes por operación conservan el motivo, estado HTTP y detalles del rechazo',()=>{
 const reason=Object.assign(new Error('El código 00001 ya pertenece a otro producto.'),{status:409,detail:'POST /products'}),error=annotateOperationError(reason,'/products','POST');
 assert.equal(error,reason);assert.equal(error.operationTitle,'No se pudo crear el producto');assert.equal(error.message,'El código 00001 ya pertenece a otro producto.');assert.equal(error.status,409);assert.equal(error.detail,'POST /products');
 assert.equal(operationFailureTitle('/products/a','PUT'),'No se pudo guardar el producto');
 assert.equal(operationFailureTitle('/expenses?from=2026-11-29'),'No se pudieron cargar los gastos');assert.equal(operationFailureTitle('/cash-sessions/a/expenses'),'No se pudieron cargar los gastos');assert.equal(operationFailureTitle('/expenses','POST'),'No se pudo registrar el gasto');assert.equal(operationFailureTitle('/expenses/evidence?session_id=a','POST'),'No se pudo cargar la fotografía del gasto');
 assert.equal(operationFailureTitle('/collections','POST'),'No se pudo registrar el abono');assert.equal(operationFailureTitle('/sales','POST'),'No se pudo confirmar la venta');assert.equal(operationFailureTitle('/route/close','POST'),'No se pudo cerrar la ruta');
 // A follow-up refresh error must not be mislabeled as a failed creation that already succeeded.
 const refresh=annotateOperationError(new Error('No hay conexión.'),'/products','GET');assert.equal(annotateOperationError(refresh,'/products','POST').operationTitle,'No se pudieron cargar los productos');
});
