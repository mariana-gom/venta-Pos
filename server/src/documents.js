import {createHash} from 'node:crypto';
import {id,now} from './db.js';
import {receiptPdf,closurePdf} from './pdf.js';
// Bounded cache for immutable legacy PDFs rendered with the current logo.
const caches=new WeakMap();
async function legacyPdf(db,kind,record,width){
 let cache=caches.get(db);if(!cache){cache=new Map();caches.set(db,cache);}
 const key=createHash('sha256').update(JSON.stringify({kind,width,record})).digest('hex');
 if(cache.has(key))return cache.get(key);
 const rendering=kind==='sale'?receiptPdf(record,width):closurePdf(record,width);
 cache.set(key,rendering);while(cache.size>16)cache.delete(cache.keys().next().value);
 try{return await rendering;}catch(error){cache.delete(key);throw error;}
}
export async function storedPdf(db,kind,record,width){
 const column=kind==='sale'?'sale_id':'closure_id';
 const existing=db.prepare(`SELECT content FROM documents WHERE ${column}=? AND width=?`).get(record.id,width);
 if(existing){const bytes=Buffer.from(existing.content);if(!bytes.includes(Buffer.from('(dok-truck-v2)')))return legacyPdf(db,kind,record,width);return bytes;}
 const content=await(kind==='sale'?receiptPdf(record,width):closurePdf(record,width));
 db.prepare('INSERT OR IGNORE INTO documents VALUES (?,?,?,?,?,?)').run(id(),kind==='sale'?record.id:null,kind==='closure'?record.id:null,width,content,now());
 return Buffer.from(db.prepare(`SELECT content FROM documents WHERE ${column}=? AND width=?`).get(record.id,width).content);
}
export async function generateDocuments(db,kind,record){
 try{for(const width of [58,80])await storedPdf(db,kind,record,width);return {pdf_status:'ready'};}
 catch(error){console.error('La operación se guardó; PDF pendiente:',error.message);return {pdf_status:'pending',pdf_message:'La operación quedó guardada. No se pudo generar el PDF; reintenta desde el historial.'};}
}
