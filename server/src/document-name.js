export function invoiceFilename(sale){
 const raw=String(sale?.snapshot?.customer_name||'Cliente').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Za-z0-9]+/g,'_').replace(/^_+|_+$/g,'').slice(0,90)||'Cliente';
 const d=new Date(sale.created_at);if(!Number.isFinite(d.getTime()))throw new Error('Fecha original de venta inválida.');
 const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Bogota',day:'2-digit',month:'2-digit',year:'numeric'}).formatToParts(d),part=t=>parts.find(p=>p.type===t).value;
 return `Factura_${raw}_${part('day')}-${part('month')}-${part('year')}.pdf`;
}
