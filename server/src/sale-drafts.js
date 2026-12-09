import {catalogPrice} from './customer-pricing.js';
import {currentOpening} from './route-cycles.js';
import {id,now,transaction,audit} from './db.js';
import {digest} from './auth.js';
import {fail} from './service.js';
import {routeFor,productsFor} from './commerce.js';
import {agentsFor,typeFor,requireOpenRoute} from './business.js';
export function startSale(db,user,input){return transaction(db,()=>{
 const key=input.request_key||id(),hash=digest(JSON.stringify({customer_id:input.customer_id,agent_id:input.agent_id}));
 const previous=db.prepare('SELECT * FROM sale_drafts WHERE id=?').get(key);
 if(previous){if(previous.user_id!==user.id||previous.request_hash!==hash)fail(409,'La venta iniciada ya tiene otro cliente o vendedor.');return {...previous,prices:JSON.parse(previous.prices)};}
 const route=routeFor(db,user);requireOpenRoute(db,route);
 if(!agentsFor(db,user).some(a=>a.id===input.agent_id))fail(400,'Selecciona un vendedor asociado a tu usuario.');
 const customer=db.prepare('SELECT * FROM customers WHERE id=? AND active=1').get(input.customer_id);
 if(!customer||!db.prepare('SELECT 1 FROM customer_routes WHERE customer_id=? AND route_id=?').get(customer?.id||'',route.id))fail(403,'El cliente no pertenece a tu ruta.');
 const type=typeFor(db,customer.id),prices={};for(const p of productsFor(db,user).filter(p=>p.active&&p.stock_milli>0))prices[p.id]={price_cents:catalogPrice(p,type),unit:p.unit};
 const at=now();db.prepare('INSERT INTO sale_drafts VALUES (?,?,?,?,?,?,?,?,?)').run(key,user.id,input.agent_id,customer.id,route.id,type,JSON.stringify(prices),hash,at);
 return {id:key,user_id:user.id,agent_id:input.agent_id,customer_id:customer.id,route_id:route.id,customer_type:type,prices,created_at:at};
 });}
export function lockedSale(db,user,input,route){
 const draft=db.prepare('SELECT * FROM sale_drafts WHERE id=? AND user_id=?').get(input.draft_id||'',user.id);
 if(!draft)fail(400,'Inicia la venta seleccionando primero vendedor y cliente.');
 if(input.request_key!==draft.id||draft.customer_id!==input.customer_id||draft.agent_id!==input.agent_id||draft.route_id!==route.id)fail(409,'No se puede cambiar el cliente, vendedor o ruta de una venta iniciada.');
 const link=db.prepare("SELECT opening_id FROM route_operation_links WHERE kind='draft' AND event_id=?").get(draft.id);if(link&&link.opening_id!==currentOpening(db,route.id)?.id)fail(409,'La apertura de esta venta ya está cerrada. Inicia otra venta.');
 return {...draft,prices:JSON.parse(draft.prices)};
}
/**
 * Actualiza los precios y productos disponibles de una venta ya iniciada (precio corregido o entrega nueva),
 * sin perder cliente, vendedor ni carrito. Solo su dueño, antes de registrarla y dentro de la misma apertura de ruta.
 * Devuelve un borrador nuevo (los borradores son inmutables); la venta se cobra con él.
 */
export function refreshSaleDraft(db,user,draftId){return transaction(db,()=>{
 const draft=db.prepare('SELECT * FROM sale_drafts WHERE id=? AND user_id=?').get(draftId,user.id);
 if(!draft)fail(404,'Venta en curso no encontrada. Inicia una venta nueva.');
 if(db.prepare('SELECT 1 FROM sales WHERE seller_id=? AND request_key=?').get(user.id,draft.id))fail(409,'Esta venta ya se registró; sus precios no cambian.');
 const route=routeFor(db,user);requireOpenRoute(db,route);
 if(draft.route_id!==route.id)fail(409,'Tu ruta cambió. Inicia una venta nueva.');
 const link=db.prepare("SELECT opening_id FROM route_operation_links WHERE kind='draft' AND event_id=?").get(draft.id);if(link&&link.opening_id!==currentOpening(db,route.id)?.id)fail(409,'La apertura de esta venta ya está cerrada. Inicia otra venta.');
 const type=typeFor(db,draft.customer_id),prices={};for(const p of productsFor(db,user).filter(p=>p.active&&p.stock_milli>0))prices[p.id]={price_cents:catalogPrice(p,type),unit:p.unit};
 // Los borradores son inmutables: se crea uno nuevo con los precios vigentes para el mismo cliente y vendedor.
 // El anterior queda como historial y deja de usarse (la app pasa a cobrar con el nuevo identificador).
 const before=JSON.parse(draft.prices),changed=Object.keys(prices).filter(k=>before[k]?.price_cents!==prices[k].price_cents).length;
 const key=id(),at=now();
 db.prepare('INSERT INTO sale_drafts VALUES (?,?,?,?,?,?,?,?,?)').run(key,user.id,draft.agent_id,draft.customer_id,route.id,type,JSON.stringify(prices),draft.request_hash,at);
 audit(db,user.id,'sale.draft_refresh',key,{replaces:draft.id,changed});
 return {id:key,user_id:user.id,agent_id:draft.agent_id,customer_id:draft.customer_id,route_id:route.id,customer_type:type,prices,created_at:at,replaces:draft.id};
});}
