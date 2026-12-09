import {z} from 'zod';
import {transaction,now,audit} from './db.js';
import {fail} from './service.js';
import {currentOpening} from './route-cycles.js';
import {routeFor} from './commerce.js';
import {quantity} from './money.js';
import {validate} from './validation.js';
export const workspaceRows=(db,opening)=>db.prepare("SELECT * FROM sale_workspaces WHERE opening_id=? AND state='active'").all(opening);
export function workspaceCommitments(db,opening,exceptDraft){
 const groups=new Map();for(const row of workspaceRows(db,opening)){if(row.draft_id===exceptDraft||db.prepare("SELECT 1 FROM pending_route_sales WHERE id=?").get(row.draft_id))continue;const p=JSON.parse(row.payload);for(const line of p.items||[]){const product=db.prepare('SELECT p.unit,g.group_id FROM products p JOIN product_groups g ON g.product_id=p.id WHERE p.id=?').get(line.product_id);if(product){const q=quantity(line.quantity,product.unit);groups.set(product.group_id,(groups.get(product.group_id)||0)+q);}}}return groups;
}
export function validateWorkspaceStock(db,route,opening,items,exceptDraft){
 const committed=workspaceCommitments(db,opening,exceptDraft),used=new Map();
 for(const line of items){const p=db.prepare('SELECT p.name,p.unit,g.group_id FROM products p LEFT JOIN product_groups g ON g.product_id=p.id WHERE p.id=? AND p.active=1').get(line.product_id);if(!p)fail(409,'Producto no disponible en esta apertura.');if(!p.group_id)fail(409,`Stock insuficiente de ${p.name}. Registra una entrega de inventario.`);const q=line.quantity_milli??quantity(line.quantity,p.unit);used.set(p.group_id,(used.get(p.group_id)||0)+q);const stock=db.prepare('SELECT available_milli FROM route_stock WHERE route_id=? AND group_id=?').get(route,p.group_id)?.available_milli||0;if(used.get(p.group_id)+(committed.get(p.group_id)||0)>stock)fail(409,`Stock insuficiente de ${p.name}. Hay cantidades comprometidas en otras ventas pendientes.`);}
}
export function saveWorkspace(db,user,id,input,unverified=false){return transaction(db,()=>{
 const previous=db.prepare('SELECT * FROM sale_workspaces WHERE id=?').get(id);
 if(previous?.state==='completed'&&previous.user_id===user.id&&previous.device_id===input.device_id)return previous;
 const route=routeFor(db,user),opening=route&&currentOpening(db,route.id);if(!opening||opening.id!==input.opening_id)fail(409,'La apertura del borrador ya no está activa.');
 if(previous&&(previous.user_id!==user.id||previous.device_id!==input.device_id||previous.opening_id!==opening.id))fail(403,'Este borrador pertenece a otro usuario, equipo o apertura.');
 if(previous?.state==='completed')return previous;
 if(previous?.state==='cancelled')fail(409,'El borrador fue cancelado.');
 if(previous&&input.revision<=previous.revision){if(input.revision===previous.revision&&JSON.stringify(input.payload)===previous.payload)return previous;fail(409,'Hay una versión más reciente de esta venta pendiente.');}
 const d=input.draft_id?db.prepare('SELECT * FROM sale_drafts WHERE id=? AND user_id=? AND route_id=?').get(input.draft_id,user.id,route.id):null;
 if(input.draft_id&&!d)fail(403,'Borrador de facturación no autorizado.');
 // Solo se acepta otro borrador si es la actualización de precios del mismo cliente y vendedor.
 if(previous?.draft_id&&previous.draft_id!==input.draft_id){const old=db.prepare('SELECT customer_id,agent_id,user_id FROM sale_drafts WHERE id=?').get(previous.draft_id);if(!d||!old||old.user_id!==d.user_id||old.customer_id!==d.customer_id||old.agent_id!==d.agent_id)fail(409,'No puedes cambiar el cliente de la venta pendiente.');}
 if(input.payload.items.length&&!d)fail(400,'Selecciona vendedor y cliente antes de agregar productos.');
 if(!unverified)validateWorkspaceStock(db,route.id,opening.id,input.payload.items,input.draft_id);
 const at=now();db.prepare(`INSERT INTO sale_workspaces VALUES(?,?,?,?,?,?,?,'active',?,?,?) ON CONFLICT(id) DO UPDATE SET draft_id=excluded.draft_id,revision=excluded.revision,payload=excluded.payload,updated_at=excluded.updated_at`).run(id,user.id,route.id,opening.id,input.device_id,input.draft_id||null,input.revision,JSON.stringify(input.payload),at,at);
 return db.prepare('SELECT * FROM sale_workspaces WHERE id=?').get(id);
});}
export function completeWorkspace(db,user,input){if(!input.workspace_id)return;const row=db.prepare('SELECT * FROM sale_workspaces WHERE id=?').get(input.workspace_id);if(!row||row.user_id!==user.id||row.draft_id!==input.draft_id||row.state!=='active')fail(409,'Conserva y sincroniza el borrador antes de confirmar.');db.prepare("UPDATE sale_workspaces SET state='completed',updated_at=? WHERE id=?").run(now(),row.id);}
// Party selection and default payment selectors are not a sale or money received.
// Preserve those drafts, but only actual work/payment input should block a route closure.
export function workspaceBlocksClosure(payload){
 const ui=payload.ui||{};
 if(payload.items?.length||ui.cart?.length||payload.total_cents>0)return true;
 const entered=value=>value!==undefined&&value!==null&&String(value).trim()!=='';
 if(['received','initialAmount','priorAmount','reference','priorReference','note','notes','observations'].some(key=>entered(ui[key])))return true;
 return (ui.mixed||[]).some(line=>entered(line.amount)||entered(line.reference));
}
export function assertNoWorkspaces(db,opening){const pending=workspaceRows(db,opening).filter(r=>workspaceBlocksClosure(JSON.parse(r.payload))).map(r=>{const p=JSON.parse(r.payload);return {name:p.customer_name||'Cliente por seleccionar',total:p.total_cents||0};});if(pending.length)fail(409,`Hay ${pending.length} ventas pendientes: ${pending.map(p=>p.name+' ($'+p.total/100+')').join(', ')}. Finalízalas o cancélalas antes de cerrar la ruta.`);}
export const workspaceSchema=z.object({device_id:z.string().uuid(),opening_id:z.string().uuid(),draft_id:z.string().uuid().nullable(),revision:z.number().int().positive(),payload:z.object({customer_name:z.string().max(120).optional(),total_cents:z.number().int().nonnegative(),items:z.array(z.object({product_id:z.string().uuid(),quantity:z.string()})).max(100),ui:z.record(z.string(),z.unknown())}).strict()}).strict();
export function mountWorkspaces(app,db){
 app.get('/api/sale-workspaces',(req,res)=>{const route=routeFor(db,req.user),opening=route&&currentOpening(db,route.id);res.json({opening_id:opening?.id||null,completed_ids:opening?db.prepare("SELECT id FROM sale_workspaces WHERE opening_id=? AND user_id=? AND state='completed'").all(opening.id,req.user.id).map(r=>r.id):[],workspaces:opening?workspaceRows(db,opening.id).filter(r=>r.user_id===req.user.id).map(r=>({...r,payload:JSON.parse(r.payload)})):[]});});

 app.put('/api/sale-workspaces/:id',validate(workspaceSchema),(req,res)=>{z.string().uuid().parse(req.params.id);res.json(saveWorkspace(db,req.user,req.params.id,req.input));});
 app.delete('/api/sale-workspaces/:id',(req,res)=>res.json(transaction(db,()=>{const row=db.prepare('SELECT * FROM sale_workspaces WHERE id=?').get(req.params.id);if(!row)return {ok:true};if(row.user_id!==req.user.id)fail(403,'No puedes cancelar una venta ajena.');if(row.state==='active'){db.prepare("UPDATE sale_workspaces SET state='cancelled',updated_at=? WHERE id=?").run(now(),row.id);audit(db,req.user.id,'sale.workspace.cancel',row.id,{});}return {ok:true};})));
}
