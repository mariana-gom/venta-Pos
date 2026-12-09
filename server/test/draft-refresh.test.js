import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {openDatabase} from '../src/db.js';
import {createUser,login} from '../src/auth.js';
import {createApp} from '../src/app.js';
import {routeUser,stockProduct,prepareRequest} from './business-fixtures.js';

test('Venta en curso: actualizar precios y productos sin cancelarla; la venta se cobra con el precio corregido',async()=>{
 const db=openDatabase(':memory:');const at=new Date().toISOString();
 const user=await createUser(db,{name:'Admin',username:'refresh-admin',password:'test-password-123',role:'admin'});
 const {routeId,agentId}=routeUser(db,user.id);const session=randomUUID(),customer=randomUUID(),pollo=randomUUID(),huevos=randomUUID();
 db.prepare('INSERT INTO products VALUES(?,?,?,?,?,?,?,?)').run(pollo,'Pollo',1200000,'kg',1,null,at,at);stockProduct(db,routeId,pollo,100000);
 db.prepare('INSERT INTO products VALUES(?,?,?,?,?,?,?,?)').run(huevos,'Huevos',50000,'unit',1,null,at,at);
 db.prepare('INSERT INTO customers VALUES(?,?,?,?,?,?)').run(customer,'Ana','El Rosal',1,at,at);db.prepare('INSERT INTO customer_routes(customer_id,route_id) VALUES(?,?)').run(customer,routeId);
 db.prepare('INSERT INTO cash_sessions VALUES(?,?,?,?,?,?,?)').run(session,user.id,at,0,'open',null,null);
 const token=(await login(db,'refresh-admin','test-password-123')).token;
 const server=createApp(db).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 async function req(path,body,status=200){body=prepareRequest(db,token,path,body);const r=await fetch(`http://127.0.0.1:${server.address().port}/api${path}`,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body&&JSON.stringify(body)});const v=await r.json();assert.equal(r.status,status,JSON.stringify(v));return v;}
 try{
  const draft=await req('/sale-drafts',{customer_id:customer,agent_id:agentId,request_key:randomUUID()});
  assert.equal(draft.prices[pollo].price_cents,1200000);assert.equal(draft.prices[huevos],undefined);
  // El administrador corrige el precio y entrega huevos mientras la venta está abierta.
  db.prepare('UPDATE products SET price_cents=? WHERE id=?').run(1100000,pollo);stockProduct(db,routeId,huevos,30000);
  const fresh=await req(`/sale-drafts/${draft.id}/refresh`,{});
  assert.notEqual(fresh.id,draft.id);assert.equal(fresh.replaces,draft.id);assert.equal(fresh.customer_id,customer);assert.equal(fresh.prices[pollo].price_cents,1100000);assert.equal(fresh.prices[huevos].price_cents,50000);
  const sale=await req('/sales',{draft_id:fresh.id,customer_id:customer,session_id:session,agent_id:agentId,method:'cash',items:[{product_id:pollo,quantity:'1',expected_price_cents:1100000},{product_id:huevos,quantity:'2',expected_price_cents:50000}],request_key:fresh.id},201);
  assert.equal(sale.total_cents,1200000);
  // Ya registrada: no se puede cambiar su precio.
  await req(`/sale-drafts/${fresh.id}/refresh`,{},409);
  // Otro usuario no puede actualizar la venta ajena.
  await createUser(db,{name:'Otro',username:'refresh-other',password:'test-password-123',role:'admin'});
  const other=(await login(db,'refresh-other','test-password-123')).token;
  const d2=await req('/sale-drafts',{customer_id:customer,agent_id:agentId,request_key:randomUUID()});
  const denied=await fetch(`http://127.0.0.1:${server.address().port}/api/sale-drafts/${d2.id}/refresh`,{method:'POST',headers:{Authorization:'Bearer '+other,'Content-Type':'application/json'},body:'{}'});assert.equal(denied.status,404);
 }finally{server.close();db.close();}
});
