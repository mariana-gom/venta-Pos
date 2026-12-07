export const customerTypeLabel=type=>type==='special'?'Especial':type==='wholesale'?'Mayorista':'Normal';
export const catalogPrice=(product,type)=>type==='special'?product.special_price_cents:type==='wholesale'?product.wholesale_price_cents:product.price_cents;
