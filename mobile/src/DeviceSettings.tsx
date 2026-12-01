import React,{useEffect,useState} from 'react';
import {Text,View} from 'react-native';
import {Banner,Button,Card,Choice,Confirm,styles} from './ui';
import {offlineEnabled,onlineOnly,subscribeSync,syncNow,type SyncStatus} from './offline/runtime';
import {pairedPrinters,printerConfig,savePrinter,testPrinter,printerAvailable,receiverStatus,startReceiver,stopReceiver,useInternalPrinter,type ReceiverStatus,type Printer,type PrinterConfig} from './printing/printer';
import {api} from './api';
import type {Run} from '../App';
const initial:SyncStatus={pending:0,blocked:0,error:null,last_sync:null,catalog_ready:false,running:false,online:true};
/** Estado real de la cola local: solo muestra "sincronizado" cuando no queda nada pendiente ni hay error. */
export function syncSummary(status:SyncStatus):{text:string;tone:'green'|'orange'|'gray'|'red';icon:'check-circle'|'refresh-cw'|'alert-triangle'|'wifi-off'|'upload-cloud'}{
 if(status.blocked)return {text:`${status.blocked} por revisar`,tone:'orange',icon:'alert-triangle'};
 if(status.running)return {text:'Sincronizando…',tone:'gray',icon:'refresh-cw'};
 if(status.pending&&status.error)return {text:`${status.pending} sin enviar · revisar`,tone:'orange',icon:'alert-triangle'};
 if(!status.online)return {text:status.pending?`Sin conexión · ${status.pending} en el equipo`:'Sin conexión',tone:'gray',icon:'wifi-off'};
 if(status.pending)return {text:`${status.pending} pendientes de validar`,tone:'gray',icon:'upload-cloud'};
 return {text:onlineOnly?'Conectado · internet obligatorio':'Todo sincronizado',tone:'green',icon:'check-circle'};
}
export function useSyncStatus(){
 const [status,setStatus]=useState(initial);
 useEffect(()=>offlineEnabled?subscribeSync(setStatus):undefined,[]);
 return offlineEnabled?status:null;
}
export function DeviceSettings({run,busy}:{run:Run;busy:boolean}){
 const [status,setStatus]=useState(initial),[printers,setPrinters]=useState<Printer[]>([]),[selected,setSelected]=useState<PrinterConfig|null>(null),[width,setWidth]=useState('58'),[encoding,setEncoding]=useState('2');
 const [mode,setMode]=useState<'bluetooth'|'h10s'|'internal'>('bluetooth');
 const [receiver,setReceiver]=useState<ReceiverStatus>({active:false,internalAvailable:false,received:0,error:null});
 useEffect(()=>{if(!offlineEnabled)return;const off=subscribeSync(setStatus);void printerConfig().then(p=>{if(p){setSelected(p);setWidth(String(p.width));setEncoding(String(p.codePage));setMode(p.transport||'bluetooth');}});let mounted=true;const refresh=()=>{void receiverStatus().then(s=>{if(mounted)setReceiver(s);}).catch(()=>{});};refresh();const timer=setInterval(refresh,2000);return ()=>{mounted=false;off();clearInterval(timer);};},[]);
 if(!offlineEnabled)return null;
 const persist=async(p:Printer,w=width,e=encoding)=>{const config={...p,transport:mode,width:mode==='h10s'?58:Number(w) as 58|80,codePage:Number(e),charset:e==='0'?'IBM437':e==='16'?'windows-1252':'IBM850'} as PrinterConfig;await savePrinter(config);setSelected(config);};
 const selectedHere=selected&&(selected.transport||'bluetooth')===mode;
 return <>
  <Card>
   <Text style={styles.h2}>Datos de este dispositivo</Text>
   <Text style={styles.body}>Esta versión requiere conexión con el servidor para registrar ventas y realizar operaciones. Los borradores locales no son ventas. Las operaciones pendientes de versiones anteriores se conservan para recuperarlas.</Text>
   <Text style={styles.small}>Equipo: {status.device_id?'Registrado':'Preparando…'}</Text>
   <Text style={styles.body}>{status.pending} operaciones pendientes · {status.blocked} requieren revisión</Text>
   <Text style={styles.small}>Última descarga: {status.last_sync?new Date(status.last_sync).toLocaleString('es-CO'):'Sin descargar'}</Text>
   {!!status.error&&<Banner tone="orange" text={status.error}/>}
   {!!status.notice&&<Text style={styles.small}>{status.notice}</Text>}
   <Button title="Sincronizar ahora" icon="refresh-cw" loading={status.running} disabled={busy||status.running} onPress={()=>run(syncNow)}/>
   <Text style={styles.hint}>La sincronización automática se intenta cada 30 segundos con la app abierta, al recuperar conexión y en segundo plano cuando Android lo permite. No borres los datos de la app si hay operaciones pendientes.</Text>
  </Card>
  <Card>
   <Text style={styles.h2}>Impresión</Text>
   <Choice items={[{id:'bluetooth',name:'Impresora externa'},{id:'h10s',name:'Neotek por Bluetooth'},...(receiver.internalAvailable?[{id:'internal',name:'Integrada H10S'}]:[])]} value={mode} onChange={v=>{setMode(v as typeof mode);setPrinters([]);if(v==='internal')run(async()=>{await useInternalPrinter();setSelected(await printerConfig());setWidth('58');},'Impresora integrada seleccionada');}}/>
   <Text style={styles.body}>{mode==='h10s'?'Empareja el celular y la Neotek desde Ajustes de Bluetooth. En la Neotek activa «Recibir tickets» y mantenla con Venta POS abierta. Selecciona la H10S aquí.':mode==='internal'?'Imprime el comprobante en la térmica integrada de esta H10S.':'Empareja la impresora desde Ajustes de Android y selecciónala aquí. Esta conexión utiliza Bluetooth Classic con ESC/POS.'}</Text>
   {!printerAvailable&&<Banner tone="orange" text="Instala el APK propio para habilitar Bluetooth. Expo Go no incluye este módulo."/>}
   {mode!=='internal'&&<Button title="Ver equipos emparejados" icon="bluetooth" variant="secondary" disabled={busy||!printerAvailable} onPress={()=>run(async()=>{const list=await pairedPrinters();setPrinters(list);if(!list.length)throw new Error('No hay equipos emparejados. Abre Ajustes de Bluetooth de Android y empareja los equipos.');})}/>}
   {printers.map(p=><Button key={p.address} title={`${p.name} · ${p.address}`} variant={selected?.address===p.address?'primary':'outline'} disabled={busy} onPress={()=>run(()=>persist(p),'Impresora seleccionada')}/>)}
   {!!selectedHere&&<Text style={styles.body}>Seleccionada: {selected!.name}</Text>}
   {mode==='bluetooth'?<>
   <Text style={styles.label}>Papel</Text>
   <Choice items={[{id:'58',name:'58 mm'},{id:'80',name:'80 mm'}]} value={width} onChange={w=>{setWidth(w);if(selectedHere)run(()=>persist(selected!,w));}}/>
   <Text style={styles.label}>Tabla de caracteres de la impresora</Text>
   <Choice items={[{id:'2',name:'PC850'},{id:'0',name:'PC437'},{id:'16',name:'Windows 1252'}]} value={encoding} onChange={e=>{setEncoding(e);if(selectedHere)run(()=>persist(selected!,width,e));}}/>
   <Text style={styles.hint}>Verifica acentos y ñ con el autotest de tu impresora.</Text>
   </>:<Text style={styles.hint}>Papel de 58 mm. Ambos equipos deben tener esta versión de Venta POS.</Text>}
   <Button title="Imprimir prueba" icon="printer" disabled={busy||!selectedHere||!printerAvailable} onPress={()=>run(testPrinter,'Prueba enviada a la impresora')}/>
  </Card>
  {receiver.internalAvailable&&<Card>
   <Text style={styles.h2}>Recibir tickets por Bluetooth</Text>
   <Text style={styles.body}>Usa esta Neotek como impresora del celular. Empareja primero los dos equipos en Ajustes de Bluetooth. No necesitas Wi-Fi ni internet.</Text>
   <Banner tone={receiver.active?'green':'gray'} text={receiver.active?`Recibiendo tickets · ${receiver.received} enviados a la impresora`:'Recepción detenida'}/>
   {!!receiver.error&&<Banner tone="orange" text={receiver.error}/>}
   <Button title={receiver.active?'Detener recepción':'Activar recepción'} icon="bluetooth" disabled={busy} onPress={()=>run(async()=>{setReceiver(receiver.active?await stopReceiver():await startReceiver());})}/>
   <Text style={styles.hint}>Mantén Venta POS abierta. La pantalla permanecerá encendida mientras recibes tickets. Al salir de la app o bloquear el equipo se detiene la recepción; vuelve a activarla al regresar.</Text>
  </Card>}
 </>;
}
export function CloudDevices({run,busy}:{run:Run;busy:boolean}){
 const [devices,setDevices]=useState<any[]|null>(null),[issues,setIssues]=useState<any>(null),[revoke,setRevoke]=useState<string|null>(null);
 const load=async()=>{const [d,i]=await Promise.all([api<any[]>('/devices'),api<any>('/sync-issues')]);setDevices(d);setIssues(i);};
 return <Card>
  <Text style={styles.h2}>Dispositivos y conciliación</Text>
  <Text style={styles.body}>Consulta los equipos registrados, su última comunicación y las diferencias de inventario de ventas antiguas pendientes de recuperación.</Text>
  <Button title="Consultar dispositivos" variant="secondary" disabled={busy} onPress={()=>run(load)}/>
  {devices?.map(d=><View key={`${d.id}-${d.user_id}`} style={{gap:6}}><Text style={styles.body}>{d.name} · {d.username} · {d.revoked?'Revocado':'Autorizado'}</Text><Text style={styles.small}>Última conexión: {d.last_seen_at||'Sin sincronizar'}</Text>{!d.revoked&&<Button title="Revocar dispositivo" variant="outline" danger disabled={busy} onPress={()=>setRevoke(d.id)}/>}</View>)}
  {issues?.stock_debts?.map((d:any)=><Banner key={d.product_id} tone="orange" text={`${d.name}: faltante de ${d.quantity_milli/1000}. Recuenta y ajusta existencias en Catálogo.`}/>)}
  {issues?.issues?.slice(0,20).map((i:any)=><Text key={i.id} style={styles.small}>{i.detail.message}</Text>)}
  <Confirm visible={!!revoke} title="¿Revocar este dispositivo?" message="Su acceso a la nube se bloqueará. Si está sin conexión, conocerá el bloqueo al volver a comunicarse. Sus ventas locales no se borran." confirmText="Revocar" danger busy={busy} onCancel={()=>setRevoke(null)} onConfirm={()=>run(async()=>{await api(`/devices/${revoke}/revoke`,'POST',{});setRevoke(null);await load();})}/>
 </Card>;
}
