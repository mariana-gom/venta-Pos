// New operations require an actual server response. Local storage is retained only
// for drafts, receipts already confirmed, and recovery of older queued operations.
const fail=(message,status=409)=>{throw Object.assign(new Error(message),{status});};
export function pendingSalesView(store,user,serverRows,error){
 const rows=new Map(serverRows.map(r=>[r.id,r]));
 for(const sale of store.all('sale')){
  if(!sale.provisional||sale.seller_id!==user.id||rows.has(sale.id)||sale.sync_status==='synced')continue;
  const queued=store.pending().find(q=>q.id===sale.id),input=JSON.parse(sale.local_request||'{}');
  rows.set(sale.id,{...sale,state:sale.sync_status==='rejected'?'rejected':'local_pending',local_only:true,customer_name:sale.snapshot.customer_name,route_name:sale.snapshot.route_name,actor_name:sale.snapshot.user_name,reason:queued?.error||sale.pending_reason||error||'Guardada en este equipo. Pendiente de recuperar en el servidor.',input,items:(sale.items||[]).map(i=>({...i,quantity:String(i.quantity_milli/1000)}))});
 }
 return [...rows.values()];
}
export async function connectedRequest({user,path,method,body,request,store,synchronize,lastError}){
 if(path==='/offline-route/prepare'&&method==='POST')fail('Esta versión requiere internet. No se habilitan nuevas ventas sin conexión.');
 const closing=method==='POST'&&(path==='/route/close'||/^\/cash-sessions\/[^/]+\/close$/.test(path));
 if(closing){await synchronize();if(store.pending().length||store.all('sale').some(s=>s.provisional&&s.sync_status!=='rejected'))fail('Hay ventas anteriores pendientes de recuperar. Resuélvelas antes de cerrar la caja o la ruta.');}
 const value=await request(path,method,body);
 if(path==='/sales'&&method==='POST'){
  if(!value?.id||value.provisional||!/^P-\d+$/.test(value.snapshot?.receipt_number||''))fail('No se recibió una confirmación definitiva. Conserva esta operación y reintenta con la misma referencia.',502);
  store.put('sale',{...value,provisional:false,sync_status:'synced'});
 }
 if(path==='/pending-sales'&&method==='GET')return pendingSalesView(store,user,value,lastError);
 return value;
}
