import { z } from 'zod';
export const codeSchema=z.array(z.object({code:z.string().trim().regex(/^[a-zA-Z0-9._-]{1,80}$/),kind:z.enum(['internal','barcode']).default('internal')})).max(20);
const text = (max=120) => z.string().trim().min(1).max(max);
export const paymentSchema=z.object({method:z.enum(['cash','electronic']),amount:z.string(),platform_id:z.string().max(80).nullable().optional(),reference:z.string().trim().max(120).optional()});
const decimal = z.string().regex(/^\d{1,10}([.,]\d{1,3})?$/);
export const schemas = {
 login:z.object({username:text(40),password:z.string().min(1).max(128)}),
 user:z.object({username:z.string().trim().regex(/^[a-zA-Z0-9_.-]{3,40}$/),name:text(),password:z.string().min(12).max(128),role:z.enum(['admin','seller']),route_id:z.string().uuid().nullable().optional()}),
 userStatus:z.object({active:z.boolean()}),
 password:z.object({password:z.string().min(12).max(128)}),
 product:z.object({code:z.string().trim().regex(/^[a-zA-Z0-9._-]{1,80}$/).optional(),wholesale_price:decimal.nullable().optional(),special_price:decimal.nullable().optional(),codes:codeSchema.optional(),name:text(),price:decimal,unit:z.enum(['unit','kg']),active:z.boolean().default(true),stock:decimal.nullable().default(null),expected_stock_milli:z.number().int().nullable().optional(),expected_updated_at:z.string().optional()}),
 customer:z.object({route_id:z.string().uuid(),name:text(),city:text(100),nit:z.string().trim().max(30).regex(/^[0-9A-Za-z .-]*$/,'El NIT solo admite números, letras, puntos y guiones.').optional(),address:z.string().trim().max(160).optional(),customer_type:z.enum(['normal','wholesale','special']).default('normal')}),
 platform:z.object({name:text(80),active:z.boolean().default(true)}),
 settings:z.object({business_name:text(),paper_width:z.union([z.literal(58),z.literal(80)]),business_nit:z.string().trim().max(40).optional(),business_address:z.string().trim().max(160).optional(),business_phone:z.string().trim().max(40).optional(),business_city:z.string().trim().max(100).optional()}),
 opening:z.object({opening:decimal.default('0')}),
 sale:z.object({workspace_id:z.string().uuid().optional(),prior_debt_payment:z.object({amount:decimal,method:z.enum(['cash','electronic']),platform_id:z.string().max(80).nullable().optional(),reference:z.string().trim().max(120).optional()}).optional(),draft_id:z.string().uuid().optional(),reference:z.string().trim().max(120).optional(),initial_method:z.enum(['cash','electronic']).optional(),initial_platform_id:z.string().max(80).nullable().optional(),payments:z.array(paymentSchema).max(20).optional(),agent_id:z.string().uuid().optional(),session_id:z.string().uuid(),customer_id:z.string().uuid(),items:z.array(z.object({product_id:z.string().uuid(),quantity:decimal,expected_price_cents:z.number().int().positive().optional()})).min(1).max(100),cash_received:decimal.optional(),credit:z.boolean().default(false),initial_payment:decimal.optional(),method:z.enum(['cash','electronic','credit','mixed']),platform_id:z.string().max(80).nullable().optional(),request_key:z.string().uuid()}),
 closing:z.object({reviewed_movement_key:z.string().length(64).optional(),reviewed_sale_count:z.number().int().nonnegative().optional(),declared_cash:decimal,declared_electronic:decimal,notes:z.string().trim().max(2000).default('')}),
 note:z.object({note:text(2000)})
};
export const validate = schema => (req,res,next)=>{
 const result=schema.safeParse(req.body);
 if (!result.success) return res.status(400).json({error:'Revisa los campos enviados.',fields:result.error.issues.map(i=>({field:i.path.join('.'),message:i.message}))});
 req.input=result.data;next();
};
