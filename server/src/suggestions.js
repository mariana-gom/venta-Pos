import {routeFor,customerAccess} from './commerce.js';

// Atajos para vender más rápido. Solo leen ventas ya registradas (excluye anuladas) y nunca cambian precios:
// la app vuelve a calcular el precio vigente según el tipo de cliente y valida existencias al agregar.
const DAYS=30;
export function saleSuggestions(db,user,customerId){
 const route=user.role==='admin'?null:routeFor(db,user);
 const since=new Date(Date.now()-DAYS*86400000).toISOString();
 // Ventas de la ruta del usuario (el administrador ve todas).
 const scope=route?'AND t.route_id=?':'';const args=route?[route.id]:[];
 const frequent=db.prepare(`SELECT i.product_id,count(DISTINCT s.id) times FROM sale_items i JOIN sales s ON s.id=i.sale_id LEFT JOIN sale_terms t ON t.sale_id=s.id
  WHERE s.created_at>=? AND NOT EXISTS(SELECT 1 FROM sale_voids v WHERE v.sale_id=s.id) ${scope} GROUP BY i.product_id ORDER BY times DESC,max(s.created_at) DESC LIMIT 8`).all(since,...args).map(r=>r.product_id);
 const recentCustomers=db.prepare(`SELECT s.customer_id FROM sales s LEFT JOIN sale_terms t ON t.sale_id=s.id
  WHERE s.seller_id=? AND NOT EXISTS(SELECT 1 FROM sale_voids v WHERE v.sale_id=s.id) ${scope} GROUP BY s.customer_id ORDER BY max(s.created_at) DESC LIMIT 6`).all(user.id,...args).map(r=>r.customer_id);
 let lastOrder=null;
 if(customerId){
  customerAccess(db,user,customerId);
  const last=db.prepare(`SELECT s.id,s.created_at FROM sales s LEFT JOIN sale_terms t ON t.sale_id=s.id WHERE s.customer_id=? AND NOT EXISTS(SELECT 1 FROM sale_voids v WHERE v.sale_id=s.id) ${scope} ORDER BY s.created_at DESC,s.id DESC LIMIT 1`).get(customerId,...args);
  if(last)lastOrder={created_at:last.created_at,items:db.prepare('SELECT product_id,name,unit,quantity_milli FROM sale_items WHERE sale_id=? ORDER BY rowid').all(last.id)};
 }
 return {frequent,recent_customers:recentCustomers,last_order:lastOrder};
}
export function mountSuggestions(app,db){
 app.get('/api/sale-suggestions',(req,res)=>res.json(saleSuggestions(db,req.user,req.query.customer_id?String(req.query.customer_id):null)));
}
