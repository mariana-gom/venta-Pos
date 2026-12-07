import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDatabase} from '../src/db.js';
import {receiptPdf} from '../src/pdf.js';
import {storedPdf} from '../src/documents.js';
test('Migración de especial conserva perfiles y copia mayorista una sola vez, sin inventar precios ausentes',()=>{
 const dir=mkdtempSync(join(tmpdir(),'special-price-')),path=join(dir,'pos.sqlite');let db=openDatabase(path);try{
 db.exec("DROP TABLE customer_profiles; CREATE TABLE customer_profiles(customer_id TEXT PRIMARY KEY REFERENCES customers(id),customer_type TEXT NOT NULL CHECK(customer_type IN ('normal','wholesale'))); DROP TABLE product_special_pricing;");
 const at=new Date().toISOString();db.prepare('INSERT INTO customers VALUES(?,?,?,?,?,?)').run('c','Histórico','Bogotá',1,at,at);db.prepare('INSERT INTO customer_profiles VALUES(?,?)').run('c','wholesale');
 for(const id of ['p','without-price'])db.prepare('INSERT INTO products VALUES(?,?,?,?,?,?,?,?)').run(id,id,100000,'unit',1,null,at,at);
 db.prepare('INSERT INTO product_pricing VALUES(?,?)').run('p',80000);const before=db.prepare('SELECT * FROM products ORDER BY id').all();db.close();db=openDatabase(path);
 assert.equal(db.prepare('SELECT special_price_cents FROM product_special_pricing WHERE product_id=?').get('p').special_price_cents,80000);
 assert.equal(db.prepare('SELECT special_price_cents FROM product_special_pricing WHERE product_id=?').get('without-price').special_price_cents,null);
 assert.equal(db.prepare('SELECT customer_type FROM customer_profiles').get().customer_type,'wholesale');assert.deepEqual(db.prepare('SELECT * FROM products ORDER BY id').all(),before);
 db.prepare('UPDATE customer_profiles SET customer_type=?').run('special');db.prepare('UPDATE product_special_pricing SET special_price_cents=? WHERE product_id=?').run(65000,'p');db.close();db=openDatabase(path);
 assert.equal(db.prepare('SELECT customer_type FROM customer_profiles').get().customer_type,'special');assert.equal(db.prepare('SELECT special_price_cents FROM product_special_pricing WHERE product_id=?').get('p').special_price_cents,65000);assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
 }finally{db.close();rmSync(dir,{recursive:true,force:true});}
});
test('Comprobantes compactos y caché de PDF histórico sin modificar documento original ni reutilizar datos corregidos',async()=>{
 const record={id:'s',number:1,created_at:'2026-12-01T18:00:00Z',items:[{name:'Pollo',unit:'kg',quantity_milli:1000,price_cents:1200000,subtotal_cents:1200000}],payments:[{method:'cash',amount_cents:1200000}],total_cents:1200000,snapshot:{receipt_number:'P-01',customer_name:'Especial',seller_name:'Vendedor',business_name:'Dok Pollo MC'}};
 const original=Buffer.from('legacy document');const db={prepare:()=>({get:()=>({content:original})})};
 const first=await storedPdf(db,'sale',record,58),second=await storedPdf(db,'sale',record,58);assert.strictEqual(first,second);assert.ok(first.length<250000,`PDF demasiado grande: ${first.length}`);assert.equal(original.toString(),'legacy document');assert.ok(first.includes(Buffer.from('(dok-truck-v2)')));
 const corrected=await storedPdf(db,'sale',{...record,snapshot:{...record.snapshot,customer_name:'Cliente corregido'}},58);assert.notStrictEqual(corrected,first);
 for(const width of [58,80]){const pdf=await receiptPdf(record,width);const media=/\/MediaBox \[0 0 ([\d.]+)/.exec(pdf.toString('latin1'));assert.ok(Math.abs(Number(media[1])-width*72/25.4)<0.01);}
});
