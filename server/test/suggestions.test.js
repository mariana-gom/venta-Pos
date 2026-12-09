import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {openDatabase} from '../src/db.js';
import {createUser,login} from '../src/auth.js';
import {createApp} from '../src/app.js';
import {routeUser,stockProduct,prepareRequest} from './business-fixtures.js';

test('Venta rápida: más vendidos, último pedido sin anuladas, clientes recientes y acceso por ruta',async()=>{
 const db=openDatabase(':memory:');const at=new Date().toISOString();
 const user=await createUser(db,{name:'Admin',username:'quick-admin',password:'test-password-123',role:'admin'});
 const {routeId,agentId}=routeUser(db,user.id);const session=randomUUID();
 const [pollo,muslo,huevos]=[randomUUID(),randomUUID(),randomUUID()];
 for(const [id,name] of [[pollo,'Pollo entero'],[muslo,'Muslo'],[huevos,'Huevos']]){db.prepare('INSERT INTO products VALUES(?,?,?,?,?,?,?,?)').run(id,name,1000000,'kg',1,null,at,at);stockProduct(db,routeId,id,500000);}
 const [ana,beto]=[randomUUID(),randomUUID()];
 for(const [id,name] of [[ana,'Ana'],[beto,'Beto']]){db.prepare('INSERT INTO customers VALUES(?,?,?,?,?,?)').run(id,name,'El Rosal',1,at,at);db.prepare('INSERT INTO customer_routes(customer_id,route_id) VALUES(?,?)').run(id,routeId);}
 db.prepare('INSERT INTO cash_sessions VALUES(?,?,?,?,?,?,?)').run(session,user.id,at,0,'open',null,null);
 const token=(await login(db,'quick-admin','test-password-123')).token;
 const server=createApp(db).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 async function req(path,body,status=200){body=prepareRequest(db,token,path,body);const r=await fetch(`http://127.0.0.1:${server.address().port}/api${path}`,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body&&JSON.stringify(body)});const v=await r.json();assert.equal(r.status,status,JSON.stringify(v));return v;}
 const sell=(customer,items)=>req('/sales',{customer_id:customer,session_id:session,agent_id:agentId,method:'cash',items:items.map(([product_id,quantity])=>({product_id,quantity})),request_key:randomUUID()},201);
 try{
  await sell(ana,[[pollo,'2'],[muslo,'1']]);await sell(beto,[[pollo,'1']]);const lastAna=await sell(ana,[[pollo,'3'],[huevos,'0,5']]);
  let s=await req('/sale-suggestions?customer_id='+ana);
  assert.equal(s.frequent[0],pollo);assert.equal(s.frequent.length,3);
  assert.deepEqual(s.recent_customers,[ana,beto]);
  assert.deepEqual(s.last_order.items.map(i=>[i.product_id,i.quantity_milli]),[[pollo,3000],[huevos,500]]);
  // Una venta anulada no se ofrece para repetir.
  await req(`/sales/${lastAna.id}/void`,{reason:'Prueba de anulación'});
  s=await req('/sale-suggestions?customer_id='+ana);assert.deepEqual(s.last_order.items.map(i=>i.product_id),[pollo,muslo]);
  // Un vendedor de otra ruta no consulta clientes ajenos.
  const other=await createUser(db,{name:'Otro',username:'quick-other',password:'test-password-123',role:'seller'});routeUser(db,other.id,'Otra ruta');
  const otherToken=(await login(db,'quick-other','test-password-123')).token;
  const denied=await fetch(`http://127.0.0.1:${server.address().port}/api/sale-suggestions?customer_id=${ana}`,{headers:{Authorization:'Bearer '+otherToken}});assert.equal(denied.status,403);
  const own=await (await fetch(`http://127.0.0.1:${server.address().port}/api/sale-suggestions`,{headers:{Authorization:'Bearer '+otherToken}})).json();assert.deepEqual(own.frequent,[]);
 }finally{server.close();db.close();}
});
