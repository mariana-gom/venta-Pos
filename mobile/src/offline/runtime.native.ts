import {connectedRequest} from './connected-requests';
import * as SQLite from 'expo-sqlite';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import * as Network from 'expo-network';
import * as TaskManager from 'expo-task-manager';
import * as BackgroundTask from 'expo-background-task';
import {AppState} from 'react-native';
import {LocalStore} from './store';
import {API_URL,ApiError,remote} from '../transport';
import type {User} from '../types';
import {printerConfig} from '../printing/printer';
import {outputLocalDocument} from '../printing/documents';
export type SyncStatus={offline_ready?:boolean;local_first_ready?:boolean;device_id?:string;pending:number;blocked:number;error:string|null;last_sync:string|null;catalog_ready:boolean;running:boolean;online:boolean;notice?:string|null};
export const offlineEnabled=true; // Retained solely for recovery of previous SQLite queues.
export const onlineOnly=true;
let instance:Promise<LocalStore>|null=null;
let prefix='';
let running:Promise<void>|null=null;
let resyncRequested=false;
let routeTransition=false;
let online=true,lastError:string|null=null,notice:string|null=null;
const listeners=new Set<(s:SyncStatus)=>void>();
const TASK='venta-pos-sync-v1';
async function store(){
 if(!instance)instance=(async()=>{
  prefix='pos-'+(await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256,API_URL)).slice(0,20);
  const db=SQLite.openDatabaseSync(prefix+'.sqlite');
  const adapter={exec:(sql:string)=>db.execSync(sql),run:(sql:string,...args:any[])=>db.runSync(sql,...args),get:(sql:string,...args:any[])=>db.getFirstSync<any>(sql,...args),all:(sql:string,...args:any[])=>db.getAllSync<any>(sql,...args)};
  return new LocalStore(adapter,()=>Crypto.randomUUID());
 })();
 return instance;
}
async function emit(){const s=await store();const status={...s.status(),offline_ready:false,local_first_ready:false,running:!!running,online,error:lastError||s.status().error,notice};for(const listener of listeners)listener(status);}
const grantKey=(userId:string)=>`${prefix}-grant-${userId}`;
async function reconcileServer(){
 const state=await remote<{generation:string}>('/data-generation','GET',undefined,'',5000);
 const s=await store(),profiles=s.profiles();
 if(s.reconcileGeneration(state.generation)){
  for(const user of profiles){
   for(const suffix of ['', '-collection', '-delivery'])await SecureStore.deleteItemAsync('pos-pending-'+user.id+suffix);
   await SecureStore.deleteItemAsync(grantKey(user.id));
  }
  await SecureStore.deleteItemAsync(prefix+'-active');
  notice='El administrador reinició los movimientos. Inicia sesión nuevamente.';
 }
 return state.generation;
}
export async function activateLocal(user:User,token:string){
 const s=await store();
 const generation=await reconcileServer();
 const grant=await remote<{token:string}>('/devices/register','POST',{device_id:s.deviceId,name:'POS Android',generation},token);
 await SecureStore.setItemAsync(grantKey(user.id),grant.token);
 s.profile({...user,blocked:false});
 // A valid catalogue is mandatory before first offline use; never claim ready early.
 const catalog=await remote<any>('/sync/catalog','GET',undefined,grant.token);
 s.applyCatalog(catalog);s.setMeta('route-'+user.id,catalog.route||null);
 await SecureStore.setItemAsync(prefix+'-active',JSON.stringify(user));
 try{await BackgroundTask.registerTaskAsync(TASK,{minimumInterval:15});}catch{notice='Android no habilitó la tarea de fondo; sincronizaremos al abrir la app y mientras esté activa.';}
 void syncNow();
}
export async function restoreLocal():Promise<User|null>{
 const s=await store();
 try{await reconcileServer();}catch(e){if(!(e instanceof ApiError)||e.status!==0)throw e;}
 const value=await SecureStore.getItemAsync(prefix+'-active');if(!value)return null;
 const user=JSON.parse(value) as User,profile=s.get('profile',user.id);
 if(!profile||profile.blocked||!s.catalog)return null;
 return user;
}
export async function forgetLocal(){await store();await SecureStore.deleteItemAsync(prefix+'-active');}
export async function localRequest(user:User,path:string,method:string,body?:unknown){
 const s=await store();
 if(onlineOnly){
  try{let value=await connectedRequest({user,path,method,body,store:s,synchronize:()=>syncNow(true),lastError,request:async(p:string,m:string,b:any)=>{const token=await SecureStore.getItemAsync('pos-token')||'';try{const value=await remote<any>(p,m,b,token);online=true;return value;}catch(e){if(e instanceof ApiError&&e.status===0){online=false;await emit();}throw e;}}});if(path==='/settings'&&method==='GET')value={...value,paper_width:(await printerConfig())?.width||58};if(path==='/cash-sessions'&&(method==='GET'||method==='POST')){const own=(Array.isArray(value)?value:[value]).find((x:any)=>x.opened_by===user.id&&x.state==='open');if(own)void autoPrepareSession(user,own.id);}if(method!=='GET')void syncNow();return {handled:true,value};}
  catch(e){if(e instanceof ApiError)throw e;if(e instanceof Error&&'status' in e)throw new ApiError(e.message,Number(e.status),`${method} ${path}`);throw e;}
 }
 if(routeTransition&&method!=='GET')throw new ApiError('Espera a que termine la preparación o sincronización de la ruta.',409);
 const route=s.meta('route-'+user.id);
 if(path.startsWith('/sales/')&&method==='GET'){const saved=s.get('sale',path.split('/')[2]);if(saved?.provisional&&(saved.seller_id===user.id||user.role==='admin'))return {handled:true,value:saved};}
 if(path==='/pending-sales'&&method==='GET'){try{return {handled:true,value:await remote(path,'GET',undefined,await SecureStore.getItemAsync('pos-token')||'',5000)};}catch(e){if(!(e instanceof ApiError)||e.status!==0)throw e;return {handled:true,value:s.all('sale').filter((x:any)=>x.provisional&&x.seller_id===user.id).map((x:any)=>({...x,customer_name:x.snapshot.customer_name,route_name:x.snapshot.route_name,actor_name:x.snapshot.user_name,reason:x.pending_reason||'Guardada en este equipo; pendiente de enviar',input:JSON.parse(x.local_request)}))};}}
 const grant=await SecureStore.getItemAsync(grantKey(user.id));
 const workspaceMatch=path.match(/^\/sale-workspaces\/([^/?]+)$/);
 if(path==='/sale-workspaces'&&method==='GET'){
  try{const result=await remote<any>(path,'GET',undefined,await SecureStore.getItemAsync('pos-token')||'',5000);s.setMeta('workspaces-'+user.id,result);return {handled:true,value:result};}catch(e){if(!(e instanceof ApiError)||e.status!==0)throw e;return {handled:true,value:s.meta('workspaces-'+user.id)?.opening_id===s.catalog?.opening_id?s.meta('workspaces-'+user.id):{opening_id:s.catalog?.opening_id||null,workspaces:[]}};}
 }
 if(workspaceMatch&&method==='PUT'){
  const row={id:workspaceMatch[1],actor_id:user.id,body,dirty:true};s.put('workspace',row);
  if(s.catalog?.unverified_stock||s.catalog?.reservation_id){void syncNow();return {handled:true,value:row};}
  if(grant)try{return {handled:true,value:await flushWorkspace(s,user,row,grant)};}catch(e){if(!(e instanceof ApiError)||e.status!==0)throw e;}
  if(!s.catalog?.reservation_id&&!s.catalog?.unverified_stock)throw new ApiError('Borrador guardado en la terminal. Necesitas conexión para confirmar desde este equipo.',0);
  return {handled:true,value:row};
 }
 if(workspaceMatch&&method==='DELETE'){
  const queued=s.all('sale').find((r:any)=>r.provisional&&JSON.parse(r.local_request||'{}').workspace_id===workspaceMatch[1]&&r.sync_status!=='rejected');if(queued)throw new ApiError('Primero resuelve la venta provisional para no perder un cobro.',409);
  try{const value=await remote(path,'DELETE',undefined,await SecureStore.getItemAsync('pos-token')||'',5000);s.put('workspace',{id:workspaceMatch[1],actor_id:user.id,dirty:false,cancelled:true});return {handled:true,value};}catch(e){if(!(e instanceof ApiError)||e.status!==0)throw e;if(!s.catalog?.reservation_id&&!s.catalog?.unverified_stock)throw e;const row=s.get('workspace',workspaceMatch[1]);s.put('workspace',{...row,id:workspaceMatch[1],actor_id:user.id,cancelled:true,dirty:true});return {handled:true,value:{ok:true}};}
 }
 if(s.catalog?.unverified_stock&&s.catalog.user.id===user.id){
  if(method==='GET'&&/^\/sales(\?|\/|$)/.test(path)){try{const value=await remote<any>(path,'GET',undefined,await SecureStore.getItemAsync('pos-token')||'',5000);if(value?.id)s.put('sale',{...value,local_request:s.get('sale',value.id)?.local_request,sync_status:'synced'});return {handled:true,value};}catch(e){if(!(e instanceof ApiError)||e.status!==0)throw e;return {handled:true,value:s.request(user,path,method)};}}
  if(user.role==='admin'&&method==='GET'&&['/products','/customers'].includes(path)){try{return {handled:true,value:await remote(path,'GET',undefined,await SecureStore.getItemAsync('pos-token')||'',5000)};}catch(e){if(!(e instanceof ApiError)||e.status!==0)throw e;}}
  const localPaths=['/sale-drafts','/sales'];
  if((method==='POST'&&localPaths.includes(path))||(method==='GET'&&['/agents','/products','/customers'].includes(path))){
   try{const value=s.request(user,path,method,body);if(value!==undefined){if(method!=='GET'){void emit();const sending=syncNow();if(path==='/sales'){await Promise.race([sending,new Promise<void>(resolve=>setTimeout(resolve,1500))]);return {handled:true,value:s.get('sale',value.id)||value};}}return {handled:true,value};}}catch(e){if(e instanceof Error&&'status' in e)throw new ApiError(e.message,Number(e.status));throw e;}
  }
  if(method==='GET'&&path==='/cash-sessions'){try{const value=await remote<any>(path,'GET',undefined,await SecureStore.getItemAsync('pos-token')||'',5000);void autoPrepareSession(user,s.catalog.session.id);return {handled:true,value};}catch(e){if(!(e instanceof ApiError)||e.status!==0)throw e;return {handled:true,value:s.request(user,path,method)};}}
 }
 if((path==='/route/close'||/\/cash-sessions\/[^/]+\/close$/.test(path))&&method==='POST'&&s.catalog?.unverified_stock){
  await syncNow(true);if(s.pending().length||s.all('sale').some((x:any)=>x.provisional&&x.sync_status!=='rejected'))throw new ApiError('Hay ventas provisionales pendientes de enviar o validar. Resuélvelas antes de cerrar.',409);
  if(path==='/route/close'&&s.all('workspace').some((w:any)=>!w.cancelled&&w.body?.opening_id===s.catalog.opening_id&&!s.get('sale',w.body?.draft_id||'')&&(w.body?.payload?.ui?.agent||w.body?.payload?.ui?.customer||w.body?.payload?.items?.length)))throw new ApiError('Hay borradores de venta abiertos en esta terminal. Finalízalos o cancélalos antes de cerrar la ruta.',409);
 }
 if((path==='/route/close'||/\/cash-sessions\/[^/]+\/close$/.test(path))&&method==='POST'&&s.catalog?.reservation_id){
  await syncNow(true);if(s.pending().length)throw new ApiError('Hay ventas pendientes de sincronizar.',409);
  if(!grant)throw new ApiError('Conecta la terminal para cerrar.',409);await remote('/sync/route/release','POST',{sequence:s.meta('sequence')||0},grant);s.applyCatalog(await remote('/sync/catalog','GET',undefined,grant));
 }

 if(path==='/offline-route/prepare'&&method==='POST'){
  routeTransition=true;try{
  await syncNow(true);if(s.pending().length)throw new ApiError('Sincroniza las operaciones pendientes antes de preparar la ruta.',409);
  const grant=await SecureStore.getItemAsync(grantKey(user.id));if(!grant)throw new ApiError('Inicia sesión con conexión para preparar esta terminal.',409);
  const catalog=await remote<any>('/sync/route/prepare','POST',body,grant);s.applyCatalog(catalog);s.setMeta('route-'+user.id,catalog.route);await emit();return {handled:true,value:catalog.route};
  }finally{routeTransition=false;}
 }
 if(path==='/offline-route/release'&&method==='POST'){
  routeTransition=true;try{
  await syncNow(true);if(s.pending().length)throw new ApiError('Hay ventas pendientes. Conecta y sincroniza antes de finalizar el modo sin internet.',409);
  const grant=await SecureStore.getItemAsync(grantKey(user.id));if(!grant)throw new ApiError('Inicia sesión con conexión para sincronizar.',409);
  await remote('/sync/route/release','POST',{sequence:s.meta('sequence')||0},grant);
  const catalog=await remote<any>('/sync/catalog','GET',undefined,grant);s.applyCatalog(catalog);s.setMeta('route-'+user.id,catalog.route);await emit();return {handled:true,value:{ok:true}};
  }finally{routeTransition=false;}
 }
 if((s.catalog?.reservation_id||s.catalog?.unverified_stock)&&s.catalog.user.id===user.id){
  try{const value=s.request(user,path,method,body);if(value!==undefined){if(method!=='GET'){void emit();void syncNow();}return {handled:true,value};}}
  catch(e){if(e instanceof Error&&'status' in e)throw new ApiError(e.message,Number(e.status),`${method} ${path}`);throw e;}
 }

 if(path==='/route'&&method==='GET'){try{const token=await SecureStore.getItemAsync('pos-token')||'';const currentRoute=await remote<any>('/route','GET',undefined,token,5000);s.setMeta('route-'+user.id,currentRoute);return {handled:true,value:currentRoute};}catch(e){if(!(e instanceof ApiError)||e.status!==0)throw e;return {handled:true,value:route||null};}}
 const legacyClose=path.match(/^\/cash-sessions\/([^/]+)\/close$/);
 if(method==='POST'&&!s.catalog?.reservation_id&&legacyClose&&s.get('session',legacyClose[1])){const value=s.request(user,path,method,body);void emit();void syncNow();return {handled:true,value};}
 // New route commerce is always validated atomically on the server. Old queued events remain synchronizable.
 if(route||/^\/(products|customers|sales|cash-sessions|settings|platforms)/.test(path))return {handled:false};
 const sessionMatch=path.match(/^\/cash-sessions\/([^/?]+)/);if(sessionMatch&&!s.get('session',sessionMatch[1]))return {handled:false};
 if(path==='/sales'&&method==='POST'&&body&&typeof body==='object'&&'session_id' in body&&!s.get('session',String(body.session_id)))return {handled:false};
 let value;
 try{value=s.request(user,path,method,body);}catch(e){if(e instanceof Error && 'status' in e)throw new ApiError(e.message,Number(e.status),`${method} ${path}`);throw e;}
 if(value===undefined)return {handled:false};
 if(path==='/settings'&&method==='GET')value={...value,paper_width:(await printerConfig())?.width||58};
 if(method!=='GET'){void emit();void syncNow();}
 return {handled:true,value};
}
export async function syncNow(transition=false){
 if(routeTransition&&!transition)return;
 if(running){resyncRequested=true;return running;}
 running=(async()=>{
  const s=await store();lastError=null;
  try{
   await reconcileServer();
   for(const row of s.all('workspace').filter((r:any)=>r.dirty)){
    const grant=await SecureStore.getItemAsync(grantKey(row.actor_id));if(!grant)continue;
    try{if(row.cancelled){await remote('/sale-workspaces/'+row.id,'DELETE',undefined,await SecureStore.getItemAsync('pos-token')||'',5000);s.put('workspace',{...row,dirty:false});}else await flushWorkspace(s,{id:row.actor_id} as User,row,grant);}
    catch(e){if(e instanceof ApiError&&e.status>=400&&e.status<500){s.put('workspace',{...row,error:e.message});continue;}throw e;}
   }
   // Ordered across users on this physical device: customer -> cash -> sale -> close.
   // Keep every event until an explicit acknowledgement, including HTTP 401 and 409.
   for(const row of s.pending()){
    const grant=await SecureStore.getItemAsync(grantKey(row.actor_id));
    if(!grant){s.block(row.id,'Inicia sesión con el usuario que creó esta operación para sincronizarla.');break;}
    try{
     const result=await remote<any>('/sync/events','POST',{events:[row.event]},grant,10000);
     online=true;
     for(const ack of result.accepted||[])s.acknowledge(ack.event_id,ack);
     if(result.rejected){s.block(row.id,result.rejected.error);break;}
    }catch(e){
     if(e instanceof ApiError&&e.status===401){const profile=s.get('profile',row.actor_id);if(profile)s.profile({...profile,blocked:true});s.block(row.id,'Acceso revocado o vencido: inicia sesión nuevamente.');}
     throw e;
    }
   }
   const active=await restoreLocal();
   const profiles=active?[active,...s.profiles().filter((u:User)=>u.id!==active.id)]:s.profiles();
   for(const user of profiles){
    const grant=await SecureStore.getItemAsync(grantKey(user.id));if(!grant||s.get('profile',user.id)?.blocked)continue;
    try{const waiting=s.all('sale').filter((x:any)=>x.seller_id===user.id&&x.provisional&&x.sync_status!=='rejected'),statuses:any[]=[];for(let offset=0;offset<waiting.length;offset+=100){statuses.push(...await remote<any[]>('/sync/submissions?ids='+waiting.slice(offset,offset+100).map((x:any)=>x.id).join(','),'GET',undefined,grant,10000));}for(const status of statuses){const saved=s.get('sale',status.id);if(saved){if(status.sale)s.put('sale',{...status.sale,sync_status:'synced',provisional:false,local_request:saved.local_request});else s.put('sale',{...saved,sync_status:status.pending_state,pending_reason:status.pending_reason});}}const catalog=await remote<any>('/sync/catalog','GET',undefined,grant,10000);s.applyCatalog(catalog);online=true;break;}
    catch(e){if(e instanceof ApiError&&e.status===401){s.profile({...user,blocked:true});continue;}throw e;}
   }
  }catch(e){online=!(e instanceof ApiError&&e.status===0);lastError=e instanceof Error?e.message:'No se pudo sincronizar.';}
 })();
 void emit();
 try{await running;}finally{running=null;await emit();if(resyncRequested){resyncRequested=false;void syncNow();}}
}
export function subscribeSync(listener:(s:SyncStatus)=>void){listeners.add(listener);void emit();return ()=>{listeners.delete(listener);};}
export function startSync(){
 void syncNow();
 const timer=setInterval(()=>{if(AppState.currentState==='active')void syncNow();},30000);
 const app=AppState.addEventListener('change',state=>{if(state==='active')void syncNow();});
 const network=Network.addNetworkStateListener(state=>{online=!!state.isConnected;if(state.isConnected)void syncNow();else void emit();});
 return ()=>{clearInterval(timer);app.remove();network.remove();};
}
if(!TaskManager.isTaskDefined(TASK))TaskManager.defineTask(TASK,async()=>{await syncNow();return lastError?BackgroundTask.BackgroundTaskResult.Failed:BackgroundTask.BackgroundTaskResult.Success;});
export async function localDocument(path:string,width:58|80,action:'share'|'print'|'open'){
 const s=await store(),user=await restoreLocal();if(!user)throw new Error('Inicia sesión para consultar comprobantes.');
 const saved=path.startsWith('/sales/')?s.get('sale',path.split('/')[2]):null;const record=saved?.provisional&&(saved.seller_id===user.id||user.role==='admin')?saved:s.request(user,path,'GET');if(!record)throw new Error('Comprobante no encontrado en este dispositivo.');
 await outputLocalDocument(s,record,path.startsWith('/sales/')?'sale':'closure',width,action);
}

/** Only saved local receipts; requesting one never retries printing or creates a sale. */
export async function cachedPrintRecord(path:string):Promise<any|null>{
 const match=path.match(/^\/(sales|closures)\/([^/?]+)$/);if(!match)return null;
 const s=await store(),user=await restoreLocal();if(!user)return null;
 if(!s.get(match[1]==='sales'?'sale':'closure',match[2]))return null;
 const saved=s.get('sale',match[2]);if(saved?.provisional&&(saved.seller_id===user.id||user.role==='admin'))return saved;return s.request(user,path,'GET')||null;
}

export async function readDraftRequest(userId:string):Promise<Record<string,unknown>|null>{return (await store()).meta('pending-'+userId);}
export async function saveDraftRequest(userId:string,body:Record<string,unknown>|null){(await store()).setMeta('pending-'+userId,body);}

export async function cacheLegacySale(sale:any){const s=await store();s.put('sale',{...sale,sync_status:'synced',method:sale.payments?.[0]?.method,platform_name:sale.payments?.[0]?.platform_name});}

let autoPreparing:Promise<void>|null=null;
export async function autoPrepareSession(user:User,sessionId:string){
 if(autoPreparing)return autoPreparing;autoPreparing=(async()=>{const s=await store(),grant=await SecureStore.getItemAsync(grantKey(user.id));if(!grant)return;try{
  const c=s.catalog;
  // Old reserved queues must be acknowledged before releasing this terminal's legacy reservation.
  if(c?.reservation_id&&c.user.id===user.id){if(s.pending().length)return;await remote('/sync/route/release','POST',{sequence:s.meta('sequence')||0},grant);}
  const catalog=await remote<any>('/sync/catalog','GET',undefined,grant,10000);if(s.catalog?.version!==catalog.version){s.applyCatalog(catalog);s.setMeta('route-'+user.id,catalog.route||null);await emit();}
 }catch(e){if(e instanceof ApiError&&[0,409,403].includes(e.status))return;throw e;}})();try{await autoPreparing;}finally{autoPreparing=null;}
}
async function flushWorkspace(s:LocalStore,user:User,row:any,grant:string){
 const draft=s.get('route-draft',row.body.draft_id),catalog_version=draft?.catalog_version||(s.catalog?.unverified_stock?s.catalog.version:undefined);const value=await remote<any>('/sync/workspaces/'+row.id,'PUT',{...row.body,...(catalog_version?{catalog_version}:{})},grant);const current=s.get('workspace',row.id);if(current?.body?.revision===row.body.revision)s.put('workspace',{...current,dirty:false});return value;
}
