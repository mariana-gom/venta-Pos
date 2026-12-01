import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {LocalStore} from '../../mobile/src/offline/store.js';
import {connectedRequest} from '../../mobile/src/offline/connected-requests.js';
function local(){const db=new DatabaseSync(':memory:');return {db,store:new LocalStore({exec:q=>db.exec(q),run:(q,...a)=>db.prepare(q).run(...a),get:(q,...a)=>db.prepare(q).get(...a),all:(q,...a)=>db.prepare(q).all(...a)},randomUUID)};}
const user={id:randomUUID(),name:'Vendedor',role:'seller'};
function provisional(store){const sale={id:randomUUID(),seller_id:user.id,provisional:true,sync_status:'pending',total_cents:200000,snapshot:{customer_name:'Cliente',route_name:'Ruta',user_name:user.name,receipt_number:'PROV-1'},local_request:JSON.stringify({method:'cash',items:[]}),items:[{name:'Producto',quantity_milli:2000}]};store.put('sale',sale);store.enqueue(user,'route.submit',{},sale.id);return sale;}
test('Conexión obligatoria: todas las operaciones consultan el servidor y no crean ventas/colas al fallar',async()=>{const {db,store}=local();try{const previous=provisional(store),before=db.prepare('SELECT * FROM local_records ORDER BY kind,id').all(),events=store.pending();let calls=0;
 const request=async()=>{calls++;throw Object.assign(new Error('Sin internet'),{status:0});};
 for(const [path,method] of [['/sales','POST'],['/sale-drafts','POST'],['/products','GET'],['/customers','GET'],['/cash-sessions','POST'],['/expenses','POST'],['/collections','POST'],['/sale-workspaces','GET']])await assert.rejects(connectedRequest({user,path,method,body:{},request,store,synchronize:async()=>{}}),{status:0});
 assert.equal(calls,8);assert.deepEqual(db.prepare('SELECT * FROM local_records ORDER BY kind,id').all(),before);assert.deepEqual(store.pending(),events);assert.equal(store.get('sale',previous.id).snapshot.receipt_number,'PROV-1');
 await assert.rejects(connectedRequest({user,path:'/offline-route/prepare',method:'POST',request,store}),/requiere internet/);assert.equal(calls,8);
 }finally{db.close();}});
test('Respuesta definitiva P se conserva; una respuesta provisional no se trata como confirmación',async()=>{const {db,store}=local();try{const sale={id:randomUUID(),snapshot:{receipt_number:'P-99'},total_cents:300000};let calls=0;
 const result=await connectedRequest({user,path:'/sales',method:'POST',body:{request_key:sale.id},request:async()=>{calls++;return sale;},store});assert.equal(result.snapshot.receipt_number,'P-99');assert.equal(store.get('sale',sale.id).provisional,false);assert.equal(store.pending().length,0);assert.equal(calls,1);
 const invalid={...sale,id:randomUUID(),provisional:true,snapshot:{receipt_number:'PROV-2'}};await assert.rejects(connectedRequest({user,path:'/sales',method:'POST',request:async()=>invalid,store}),{status:502});assert.equal(store.get('sale',invalid.id),null);
 }finally{db.close();}});
test('Recuperación: lista combina servidor con ventas que siguen solo en el celular, sin duplicarlas; cierre protegido',async()=>{const {db,store}=local();try{const sale=provisional(store);store.block(sale.id,'Referencia pendiente de revisión');
 const request=async()=>[];let synced=0;const rows=await connectedRequest({user,path:'/pending-sales',method:'GET',request,store});assert.equal(rows.length,1);assert.equal(rows[0].local_only,true);assert.equal(rows[0].reason,'Referencia pendiente de revisión');assert.equal(rows[0].items[0].quantity,'2');
 const serverRows=[{id:sale.id,reason:'Stock insuficiente'}];const merged=await connectedRequest({user,path:'/pending-sales',method:'GET',request:async()=>serverRows,store});assert.equal(merged.length,1);assert.equal(merged[0].reason,'Stock insuficiente');
 await assert.rejects(connectedRequest({user,path:'/route/close',method:'POST',request,store,synchronize:async()=>{synced++;}}),/ventas anteriores pendientes/);assert.equal(synced,1);assert.equal(store.get('sale',sale.id).provisional,true);assert.equal(store.pending().length,1);
 }finally{db.close();}});
