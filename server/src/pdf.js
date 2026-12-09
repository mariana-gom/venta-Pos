import {WHATSAPP_NUMBER,WHATSAPP_PATH,clientDebt,creditRows} from './receipt-contact.js';
import PDFDocument from 'pdfkit';
import { fileURLToPath } from 'node:url';
import { cop,difference } from './money.js';
const mm=72/25.4;
// Logo suministrado por el negocio, proporción cuadrada.
const LOGO=fileURLToPath(new URL('../assets/dok-pollo-mc-pdf.png',import.meta.url));const LOGO_RATIO=1152/1365;
const RECEIPT_LOGO=fileURLToPath(new URL('../assets/receipt-logo-pdf.png',import.meta.url));
const RECEIPT_RATIO=1152/1365;
// Papel físico → área imprimible habitual (58 → 48 mm, 80 → 72 mm). El contenido nunca sale de esa franja.
const LAYOUT={58:{side:5*mm,body:8,small:7,title:10,total:13,logo:44*mm},80:{side:4*mm,body:9,small:7.5,title:11,total:15,logo:58*mm}};
const TOP=4*mm,BOTTOM=8*mm,GAP=6;
// Las fuentes estándar de PDF usan WinAnsi: los espacios finos de Intl se convierten en espacios normales.
const clean=text=>String(text??'').replace(/[   ]/g,' ');
const font=bold=>bold?'Helvetica-Bold':'Helvetica';
export const receiptNumber=n=>`#${String(n).padStart(4,'0')}`;
const dateOf=value=>new Intl.DateTimeFormat('es-CO',{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'America/Bogota'}).format(new Date(value));
const timeOf=value=>new Intl.DateTimeFormat('es-CO',{hour:'numeric',minute:'2-digit',hour12:true,timeZone:'America/Bogota'}).format(new Date(value));
const stamp=value=>`${dateOf(value)} ${timeOf(value)}`;
const qty=milli=>new Intl.NumberFormat('es-CO',{maximumFractionDigits:3}).format(milli/1000);
const shortBrand=name=>!name||/^(?:DISTRIBUIDORA & SALSAMENTARIA DANNY'S|DANNY'S(?: POS)?)$/i.test(name.trim())?'Dok Pollo MC':name;
// Tipos de línea: {text}, {pair:[izq,der]}, {rule:'dash'|'solid'|'double'}, {space}, {logo}.
// Se mide todo antes de crear la página para que el ticket tenga la altura justa, sin papel vacío ni recortes.
async function build(lines,widthMm,title) {
 const L=LAYOUT[widthMm]||LAYOUT[80];const width=widthMm*mm;const usable=width-2*L.side;
 const measure=new PDFDocument({autoFirstPage:false});
 const textHeight=(text,bold,size,w)=>{measure.font(font(bold)).fontSize(size);return measure.heightOfString(clean(text),{width:w,lineGap:1});};
 const measured=lines.map(line=>{
  const size=line.size||L.body;
  if(line.space!==undefined)return {...line,height:line.space};
  if(line.rule)return {...line,height:line.rule==='double'?9:7};
  if(line.logo)return {...line,height:L.logo*(line.receipt?RECEIPT_RATIO:LOGO_RATIO)+4};
  if(line.whatsapp)return {...line,height:17};
  if(line.pair){
   const [left,right]=line.pair.map(clean);
   measure.font(font(line.boldRight??line.bold)).fontSize(size);const rightWidth=measure.widthOfString(right);
   measure.font(font(line.bold)).fontSize(size);const leftWidth=measure.widthOfString(left);
   // Si no caben en una línea, el valor baja a la siguiente alineado a la derecha.
   if(leftWidth+GAP+rightWidth<=usable)return {...line,size,stacked:false,height:textHeight(left,line.bold,size,usable)+2};
   return {...line,size,stacked:true,leftHeight:textHeight(left,line.bold,size,usable),height:textHeight(left,line.bold,size,usable)+textHeight(right,line.boldRight??line.bold,size,usable)+2};
  }
  return {...line,size,height:textHeight(line.text,line.bold,size,usable)+2};
 });
 const height=Math.max(120,measured.reduce((sum,line)=>sum+line.height,TOP+BOTTOM));measure.end();
 // Límite PDF 14400 pt; tickets extensos se dividen automáticamente en hojas del mismo ancho.
 const pageHeight=Math.min(height,14000);
 const doc=new PDFDocument({size:[width,pageHeight],margins:{top:TOP,bottom:0,left:L.side,right:L.side},info:{Title:title,Author:'Dok Pollo MC',ReceiptLayout:'dok-truck-v2'}});
 const chunks=[];const done=new Promise((resolve,reject)=>{doc.on('data',chunk=>chunks.push(chunk));doc.on('end',()=>resolve(Buffer.concat(chunks)));doc.on('error',reject);});
 let y=TOP;const x=L.side;
 for(const line of measured) {
  if(y+line.height>pageHeight-TOP){doc.addPage();y=TOP;}
  if(line.rule){
   doc.lineWidth(line.rule==='dash'?0.5:0.9);if(line.rule==='dash')doc.dash(1.5,{space:1.5});
   doc.moveTo(x,y+3).lineTo(x+usable,y+3).stroke();if(line.rule==='double')doc.moveTo(x,y+6).lineTo(x+usable,y+6).stroke();doc.undash();
  } else if(line.logo){
   doc.image(line.receipt?RECEIPT_LOGO:LOGO,x+(usable-L.logo)/2,y,{width:L.logo});
  } else if(line.whatsapp){
   const icon=12,size=10,gap=4;
   doc.font('Helvetica-Bold').fontSize(size);
   const left=x+(usable-icon-gap-doc.widthOfString(WHATSAPP_NUMBER))/2;
   doc.save().translate(left,y).scale(icon/1548).path(WHATSAPP_PATH).fill('#000000').restore();
   doc.text(WHATSAPP_NUMBER,left+icon+gap,y+1,{lineBreak:false});
  } else if(line.pair){
   const [left,right]=line.pair.map(clean);
   doc.font(font(line.bold)).fontSize(line.size).text(left,x,y,{width:usable,lineGap:1});
   doc.font(font(line.boldRight??line.bold)).fontSize(line.size).text(right,x,line.stacked?y+line.leftHeight:y,{width:usable,lineGap:1,align:'right'});
  } else if(line.text!==undefined){
   doc.font(font(line.bold)).fontSize(line.size).text(clean(line.text),x,y,{width:usable,lineGap:1,align:line.align||'left'});
  }
  y+=line.height;
 }
 doc.end();return done;
}
// Encabezado común: logo, nombre y solo los datos del negocio que estén configurados (nunca se inventan).
function businessHeader(s,L,receipt=false) {
 const lines=[{logo:true,receipt},{space:2},...(!receipt?[{text:shortBrand(s.business_name),bold:true,size:L.title,align:'center'}]:[])];
 // En la factura el NIT y la dirección van bajo "COMPROBANTE DE VENTA" (ver receiptPdf).
 if(!receipt){if(s.business_nit)lines.push({text:`NIT ${s.business_nit}`,align:'center',size:L.small});
  const place=[s.business_address,s.business_city].filter(Boolean).join(' · ');
  if(place)lines.push({text:place,align:'center',size:L.small});}
 if(s.business_phone&&!s.business_whatsapp)lines.push({text:`Tel. ${s.business_phone}`,align:'center',size:L.small});
 return lines;
}
export async function receiptPdf(sale,width=58) {
 const L=LAYOUT[width]||LAYOUT[80];const s=sale.snapshot;
 const lines=[...businessHeader(s,L,true),{space:4},{rule:'solid'},
  {text:'COMPROBANTE DE VENTA',bold:true,align:'center',size:L.small+0.5},
  ...(s.business_nit?[{text:`NIT ${s.business_nit}`,align:'center',size:L.small}]:[]),...((s.business_address||s.business_city)?[{text:s.business_address||s.business_city,align:'center',size:L.small}]:[]),{rule:'solid'},
  {pair:['Fecha',dateOf(sale.created_at)],boldRight:true},{pair:['Hora',timeOf(sale.created_at)],boldRight:true},{pair:['Vendedor',s.seller_name],boldRight:true}];

 if(sale.session_number)lines.push({pair:['Caja',`#${sale.session_number}`],boldRight:true});
 lines.push({space:3},{pair:['Cliente',s.customer_name],boldRight:true},{pair:['Ciudad',s.customer_city],boldRight:true},{rule:'dash'},{pair:['PRODUCTO','VALOR'],bold:true,size:L.small},{rule:'dash'});
 for(const item of sale.items){
  const unit=item.unit==='kg'?'kg':'und';
  lines.push({text:item.name.toUpperCase(),bold:true},{pair:[`${qty(item.quantity_milli)} ${unit} × ${cop(item.price_cents)}${item.unit==='kg'?'/kg':''}`,cop(item.subtotal_cents)],boldRight:true},{space:3});
 }
 const count=sale.items.length;
 lines.push({rule:'dash'},{pair:['Subtotal',cop(sale.total_cents)]},{rule:'double'},{pair:['TOTAL',cop(sale.total_cents)],bold:true,size:L.total},{rule:'double'},
  {pair:['Productos',String(count)]});
 if(s.credit){lines.push({pair:['Venta a crédito','']});if(s.initial_paid_cents>0&&!creditRows(s).length)lines.push({pair:['Abono inicial',cop(s.initial_paid_cents)]});lines.push({text:(s.initial_balance_cents||0)===0?'PAGADA':s.initial_paid_cents?'PAGO PARCIAL':'PENDIENTE',bold:true});}
 if(creditRows(s).length){for(const [label,value] of creditRows(s))lines.push({pair:[label,cop(value)],bold:label==='Total adeudado'});}
 else if(clientDebt(s)>0)lines.push({space:3},{pair:['Saldo del cliente',cop(clientDebt(s))],bold:true});
 if(s.cash_received_cents!==null&&s.cash_received_cents!==undefined)lines.push({pair:['Recibido',cop(s.cash_received_cents)]},{pair:['Cambio',cop(s.cash_change_cents||0)]});
 if(s.credit&&!sale.payments.length)lines.push({pair:['Método de pago','CRÉDITO']});
 for(const p of sale.payments){
  lines.push({pair:['Pago '+cop(p.amount_cents),p.method==='cash'?'EFECTIVO':(p.platform_name||'ELECTRÓNICO').toUpperCase()],boldRight:true});
  if(p.reference)lines.push({text:'Referencia: '+p.reference,size:L.small});
  if(p.method!=='cash')lines.push({pair:['','Pago electrónico'],size:L.small});
 }
 lines.push({rule:'dash'},{whatsapp:true},{space:2},{text:'¡Gracias por su compra!',bold:true,align:'center'},{space:3},
  {text:'Comprobante de venta.',align:'center',size:L.small});
 return build(lines,width,'Comprobante de venta');
}
export async function closurePdf(closure,width=58) {
 const L=LAYOUT[width]||LAYOUT[80];const s=closure.snapshot;const signed=n=>`${n>0?'+':''}${cop(n)}`;
 const lines=[...businessHeader(s,L),{space:4},{rule:'solid'},{text:'CIERRE DE CAJA',bold:true,align:'center',size:L.small+0.5},{text:`Cierre ${receiptNumber(closure.number)}`,bold:true,size:L.total,align:'center'},{rule:'solid'}];
 if(closure.session_number)lines.push({pair:['Caja',`#${closure.session_number}`],boldRight:true});
 lines.push({pair:['Apertura',stamp(s.opened_at)],boldRight:true},{pair:['Cierre',stamp(s.closed_at)],boldRight:true},{pair:['Abrió',s.opener_name],boldRight:true},{pair:['Cerró',s.admin_name],boldRight:true},{pair:['Ventas',String(s.sale_count)],boldRight:true},
  {rule:'dash'},{pair:['Saldo inicial',cop(s.opening_cents)]},{pair:['Efectivo recibido',cop(s.cash_cents)]},{pair:['Electrónico recibido',cop(s.electronic_cents)]},
  {rule:'double'},{pair:['TOTAL VENTAS',cop(s.total_cents)],bold:true,size:L.title},{rule:'double'},
  {text:'EFECTIVO',bold:true},...(s.expense_cents?[{pair:['Menos gastos',cop(s.expense_cents)]}]:[]),{pair:['Esperado (con saldo)',cop(s.expected_cash_cents)]},{pair:['Contado',cop(s.declared_cash_cents)]},{pair:['Diferencia',signed(s.cash_difference_cents)],bold:true},{text:difference(s.cash_difference_cents),size:L.small},
  {rule:'dash'},{text:'ELECTRÓNICO',bold:true},{pair:['Registrado',cop(s.electronic_cents)]},{pair:['Verificado',cop(s.declared_electronic_cents)]},{pair:['Diferencia',signed(s.electronic_difference_cents)],bold:true},{text:difference(s.electronic_difference_cents),size:L.small},
  {rule:'dash'},{pair:['DIFERENCIA TOTAL',signed(s.total_difference_cents)],bold:true},{text:difference(s.total_difference_cents),size:L.small});
 if(s.financial_details){const f=s.financial_details;lines.push({rule:'dash'},{text:'VENTAS Y ABONOS',bold:true});for(const [label,value] of [['Ventas a crédito',f.credit_cents],['Cobros ventas efectivo',f.sale_cash_cents],['Cobros ventas electrónicos',f.sale_electronic_cents],['Abonos efectivo',f.collection_cash_cents],['Abonos electrónicos',f.collection_electronic_cents]])lines.push({pair:[label,cop(value||0)]});for(const seller of f.by_seller)lines.push({text:`${seller.seller_name} · ${seller.user_name}`,bold:true},{pair:['Vendido',cop(seller.total_cents)]});}

 if(s.collection_details){lines.push({rule:'dash'},{text:'CLIENTES QUE ABONARON',bold:true});if(!s.collection_details.length)lines.push({text:'Sin abonos en esta caja.',size:L.small});for(const c of s.collection_details)lines.push({pair:[c.customer_name,cop(c.amount_cents)],bold:true},{text:`${c.method==='cash'?'Efectivo':'Electrónico'} · Recibió: ${c.user_name}`,size:L.small},{text:stamp(c.created_at),size:L.small});}
 if(s.expense_details){lines.push({rule:'dash'},{text:'GASTOS EN EFECTIVO',bold:true});for(const e of s.expense_details)lines.push({pair:[e.description,cop(e.amount_cents)]},{text:`${e.user_name} · ${stamp(e.created_at)}`,size:L.small});lines.push({pair:['TOTAL GASTOS',cop(s.expense_cents||0)],bold:true});}
 if(s.platforms.length)lines.push({rule:'dash'},{text:'POR PLATAFORMA',bold:true},...s.platforms.map(p=>({pair:[p.platform_name,cop(p.amount)]})));
 if(s.notes)lines.push({rule:'dash'},{text:'Observaciones',bold:true},{text:s.notes});
 lines.push({rule:'dash'},{text:'Valores originales del cierre. Las diferencias se concilian por separado.',size:L.small,align:'center'});
 return build(lines,width,`Cierre ${receiptNumber(closure.number)}`);
}
