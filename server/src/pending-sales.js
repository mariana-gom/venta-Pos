import {catalogPrice} from './customer-pricing.js';
import {routeFor} from './commerce.js';
import {z} from 'zod';
import {id,now,audit,transaction} from './db.js';
import {digest,admin} from './auth.js';
import {recordSale,saleDetail,fail} from './service.js';
import {currentOpening} from './route-cycles.js';
import {quantity,subtotal} from './money.js';
import {workspaceCommitments} from './sale-workspaces.js';
import {validate} from './validation.js';
function catalog(db,row){return JSON.parse(db.prepare('SELECT payload FROM catalog_versions WHERE id=?').get(row.catalog_version).payload);}
function ensureDraft(db,user,input,c,at){
 const customer=c.customers.find(x=>x.id===input.customer_id&&x.active),agent=c.agents.find(x=>x.id===input.agent_id);if(!customer||!agent)fail(403,'Cliente o vendedor no autorizado en el catálogo guardado.');
 const prices={};for(const p of c.products.filter(p=>p.active))prices[p.id]={price_cents:catalogPrice(p,customer.customer_type),unit:p.unit};
 const old=db.prepare('SELECT * FROM sale_drafts WHERE id=?').get(input.draft_id);
 if(old&&(old.user_id!==user.id||old.customer_id!==customer.id||old.agent_id!==agent.id||old.route_id!==c.route.id))fail(409,'El borrador tiene otro cliente, vendedor o ruta.');
 if(!old)db.prepare('INSERT INTO sale_drafts VALUES(?,?,?,?,?,?,?,?,?)').run(input.draft_id,user.id,agent.id,customer.id,c.route.id,customer.customer_type||'normal',JSON.stringify(prices),digest(JSON.stringify({customer_id:customer.id,agent_id:agent.id})),at);
 return {customer,agent,prices:old?JSON.parse(old.prices):prices};
}
export function confirmPending(db,pendingId){return transaction(db,()=>{
 const row=db.prepare('SELECT * FROM pending_route_sales WHERE id=?').get(pendingId);if(!row||['confirmed','rejected'].includes(row.state))return row;
 try{
  if(currentOpening(db,row.route_id)?.id!==row.opening_id)fail(409,'La apertura original ya está cerrada; requiere conciliación administrativa.');
  const user=db.prepare('SELECT id,name,role,active FROM users WHERE id=?').get(row.actor_id);if(!user?.active)fail(403,'El usuario de origen está inactivo.');
  if(routeFor(db,user)?.id!==row.route_id)fail(409,'El usuario cambió de ruta; requiere conciliación administrativa.');
  const input=JSON.parse(row.input),c=catalog(db,row),{customer,agent}=ensureDraft(db,user,input,c,row.created_at);
  recordSale(db,user,input,{localFirst:true,id:row.id,createdAt:row.created_at,frozen:{catalog:c,customer,agent}});
  db.prepare("UPDATE pending_route_sales SET state='confirmed',reason=NULL,updated_at=? WHERE id=?").run(now(),row.id);audit(db,user.id,'sale.pending.confirm',row.id,{device_id:row.device_id});
 }catch(e){if(![400,403,409].includes(e.status))throw e;const state=/insuficiente|suficiente inventario|cantidades comprometidas/i.test(e.message)?'awaiting_stock':'review';db.prepare('UPDATE pending_route_sales SET state=?,reason=?,updated_at=? WHERE id=?').run(state,e.message,now(),row.id);}
 return db.prepare('SELECT * FROM pending_route_sales WHERE id=?').get(row.id);
});}
export function receiveProvisional(db,user,deviceId,event){return transaction(db,()=>{
 const {input,catalog_version}=event.data;if(input.request_key!==event.id||input.draft_id!==event.id)fail(409,'Identificador de venta provisional inválido.');
 const cached=db.prepare('SELECT payload FROM catalog_versions c JOIN device_catalogs d ON d.version=c.id WHERE c.id=? AND d.device_id=?').get(catalog_version,deviceId);if(!cached)fail(403,'Catálogo no autorizado para esta terminal.');const c=JSON.parse(cached.payload);
 if(c.sales_policy!=='route-local-first-v3'||c.user_id!==user.id||!c.opening_id||input.session_id!==c.session?.id)fail(403,'La venta no corresponde al catálogo, usuario o caja guardados.');
 if(Date.parse(event.created_at)>Date.now()+300000||Date.parse(event.created_at)<Date.parse(c.opened_at)-300000)fail(400,'Revisa la fecha y hora de la terminal.');
 const hash=digest(JSON.stringify(input)),old=db.prepare('SELECT * FROM pending_route_sales WHERE id=?').get(event.id);if(old){if(old.actor_id!==user.id||old.input_hash!==hash)fail(409,'Referencia usada por otra venta.');return confirmation(db,old);}
 const {prices}=ensureDraft(db,user,input,c,event.created_at);const seen=new Set();let total=0;for(const line of input.items){if(seen.has(line.product_id))fail(400,'Producto repetido.');seen.add(line.product_id);const p=prices[line.product_id];if(!p?.price_cents)fail(409,'El producto no tiene precio en el catálogo guardado.');if(line.expected_price_cents!==p.price_cents)fail(409,'El precio enviado no coincide con el precio guardado.');total+=subtotal(p.price_cents,quantity(line.quantity,p.unit));}
 if(!Number.isSafeInteger(total)||total<=0||total>100_000_000_000)fail(400,'Total fuera de rango.');
 db.prepare("INSERT INTO pending_route_sales VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'awaiting_stock',NULL,NULL,?)").run(event.id,user.id,deviceId,c.route.id,c.opening_id,input.session_id,event.created_at,now(),catalog_version,JSON.stringify(input),hash,total,now());
 audit(db,user.id,'sale.pending.receive',event.id,{device_id:deviceId,total_cents:total});return confirmation(db,confirmPending(db,event.id));
});}
export function confirmation(db,row){return {id:row.id,total_cents:row.total_cents,pending_state:row.state,pending_reason:row.reason,...(row.state==='confirmed'?{sale_id:row.id,sale:saleDetail(db,{id:row.actor_id,role:'admin'},row.id)}:{} )};}
export function retryPending(db,routeId,actorId=null){const rows=db.prepare("SELECT id FROM pending_route_sales WHERE route_id=? AND state='awaiting_stock' AND (? IS NULL OR actor_id=?) ORDER BY created_at,id LIMIT 100").all(routeId,actorId,actorId);for(const r of rows)confirmPending(db,r.id);}
export function assertNoPending(db,routeId){const rows=db.prepare("SELECT id,total_cents FROM pending_route_sales WHERE route_id=? AND state IN ('awaiting_stock','review')").all(routeId);if(rows.length)fail(409,`Hay ${rows.length} ventas provisionales pendientes de validar. Confírmalas o recházalas antes de cerrar.`);}
export function mountPendingSales(app,db){
 app.get('/api/pending-sales',(req,res)=>{const where=req.user.role==='admin'?'1=1':'actor_id=?',args=req.user.role==='admin'?[]:[req.user.id];const rows=db.prepare(`SELECT p.*,u.name actor_name,r.name route_name,json_extract(c.payload,'$.customers') cached_customers FROM pending_route_sales p JOIN users u ON u.id=p.actor_id JOIN routes r ON r.id=p.route_id JOIN catalog_versions c ON c.id=p.catalog_version WHERE ${where} AND p.state IN ('awaiting_stock','review','rejected') ORDER BY CASE WHEN p.state='rejected' THEN 1 ELSE 0 END,p.created_at LIMIT 100`).all(...args);res.json(rows.map(r=>{const c=catalog(db,r),input=JSON.parse(r.input);if(input.payments)input.payments=input.payments.map(p=>({...p,platform_name:c.platforms.find(x=>x.id===p.platform_id)?.name||'Electrónico'}));return {...r,input,customer_name:c.customers.find(x=>x.id===input.customer_id)?.name||'Cliente',cached_customers:undefined,items:input.items.map(i=>({...i,name:c.products.find(p=>p.id===i.product_id)?.name||'Producto'}))};}));});
 app.post('/api/pending-sales/:id/review',admin,validate(z.object({action:z.enum(['retry','reject','confirm_adjust']),reason:z.string().trim().min(3).max(1000)}).strict()),(req,res)=>res.json(transaction(db,()=>{
 const row=db.prepare('SELECT * FROM pending_route_sales WHERE id=?').get(req.params.id);if(!row)fail(404,'Venta provisional no encontrada.');if(['confirmed','rejected'].includes(row.state))return confirmation(db,row);
 if(req.input.action==='reject'){db.prepare("UPDATE pending_route_sales SET state='rejected',reason=?,decision_by=?,updated_at=? WHERE id=?").run(req.input.reason,req.user.id,now(),row.id);const input=JSON.parse(row.input);if(input.workspace_id)db.prepare("UPDATE sale_workspaces SET state='cancelled',updated_at=? WHERE id=?").run(now(),input.workspace_id);}
 else{
  if(req.input.action==='confirm_adjust'){
   if(currentOpening(db,row.route_id)?.id!==row.opening_id)fail(409,'La apertura original ya está cerrada.');const input=JSON.parse(row.input),grouped=new Map();for(const line of input.items){const p=db.prepare('SELECT p.unit,g.group_id FROM products p JOIN product_groups g ON g.product_id=p.id WHERE p.id=?').get(line.product_id);if(!p)fail(409,'Producto sin inventario.');grouped.set(p.group_id,(grouped.get(p.group_id)||0)+quantity(line.quantity,p.unit));}
   for(const [g,qty] of grouped){const current=db.prepare('SELECT available_milli FROM route_stock WHERE route_id=? AND group_id=?').get(row.route_id,g)?.available_milli||0,delta=Math.max(0,qty+(workspaceCommitments(db,row.opening_id, input.draft_id).get(g)||0)-current);if(delta){db.prepare('INSERT INTO route_stock VALUES(?,?,?,?) ON CONFLICT(route_id,group_id) DO UPDATE SET initial_milli=initial_milli+excluded.initial_milli,available_milli=available_milli+excluded.available_milli').run(row.route_id,g,delta,delta);db.prepare('INSERT INTO stock_movements VALUES(?,?,?,?,?,?,?,?,?,?)').run(id(),row.route_id,g,null,null,delta,'adjust',req.user.id,'Faltante confirmado por administrador: '+req.input.reason,now());}}
  }
  const result=confirmPending(db,row.id);if(result.state!=='confirmed')fail(409,result.reason||'La venta sigue pendiente.');db.prepare('UPDATE pending_route_sales SET decision_by=? WHERE id=?').run(req.user.id,row.id);
 }
 audit(db,req.user.id,'sale.pending.review',row.id,req.input);return confirmation(db,db.prepare('SELECT * FROM pending_route_sales WHERE id=?').get(row.id));
 })));
}
export {ensureDraft as ensureProvisionalDraft};
