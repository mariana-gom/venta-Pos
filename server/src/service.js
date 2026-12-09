import {assertNoPending} from './pending-sales.js';
import {validateWorkspaceStock,completeWorkspace} from './sale-workspaces.js';
import {currentOpening} from './route-cycles.js';
import {expenseDetails,collectionDetails} from './cash-expenses.js';
import {WHATSAPP_NUMBER} from './receipt-contact.js';
import {lockedSale} from './sale-drafts.js';
import {salePayments,saveReference,paymentsFor} from './payments.js';
import {detailsFor,typeFor,priced,agentsFor,requireOpenRoute,results,inventoryReport,dayOf} from './business.js';
import {claimReceipt} from './receipt-numbers.js';
import {routeFor,consumeRoute,balance,customerBalance,createCollection} from './commerce.js';
import { id, now, audit, transaction } from './db.js';
import { money, quantity, subtotal } from './money.js';
import { digest } from './auth.js';
export const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
// Número corto y legible de caja (#1, #2…). Las cajas nunca se borran, así que el orden de inserción es estable.
export const SESSION_NUMBER='(SELECT COUNT(*) FROM cash_sessions x WHERE x.rowid<=c.rowid)';
const sessionNumber=(db,sessionId)=>db.prepare(`SELECT ${SESSION_NUMBER} AS n FROM cash_sessions c WHERE c.id=?`).get(sessionId)?.n??null;
export function sessionFor(db,user,sessionId) {
 const session=db.prepare(`SELECT c.*,u.name AS opener_name,${SESSION_NUMBER} AS number FROM cash_sessions c JOIN users u ON u.id=c.opened_by WHERE c.id=?`).get(sessionId);
 if(!session) fail(404,'Caja no encontrada.');
 if(user.role!=='admin' && session.opened_by!==user.id) fail(403,'No puedes acceder a una caja ajena.');
 return session;
}
export function totals(db,sessionId) {
 const rows=db.prepare('SELECT p.method,p.platform_id,p.platform_name,SUM(p.amount_cents) AS amount FROM payments p JOIN sales s ON s.id=p.sale_id WHERE s.session_id=? AND NOT EXISTS(SELECT 1 FROM sale_voids v WHERE v.sale_id=s.id) GROUP BY p.method,p.platform_id,p.platform_name').all(sessionId);
 const collected=db.prepare('SELECT c.method,SUM(c.amount_cents) amount FROM collections c LEFT JOIN collection_reversals r ON r.collection_id=c.id WHERE c.session_id=? AND r.collection_id IS NULL GROUP BY c.method').all(sessionId);
 const cash=collected.filter(r=>r.method==='cash').reduce((a,r)=>a+r.amount,0)+rows.filter(r=>r.method==='cash').reduce((a,r)=>a+r.amount,0);
 const electronic=collected.filter(r=>r.method==='electronic').reduce((a,r)=>a+r.amount,0)+rows.filter(r=>r.method==='electronic').reduce((a,r)=>a+r.amount,0);
 const count=db.prepare('SELECT COUNT(*) AS n FROM sales WHERE session_id=? AND NOT EXISTS(SELECT 1 FROM sale_voids v WHERE v.sale_id=sales.id)').get(sessionId).n;
 const expense_details=expenseDetails(db,sessionId),collection_details=collectionDetails(db,sessionId),expense_cents=expense_details.reduce((n,e)=>n+e.amount_cents,0);
 const movement_key=digest(JSON.stringify({rows,collected,count,expenses:expense_details,collections:collection_details}));
 return {expense_cents,expense_details,collection_details,movement_key,cash_cents:cash,electronic_cents:electronic,total_cents:db.prepare('SELECT COALESCE(SUM(total_cents),0) n FROM sales WHERE session_id=? AND NOT EXISTS(SELECT 1 FROM sale_voids v WHERE v.sale_id=sales.id)').get(sessionId).n,collection_cents:collected.reduce((a,r)=>a+r.amount,0),sale_count:count,platforms:[...rows.filter(r=>r.method==='electronic'),...collected.filter(r=>r.method==='electronic').map(r=>({platform_name:'Abonos electrónicos',platform_id:null,amount:r.amount}))]};
}
export function saleDetail(db,user,saleId) {
 const sale=db.prepare('SELECT * FROM sales WHERE id=?').get(saleId);
 if(!sale) fail(404,'Venta no encontrada.');
 if(user.role!=='admin' && sale.seller_id!==user.id) fail(403,'No puedes consultar una venta ajena.');
 if(user.role!=='admin' && dayOf(sale.created_at)!==dayOf(now()))fail(403,'Los vendedores solo pueden consultar ventas de hoy.');
 return {...sale,...balance(db,sale.id),terms:db.prepare('SELECT * FROM sale_terms WHERE sale_id=?').get(sale.id),session_number:sessionNumber(db,sale.session_id),snapshot:JSON.parse(sale.snapshot),items:db.prepare('SELECT * FROM sale_items WHERE sale_id=? ORDER BY rowid').all(saleId),payments:paymentsFor(db,saleId)};
}
export function recordSale(db,user,input,context=null) {
 const offline=context?.localFirst?null:context;
 const frozen=context?.frozen||offline;
 return transaction(db,()=>{
  const requestHash=digest(JSON.stringify(input));
  const existing=db.prepare('SELECT id,request_hash FROM sales WHERE seller_id=? AND request_key=?').get(user.id,input.request_key);
  if(existing) {if(existing.request_hash!==requestHash) fail(409,'Esta referencia ya fue usada para otra venta.');return saleDetail(db,{...user,role:'admin'},existing.id);}
  const session=sessionFor(db,user,input.session_id);
  const route=routeFor(db,user);
  requireOpenRoute(db,route,offline?.createdAt||now());
  if(!offline&&db.prepare("SELECT 1 FROM offline_route_reservations WHERE route_id=? AND state<>'released'").get(route?.id||''))fail(409,'La ruta conserva una reserva del modo anterior. Sincroniza y finaliza ese modo antes de continuar.');
  const agent=agentsFor(db,user).find(a=>a.id===input.agent_id);if(!agent)fail(400,'Selecciona un vendedor activo asociado a tu usuario.');
  if(input.credit&&!route)fail(400,'Asigna una ruta antes de facturar a crédito.');
  if(session.device_id&&!route) fail(409,'Registra las ventas de esta caja desde su dispositivo de origen.');
  if(session.opened_by!==user.id) fail(403,'Solo el propietario puede vender en esta caja.');
  if(session.state!=='open') fail(409,'La caja está cerrada. Abre una nueva.');
  const customer=db.prepare('SELECT * FROM customers WHERE id=? AND active=1').get(input.customer_id);
  if(!customer) fail(400,'Selecciona un cliente activo.');
  if(route&&!db.prepare('SELECT 1 FROM customer_routes WHERE customer_id=? AND route_id=?').get(customer.id,route.id))fail(403,'El cliente no pertenece a tu ruta.');
  const draft=lockedSale(db,user,input,route);const customerType=draft.customer_type;
  const seen=new Set();
  const items=input.items.map(item=>{
   if(seen.has(item.product_id)) fail(400,'Agrupa la cantidad del producto repetido en una sola línea.');seen.add(item.product_id);
   const p=db.prepare('SELECT * FROM products WHERE id=? AND active=1').get(item.product_id);
   if(!p) fail(400,'Uno de los productos no está disponible.');
   const locked=draft.prices[p.id];if(!locked||!locked.price_cents||locked.unit!==p.unit)fail(409,`El producto ${p.name} no tiene un precio válido en esta venta. Inicia una venta nueva.`);
   if(item.expected_price_cents!==undefined && item.expected_price_cents!==locked.price_cents) fail(409,`El precio de ${p.name} cambió. Actualiza los productos antes de confirmar.`);
   const qty=quantity(item.quantity,p.unit);
   if(!route && p.stock_milli!==null && p.stock_milli<qty) fail(409,`Existencias insuficientes: ${p.name}.`);
   return {id:id(),product_id:p.id,name:frozen?.catalog.products.find(x=>x.id===p.id)?.name||p.name,unit:p.unit,quantity_milli:qty,price_cents:locked.price_cents,subtotal_cents:subtotal(locked.price_cents,qty),tracks_stock:!route&&p.stock_milli!==null};
  });
  validateWorkspaceStock(db,route.id,currentOpening(db,route.id).id,items,input.draft_id);
  const total=items.reduce((sum,i)=>sum+i.subtotal_cents,0);
  if(!Number.isSafeInteger(total)||total>100_000_000_000) fail(400,'El total supera el límite permitido.');
  const {credit,paid,lines:paymentLines}=salePayments(db,input,total);
  const received=input.cash_received===undefined?null:money(input.cash_received),priorCash=input.prior_debt_payment?.method==='cash'?money(input.prior_debt_payment.amount):0;
  if(received!==null&&(credit||input.method!=='cash'||received<total+priorCash))fail(400,'El efectivo recibido debe cubrir la venta de contado.');
  const saleId=context?.id||id(); const created=context?.createdAt||now();
  const number=db.prepare('SELECT COALESCE(MAX(number),0)+1 AS n FROM sales').get().n;
  const settings=frozen?.catalog.settings||db.prepare('SELECT * FROM settings WHERE id=1').get();
  // Los datos del negocio quedan congelados en la venta: el comprobante histórico no cambia si se editan después.
  const priorDebt=customerBalance(db,customer.id);let priorPayment=0;
  if(input.prior_debt_payment){if(offline)fail(409,'Los abonos a deuda anterior requieren conexión.');priorPayment=money(input.prior_debt_payment.amount);if(priorPayment<=0||priorPayment>priorDebt)fail(400,'El abono supera el crédito anterior o no es válido.');createCollection(db,user,{...input.prior_debt_payment,customer_id:customer.id,session_id:session.id,note:'Abono a crédito anterior en venta '+input.request_key,request_key:input.request_key});}
  const customerDebt=customerBalance(db,customer.id)+total-paid;
  const snapshot={credit_breakdown_version:1,prior_credit_cents:priorDebt,prior_credit_payment_cents:priorPayment,current_purchase_cents:total,current_paid_cents:paid,new_credit_cents:total-paid,business_whatsapp:WHATSAPP_NUMBER,customer_balance_cents:customerDebt,receipt_number:claimReceipt(db,saleId,offline?.deviceId||null,offline?.receiptSequence??null),business_name:settings.business_name,business_nit:settings.business_nit,business_address:settings.business_address,business_phone:settings.business_phone,business_city:settings.business_city,customer_name:frozen?.customer.name||customer.name,customer_city:frozen?.customer.city||customer.city,customer_nit:frozen?.customer.nit||detailsFor(db,customer).nit,customer_address:frozen?.customer.address||detailsFor(db,customer).address,seller_name:frozen?.agent.name||agent.name,user_name:user.name,agent_id:agent.id,customer_type:customerType,price_type:customerType,route_name:route?.name||null,route_id:route?.id||null,credit:!!credit,initial_paid_cents:paid,initial_balance_cents:total-paid,cash_received_cents:received,cash_change_cents:received===null?null:received-total-priorCash};
  db.prepare('INSERT INTO sales VALUES (?,?,?,?,?,?,?,?,?,?)').run(saleId,number,session.id,user.id,customer.id,created,total,JSON.stringify(snapshot),input.request_key,requestHash);
  db.prepare('INSERT INTO sale_terms VALUES (?,?,?,?)').run(saleId,route?.id||null,Number(!!credit),paid);
  db.prepare('INSERT INTO sale_agents VALUES (?,?)').run(saleId,agent.id);
  if(route)consumeRoute(db,user,route,items,saleId);
  for(const item of items) {
   db.prepare('INSERT INTO sale_items VALUES (?,?,?,?,?,?,?,?)').run(item.id,saleId,item.product_id,item.name,item.unit,item.quantity_milli,item.price_cents,item.subtotal_cents);
   if(item.tracks_stock){db.prepare('UPDATE products SET stock_milli=stock_milli-?,updated_at=? WHERE id=?').run(item.quantity_milli,created,item.product_id);db.prepare('INSERT INTO sale_stock_effects VALUES (?,?,?)').run(saleId,item.product_id,item.quantity_milli);}
  }
  for(const p of paymentLines){const pid=id();db.prepare('INSERT INTO payments VALUES (?,?,?,?,?,?)').run(pid,saleId,p.method,p.platform_id,p.platform_name,p.amount_cents);if(p.method==='electronic')saveReference(db,{platform_id:p.platform_id,reference:p.reference,payment_id:pid});}
  completeWorkspace(db,user,input);
  audit(db,user.id,'sale.create',saleId,{session_id:session.id,total_cents:total});
  return saleDetail(db,context?{...user,role:'admin'}:user,saleId);
 });
}
export function closureDetail(db,closureId) {
 const closure=db.prepare('SELECT * FROM closures WHERE id=?').get(closureId);
 if(!closure) fail(404,'Cierre no encontrado.');
 return {...closure,session_number:sessionNumber(db,closure.session_id),snapshot:JSON.parse(closure.snapshot),annotations:db.prepare('SELECT n.*,u.name AS author_name FROM closure_notes n JOIN users u ON u.id=n.author_id WHERE closure_id=? ORDER BY n.created_at').all(closureId)};
}
export function closeSession(db,user,sessionId,input,offline=null,administrative=null) {
 if(user.role!=='admin') fail(403,'Solo el administrador puede cerrar la caja.');
 return transaction(db,()=>{
  const session=sessionFor(db,user,sessionId);
  if(db.prepare("SELECT 1 FROM pending_route_sales WHERE session_id=? AND state IN ('awaiting_stock','review')").get(sessionId))fail(409,'Hay ventas provisionales pendientes de validar en esta caja. Resuélvelas antes de cerrar.');
  if(administrative&&(!administrative.devices_synced||administrative.amounts!=='recorded'||offline))fail(400,'El cierre administrativo exige confirmar la sincronización y usar los saldos revisados.');
  if(session.device_id && offline?.deviceId!==session.device_id&&!administrative) fail(409,'Cierra esta caja desde su dispositivo de origen para incluir todas las ventas sin conexión.');
  if(session.state!=='open') fail(409,'La caja ya está cerrada. Consulta su cierre en el historial.');
  if(db.prepare("SELECT 1 FROM offline_route_reservations WHERE session_id=? AND state<>'released'").get(session.id))fail(409,'Sincroniza y finaliza el modo sin internet antes de cerrar la caja.');
  const computed=totals(db,session.id);
  if(input.reviewed_sale_count!==undefined && input.reviewed_sale_count!==computed.sale_count) fail(409,'Se registraron ventas después de revisar la caja. Cancela y vuelve a abrir la conciliación con los totales actualizados.');
  const declaredCash=money(input.declared_cash),declaredElectronic=money(input.declared_electronic);
  if(input.reviewed_movement_key&&input.reviewed_movement_key!==computed.movement_key)fail(409,'Los movimientos de caja cambiaron. Revisa los abonos y gastos antes de cerrar.');
  const expectedCash=session.opening_cents+computed.cash_cents-computed.expense_cents;
  const created=offline?.createdAt||now(); const closureId=offline?.id||id();
  const number=db.prepare('SELECT COALESCE(MAX(number),0)+1 AS n FROM closures').get().n;
  const route=routeFor(db,{id:session.opened_by});
  const snapshot={financial_details:results(db,{session_id:session.id}),route_id:route?.id||null,route_name:route?.name||null,business_name:db.prepare('SELECT business_name FROM settings WHERE id=1').get().business_name,session_id:session.id,
   opened_at:session.opened_at,closed_at:created,opened_by:session.opened_by,opener_name:session.opener_name,admin_name:user.name,
   opening_cents:session.opening_cents,...computed,expected_cash_cents:expectedCash,declared_cash_cents:declaredCash,declared_electronic_cents:declaredElectronic,
   cash_difference_cents:declaredCash-expectedCash,electronic_difference_cents:declaredElectronic-computed.electronic_cents,
   ...(offline?{ticket_number:offline.ticketNumber,device_id:offline.deviceId}:{}),
   ...(administrative?{close_mode:'administrative_recorded_totals',origin_device_id:session.device_id,physical_count_reported:false,devices_synced_confirmed_by:user.id,administrative_request_key:administrative.request_key,administrative_reason:administrative.reason}:{}),
   total_difference_cents:declaredCash-expectedCash+declaredElectronic-computed.electronic_cents,notes:input.notes};
  db.prepare('INSERT INTO closures VALUES (?,?,?,?,?,?)').run(closureId,number,session.id,user.id,created,JSON.stringify(snapshot));
  db.prepare("UPDATE cash_sessions SET state='closed',closed_at=? WHERE id=? AND state='open'").run(created,session.id);
  audit(db,user.id,'cash.close',closureId,snapshot);
  return closureDetail(db,closureId);
 });
}
