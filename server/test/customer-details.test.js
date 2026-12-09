import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDatabase} from '../src/db.js';
import {createUser,login} from '../src/auth.js';
import {createApp} from '../src/app.js';
import {routeUser,stockProduct,prepareRequest} from './business-fixtures.js';
import {ticketLines} from '../../mobile/src/printing/receipt.js';
import {receiptPdf} from '../src/pdf.js';
import {execFileSync} from 'node:child_process';

test('Clientes: NIT y dirección con valores iniciales, editables y guardados en la factura sin cambiar ventas anteriores',async()=>{
 const file=join(mkdtempSync(join(tmpdir(),'pos-nit-')),'t.sqlite');
 // Cliente existente antes de la migración: recibe NIT 0000000000 y dirección = ciudad.
 let db=openDatabase(file);const legacy=randomUUID(),at=new Date().toISOString();
 db.exec('DELETE FROM customer_details');db.prepare('INSERT INTO customers VALUES(?,?,?,?,?,?)').run(legacy,'Cliente antiguo','Villeta',1,at,at);db.close();
 db=openDatabase(file);
 assert.deepEqual({...db.prepare('SELECT nit,address FROM customer_details WHERE customer_id=?').get(legacy)},{nit:'0000000000',address:'Villeta'});
 const user=await createUser(db,{name:'Administrador',username:'nit-admin',password:'test-password-123',role:'admin'});
 const {routeId,agentId}=routeUser(db,user.id),product=randomUUID(),session=randomUUID();
 db.prepare('INSERT INTO products VALUES(?,?,?,?,?,?,?,?)').run(product,'Pollo entero',1000000,'kg',1,null,at,at);stockProduct(db,routeId,product,100000);
 db.prepare('INSERT INTO cash_sessions VALUES(?,?,?,?,?,?,?)').run(session,user.id,at,0,'open',null,null);
 const token=(await login(db,'nit-admin','test-password-123')).token;
 const server=createApp(db).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 async function req(path,body,status=200,method=body?'POST':'GET'){body=prepareRequest(db,token,path,body);const r=await fetch(`http://127.0.0.1:${server.address().port}/api${path}`,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body&&JSON.stringify(body)});const value=await r.json();assert.equal(r.status,status,JSON.stringify(value));return value;}
 try{
  // Sin NIT ni dirección: valores iniciales.
  const created=await req('/customers',{route_id:routeId,name:'Miriam Rayo',city:'El Rosal',customer_type:'normal'},201);
  assert.equal(created.nit,'0000000000');assert.equal(created.address,'El Rosal');
  const sale=input=>req('/sales',{customer_id:created.id,session_id:session,agent_id:agentId,method:'cash',items:[{product_id:product,quantity:'1'}],request_key:randomUUID(),...input},201);
  const before=await sale();assert.equal(before.snapshot.customer_nit,'0000000000');assert.equal(before.snapshot.customer_address,'El Rosal');
  // Edición posterior: la nueva venta usa los datos nuevos; la anterior conserva los suyos.
  const edited=await req('/customers/'+created.id,{route_id:routeId,name:'Miriam Rayo',city:'El Rosal',nit:'52.123.456-7',address:'Vereda La Unión, finca 3',customer_type:'normal'},200,'PUT');
  assert.equal(edited.nit,'52.123.456-7');assert.equal(edited.address,'Vereda La Unión, finca 3');
  const after=await sale();assert.equal(after.snapshot.customer_nit,'52.123.456-7');
  assert.equal((await req('/sales/'+before.id)).snapshot.customer_nit,'0000000000');
  // Orden en el ticket: Cliente → NIT → Ciudad → Dirección.
  const lines=ticketLines(after).join('\n');
  assert.match(lines,/Cliente: Miriam Rayo\nNIT: 52\.123\.456-7\nEl Rosal\nDirección: Vereda La Unión,/);
  const pdf=execFileSync('pdftotext',['-layout','-','-'],{input:await receiptPdf(after,58)}).toString();
  assert.match(pdf,/Cliente[\s\S]*NIT[\s\S]*52\.123\.456-7[\s\S]*Ciudad[\s\S]*Dirección/);
  // Ventas antiguas sin estos datos no imprimen líneas vacías.
  const old={...after,snapshot:{...after.snapshot,customer_nit:undefined,customer_address:undefined}};assert.doesNotMatch(ticketLines(old).join('\n'),/NIT:|Dirección:/);
  await req('/customers',{route_id:routeId,name:'Otro',city:'Madrid',nit:'<script>',customer_type:'normal'},400);
 }finally{server.close();db.close();}
});
