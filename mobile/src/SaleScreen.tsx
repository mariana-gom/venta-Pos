import {customerTypeLabel,catalogPrice} from '../../server/src/customer-pricing';
import {SaleWorkspaceContext,useDraftField} from './SaleWorkspace';
import {offlineEnabled,onlineOnly} from './offline/runtime';
import {useSyncStatus} from './DeviceSettings';
import {SearchSelect} from './SearchSelect';
import React, {Fragment,useContext,useEffect, useMemo, useRef, useState} from 'react';
import {ScrollView,Platform, Pressable, Text, View, TextInput, Switch} from 'react-native';
import {Feather} from '@expo/vector-icons';
import * as Crypto from 'expo-crypto';
import {api, ApiError, documentAction, readPending, savePending} from './api';
import {Badge, Banner, Button, Card, Choice, Confirm, Empty, Field, FooterBar, IconButton,InfoRow, Loading, Page, SearchBar, Segmented, Sheet, Stepper, colors, cop, fitSize, lineSubtotal, moneyToCents, normalizeSearch, parseQuantity, quantityForApi, quantityLabel, quantityText, receiptNumber, saleNumber, styles, unitLabel, useBack,useKeyboardVisible} from './ui';
import type {Agent, CashSession, Product, Customer, Platform as PayPlatform, CartLine, Sale} from './types';
import {enableScanner,onBarcode} from './scanner';
import type {Run} from '../App';
type Props = {route?:{id:string;name:string}|null;userId: string; active: boolean; session?: CashSession; products: Product[]; customers: Customer[]; platforms: PayPlatform[]; paperWidth: 58 | 80; refresh: () => Promise<void>; run: Run; busy: boolean; onViewSale: (sale: Sale) => void; onOpenCash: () => void; onFlowChange?: (paying: boolean) => void};
type SaleView = 'catalog' | 'cart' | 'pay';
const KG_PRESETS = ['0,25', '0,5', '1', '1,5', '2', '3'];
const UNIT_PRESETS = ['1', '2', '3', '6', '12', '24'];
const PAGE = 30;

export function SaleScreen({route,userId, active, session, products:rawProducts, customers:allCustomers, platforms, paperWidth, refresh, run, busy, onViewSale, onOpenCash, onFlowChange}: Props) {
  const customers=allCustomers.filter(c=>(c as any).route_id===route?.id||(c as any).routes?.some((r:any)=>r.id===route?.id));
  const workspace=useContext(SaleWorkspaceContext);
  const pendingKey=workspace?userId+'-sale-'+workspace.id:userId;
  const keyboard=useKeyboardVisible(),scroll=useRef<React.ComponentRef<typeof ScrollView>>(null);
  const sync=useSyncStatus();
  const offlineReady=!onlineOnly&&!!sync?.offline_ready,localFirst=!onlineOnly&&!!sync?.local_first_ready;
  const [cart, setCart] = useDraftField<CartLine[]>('cart',[]), [query, setQuery] = useDraftField('query',''), [limit, setLimit] = useDraftField('limit',PAGE), [view, setView] = useDraftField<SaleView>('view','catalog');
  const [customer, setCustomer] = useDraftField('customer',''), [pickCustomer, setPickCustomer] = useState(false), [customerSearch, setCustomerSearch] = useDraftField('customerSearch',''), [newCustomer, setNewCustomer] = useState(false), [name, setName] = useDraftField('name',''), [city, setCity] = useDraftField('city','');
  const [draft,setDraft]=useDraftField<any>('draft',null),[hasInitial,setHasInitial]=useDraftField('hasInitial',false),[reference,setReference]=useDraftField('reference',''),[mixed,setMixed]=useDraftField<{method:string;amount:string;reference:string}[]>('mixed',[{method:'cash',amount:'',reference:''}]),[referenceErrors,setReferenceErrors]=useState<string[]>([]),[checkedRefs,setCheckedRefs]=useState('');
  const [priorAmount,setPriorAmount]=useDraftField('priorAmount',''),[priorMethod,setPriorMethod]=useDraftField('priorMethod','cash'),[priorReference,setPriorReference]=useDraftField('priorReference',''),[priorEnabled,setPriorEnabled]=useDraftField('priorEnabled',false),[priorDebt,setPriorDebt]=useDraftField('priorDebt',0);
  // Atajos de venta rápida (opcionales: si fallan, la venta sigue igual).
  const [suggest,setSuggest]=useState<{frequent:string[];recent_customers:string[];last_order:{created_at:string;items:{product_id:string;name:string;unit:string;quantity_milli:number}[]}|null}>({frequent:[],recent_customers:[],last_order:null});
  const [agents,setAgents]=useState<Agent[]>([]),[agent,setAgent]=useDraftField('agent',''),[newType,setNewType]=useDraftField('newType','normal');
  useEffect(()=>{if(active)run(async()=>setAgents(await api<Agent[]>('/agents')));},[active,userId]);
  const customerType=customers.find(c=>c.id===customer)?.customer_type||'normal';
  useEffect(()=>{if(!active)return;let live=true;api<typeof suggest>('/sale-suggestions'+(customer?'?customer_id='+encodeURIComponent(customer):'')).then(r=>{if(live)setSuggest(r);}).catch(()=>undefined);return ()=>{live=false;};},[active,customer]);
  const products=useMemo(()=>rawProducts.filter(p=>p.active&&(localFirst||p.stock_milli!==null&&p.stock_milli>0)).map(p=>({...p,price_cents:draft?(draft.prices[p.id]?.price_cents||0):catalogPrice(p,customerType)||0})),[rawProducts,customerType,draft,localFirst]);
  const [editing, setEditing] = useState<Product | null>(null), [qtyText, setQtyText] = useDraftField('qtyText','');
  const [pay, setPay] = useDraftField('pay',''), [received, setReceived] = useDraftField('received','');
  const [ready, setReady] = useState(false), [pending, setPending] = useState<Record<string, unknown> | null>(null), [done, setDone] = useState<{sale: Sale; change: number | null} | null>(null);
  // Bloqueo síncrono: un doble toque no alcanza a crear dos ventas aunque React aún no haya deshabilitado el botón.
  const confirming = useRef(false),startingDraft=useRef(false);
  const [scanMessage,setScanMessage]=useState(''),[priceMessage,setPriceMessage]=useState('');
  useEffect(()=>{void enableScanner(active).catch(e=>setScanMessage(e.message));return ()=>{void enableScanner(false).catch(()=>{});};},[active]);
  useEffect(()=>{const subscription=onBarcode(code=>{if(!active)return;if(editing||pickCustomer||view==='pay'||done||pending){setScanMessage('Confirma o cierra el formulario actual antes de escanear el siguiente producto.');return;}const p=products.find(p=>p.active&&p.codes?.some(c=>c.code.toLowerCase()===code.trim().toLowerCase()));if(p){setScanMessage('');setView('catalog');openQuantity(p);}else{setQuery(code);setScanMessage(`No hay un producto con el código ${code}.`);}});return ()=>subscription?.remove();},[active,editing,pickCustomer,view,done,pending,products,cart,agent,customer]);
  const searchInput=useRef<React.ComponentRef<typeof TextInput>>(null);
  const [credit,setCredit]=useDraftField('credit',false),[clearCart,setClearCart]=useState(false);
  useEffect(()=>{if(active&&view==='catalog'&&!editing&&!pickCustomer&&!done){const timer=setTimeout(()=>Platform.OS==='web'?(searchInput.current as unknown as HTMLInputElement)?.focus({preventScroll:true}):searchInput.current?.focus(),350);return ()=>clearTimeout(timer);}},[active,view,editing,pickCustomer,done]);
  useEffect(() => { run(async () => { setPending(await readPending(pendingKey)); setReady(true); }); }, [userId]);
  // Al actualizar el catálogo, el carrito toma precios y existencias vigentes (la API rechaza precios desactualizados).
  useEffect(() => { setCart(lines => lines.map(l => ({...l, product: products.find(p => p.id === l.product.id) || l.product}))); }, [products]);
  // En web, advertir antes de cerrar o recargar con una venta sin terminar.
  useEffect(() => {
    if (Platform.OS !== 'web' || cart.length === 0) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn);
  }, [cart.length]);
  useBack(active && view !== 'catalog' && !done, () => setView('catalog'));
  // Durante el cobro la navegación inferior se oculta; Atrás y "Seguir agregando" vuelven a la venta sin perder nada.
  useEffect(() => { if(active)onFlowChange?.(view === 'pay' && !done && !pending && !!session); }, [active,view, done, pending, session]);

  const selectedCustomer = customers.find(c => c.id === customer);
  const lines = cart.map(l => {
    const milli = parseQuantity(l.quantity, l.product.unit);
    const groupTotal=cart.filter(c=>l.product.group_id?c.product.group_id===l.product.group_id:c.product.id===l.product.id).reduce((n,c)=>n+(parseQuantity(c.quantity,c.product.unit)||0),0);
    const short = !localFirst && milli !== null && l.product.stock_milli !== null && groupTotal+(workspace?.otherCommitted[l.product.group_id||l.product.id]||0) > l.product.stock_milli;
    return {...l, milli, short:short||l.product.price_cents<=0||!products.some(p=>p.id===l.product.id), subtotal: milli ? lineSubtotal(l.product.price_cents, milli) : 0};
  });
  const total = lines.reduce((sum, l) => sum + l.subtotal, 0);
  const linesOk = lines.length > 0 && lines.every(l => l.milli !== null && !l.short);
  const method = pay==='mixed'?'mixed':pay === 'credit'?'credit':pay === 'cash' ? 'cash' : pay ? 'electronic' : '';
  const receivedCents = received.trim() ? moneyToCents(received) : null;
  const receivedError = method === 'cash' && received.trim() ? (receivedCents === null ? 'Escribe un valor válido, por ejemplo 50.000' : receivedCents < total+(priorEnabled&&priorMethod==='cash'?(moneyToCents(priorAmount)||0):0) ? `Faltan ${cop(total+(priorEnabled&&priorMethod==='cash'?(moneyToCents(priorAmount)||0):0) - receivedCents)}` : null) : null;
  const mixedEntered=mixed.reduce((n,p)=>n+(moneyToCents(p.amount)||0),0);
  const initialCents=hasInitial?mixedEntered:0;
  const usesPaymentLines=method==='mixed'||(method==='credit'&&hasInitial);
  const paymentLinesValid=mixed.length>0&&mixed.length<=20&&mixed.every(p=>(moneyToCents(p.amount)||0)>0&&(p.method==='cash'||platforms.some(x=>x.id===p.method&&x.active)));
  const saleRefs=usesPaymentLines?mixed.filter(p=>p.method!=='cash').map(p=>({platform_id:p.method,reference:p.reference})):method==='electronic'?[{platform_id:pay,reference}]:[];
  const refs=[...saleRefs,...(priorEnabled&&priorMethod!=='cash'?[{platform_id:priorMethod,reference:priorReference}]:[])];
  const priorCents=priorEnabled?moneyToCents(priorAmount):0;
  const refsKey=JSON.stringify(refs);
  useEffect(()=>{if(localFirst){const keys=refs.map(p=>p.platform_id+'/'+p.reference.normalize('NFKC').replace(/\s/g,'').toUpperCase());setReferenceErrors(new Set(keys).size<keys.length?['Hay referencias repetidas en las líneas de pago.']:[]);setCheckedRefs(refsKey);return;}if(offlineReady&&refs.length){setReferenceErrors(['Finaliza el modo sin internet para verificar pagos electrónicos.']);setCheckedRefs(refsKey);return;}if(!refs.length){setReferenceErrors([]);setCheckedRefs(refsKey);return;}let live=true;const timer=setTimeout(()=>{Promise.all(refs.map(async p=>{if(!p.reference.trim())return 'Ingresa la referencia de cada pago electrónico.';const r=await api<{duplicate:boolean}>('/payment-reference?'+new URLSearchParams(p));return r.duplicate?'Referencia ya registrada para este medio.':'';})).then(raw=>{const errors:string[]=raw;if(live){const keys=refs.map(p=>p.platform_id+'/'+p.reference.normalize('NFKC').replace(/\s/g,'').toUpperCase());if(new Set(keys).size<keys.length)errors.push('Hay referencias repetidas en las líneas de pago.');setReferenceErrors(errors.filter(Boolean));setCheckedRefs(refsKey);}}).catch(()=>{if(live){setReferenceErrors(['No se pudo verificar la referencia. Revisa la conexión.']);setCheckedRefs(refsKey);}});return ()=>{live=false;};},250);return ()=>{live=false;clearTimeout(timer);};},[refsKey,offlineReady,localFirst]);
  const referencesOk=(!offlineReady||!refs.length)&&(!refs.length||(refs.every(p=>p.reference.trim())&&checkedRefs===refsKey&&!referenceErrors.length));

  const valid = (!priorEnabled||(priorCents!==null&&priorCents>0&&priorCents<=priorDebt&&!offlineReady&&!localFirst)) && (!offlineReady||method==='cash'||(method==='credit'&&(!hasInitial||mixed.every(p=>p.method==='cash')))) && !!draft && referencesOk && (method!=='mixed'||(mixedEntered===total&&paymentLinesValid)) && (method!=='credit'||(initialCents!==null&&initialCents>=0&&initialCents<=total&&(!hasInitial||(initialCents>0&&paymentLinesValid)))) && !!route && !!agent && !!session && !!customer && linesOk && !!method && (method==='credit'||!receivedError);
  const inCart = (id: string) => lines.find(l => l.product.id === id);

  const visible = useMemo(() => {
    const q = normalizeSearch(query);
    if(!q||!draft||!agent||!customer)return [];
    const exact=products.filter(p=>p.active&&p.codes?.some(c=>normalizeSearch(c.code)===q));if(exact.length)return exact;
    return products.filter(p => p.active && (normalizeSearch(p.name).includes(q)||p.codes?.some(c=>normalizeSearch(c.code).includes(q))));
  }, [products, query,agent,customer]);
  const customerMatches = useMemo(() => {
    const q = normalizeSearch(customerSearch);
    return customers.filter(c => (c.route_id===route?.id||c.routes?.some(r=>r.id===route?.id))&&(!q || normalizeSearch(c.name).includes(q) || normalizeSearch(c.city).includes(q))).slice(0, 40);
  }, [customers, customerSearch,route?.id]);

  function setLine(product: Product, quantity: string) {
    setCart(c => c.some(l => l.product.id === product.id) ? c.map(l => l.product.id === product.id ? {...l, quantity} : l) : [...c, {product, quantity}]);
  }
  const remove = (id: string) => setCart(c => c.filter(l => l.product.id !== id));
  function step(line: CartLine, direction: 1 | -1) {
    const unit = line.product.unit, delta = unit === 'kg' ? 250 : 1000;
    const current = parseQuantity(line.quantity, unit) || 0;
    setLine(line.product, quantityText(Math.max(delta, current + direction * delta)));
  }
  function quickAdd(product:Product){openQuantity(product);}
  function scan(){const code=query.trim().toLowerCase();const p=products.find(p=>p.active&&p.codes?.some(c=>c.code.toLowerCase()===code));if(p)openQuantity(p);}
  function openQuantity(product: Product) {
    if(!agent||!customer){setScanMessage('Selecciona primero vendedor y cliente.');return;}if(product.price_cents<=0){setScanMessage('Falta configurar el precio mayorista del producto.');return;}
    setEditing(product); setQtyText(product.unit === 'unit' ? '1' : '');
  }
  const editMilli = editing ? parseQuantity(qtyText, editing.unit) : null;
  const editShort = !localFirst && editing && editMilli !== null && editing.stock_milli !== null && editMilli+(workspace?.otherCommitted[editing.group_id||editing.id]||0) + cart.filter(l=>editing.group_id?l.product.group_id===editing.group_id:l.product.id===editing.id).reduce((n,l)=>n+(parseQuantity(l.quantity,l.product.unit)||0),0)> editing.stock_milli;
  function saveQuantity() { if (editing && editMilli !== null && !editShort) { setLine(editing, quantityText(editMilli+(inCart(editing.id)?.milli||0))); setEditing(null);setQuery(''); } }

  /** Carga el último pedido del cliente con los precios vigentes de hoy; omite lo que no está disponible. Las cantidades quedan editables. */
  function repeatLastOrder(){
    const order=suggest.last_order;if(!order)return;const skipped:string[]=[];
    setCart(current=>{const next=[...current];for(const item of order.items){const product=products.find(p=>p.id===item.product_id);if(!product||product.price_cents<=0||(!localFirst&&product.stock_milli===0)){skipped.push(item.name);continue;}if(!next.some(l=>l.product.id===product.id))next.push({product,quantity:quantityText(item.quantity_milli)});}return next;});
    setScanMessage(skipped.length?`No disponibles hoy: ${[...new Set(skipped)].join(', ')}.`:'');setView('cart');
  }
  /** Trae precios y productos vigentes sin cancelar la venta: conserva cliente, vendedor y carrito, y avisa qué cambió. */
  async function refreshPrices(){
    await refresh();
    if(!draft||offlineReady||localFirst){setPriceMessage('Catálogo actualizado.');return;}
    const next=await api<any>(`/sale-drafts/${draft.id}/refresh`,'POST',{});
    const changes=cart.map(l=>{const before=draft.prices[l.product.id]?.price_cents,after=next.prices[l.product.id]?.price_cents;return after===undefined?`${l.product.name}: ya no está disponible`:before!==after?`${l.product.name}: ${cop(before||0)} → ${cop(after)}`:'';}).filter(Boolean);
    setDraft(next);
    setPriceMessage(changes.length?`Precios actualizados. ${changes.join(' · ')}`:'Precios y productos al día. Tu venta no cambió.');
  }
  async function chooseCustomer(id:string){if(startingDraft.current)return;if(draft)throw new Error('El cliente está fijo. Inicia una venta nueva para cambiarlo.');startingDraft.current=true;try{const d=await api<any>('/sale-drafts','POST',{customer_id:id,agent_id:agent,request_key:Crypto.randomUUID()});setDraft(d);setCustomer(id);if(!offlineReady&&!localFirst){const account=await api<any>('/accounts/'+id);setPriorDebt(account.balance_cents||0);}else setPriorDebt((customers.find(c=>c.id===id) as any)?.balance_cents||0);setPickCustomer(false);}finally{startingDraft.current=false;}}
  function reset() {if(workspace){run(workspace.cancel);return;}setPriorEnabled(false);setPriorAmount('');setPriorReference('');setPriorDebt(0);setDraft(null);setHasInitial(false);setReference('');setMixed([{method:'cash',amount:'',reference:''}]);setCredit(false);setCart([]); setPay(''); setReceived(''); setView('catalog'); setQuery(''); setCustomer(''); setLimit(PAGE); }
  async function confirm() {
    if (confirming.current) return;
    if (!valid && !pending) throw new Error('Completa el cliente, las cantidades y el método de pago antes de confirmar.');
    confirming.current = true;
    try {
      await workspace?.beforeConfirm();
      const body = pending || {workspace_id:workspace?.id,prior_debt_payment:priorEnabled?{amount:String((priorCents||0)/100),method:priorMethod==='cash'?'cash':'electronic',platform_id:priorMethod==='cash'?undefined:priorMethod,reference:priorMethod==='cash'?undefined:priorReference}:undefined,draft_id:draft.id,agent_id:agent,cash_received:!credit&&method==='cash'&&receivedCents!==null?String(receivedCents/100):undefined,credit:method==='credit',initial_payment:method==='credit'&&hasInitial?String((initialCents||0)/100):undefined,reference:method==='electronic'?reference:undefined,payments:usesPaymentLines?mixed.map(p=>({method:p.method==='cash'?'cash':'electronic',platform_id:p.method==='cash'?null:p.method,reference:p.method==='cash'?undefined:p.reference,amount:String((moneyToCents(p.amount)||0)/100)})):undefined,session_id: session!.id, customer_id: customer, items: lines.map(l => ({product_id: l.product.id, quantity: quantityForApi(l.milli!), expected_price_cents: l.product.price_cents})), method, platform_id: method === 'electronic' ? pay : null, request_key: draft.id};
      // La referencia se guarda antes de enviar: si se cae la conexión, el reintento no duplica la venta.
      await savePending(pendingKey, body); setPending(body);
      let sale: Sale;
      try { sale = await api<Sale>('/sales', 'POST', body); }
      catch (e) {
        if (e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 408 && e.status !== 429) { await savePending(pendingKey, null); setPending(null); if (e.status === 409) void refresh().catch(() => undefined); }
        throw e;
      }
      await savePending(pendingKey, null); setPending(null);
      setDone({sale, change: method === 'cash' && receivedCents !== null ? (sale.snapshot.cash_change_cents??receivedCents - sale.total_cents) : null});
      if(workspace){await workspace.complete(sale);await refresh();return;}
      reset(); await refresh();
    } finally { confirming.current = false; }
  }

  if (!ready) return <Page><Loading text="Recuperando ventas pendientes…"/></Page>;

  if(onlineOnly&&sync?.online===false)return <Page><Banner title="Conexión a internet obligatoria" text="Conecta la terminal para continuar. Los borradores y las ventas anteriores se conservan; no se crearán ventas provisionales nuevas."/><Button title="Comprobar conexión" onPress={()=>run(refresh)}/></Page>;

  // ── Venta registrada
  if (done) {
    const {sale, change} = done, p = sale.payments?.[0];
    const local = sale.sync_status === 'pending';
    return <Page testID="sale-done">
      <View style={{alignItems: 'center', gap: 6, paddingTop: 8}}>
        <View style={{width: 60, height: 60, borderRadius: 30, backgroundColor: colors.greenSoft, alignItems: 'center', justifyContent: 'center'}}><Feather name="check" size={32} color={colors.greenDark}/></View>
        <Text accessibilityRole="header" style={styles.title}>Venta registrada</Text>
        <Text style={[styles.muted, {textAlign: 'center'}]}>Venta {saleNumber(sale)} · {sale.snapshot.customer_name}</Text>
      </View>
      <Card style={{gap: 8}}>
        <View style={styles.row}><Text style={styles.body}>Total</Text><Text testID="done-total" style={[styles.metric, {fontSize: fitSize(cop(sale.total_cents), 28, 10)}]}>{cop(sale.total_cents)}</Text></View>
        <View style={styles.row}><Text style={styles.body}>Pago</Text><Badge text={sale.snapshot.credit ? 'Crédito' : p?.method === 'cash' ? 'Efectivo' : p?.platform_name || 'Electrónico'} tone="gray"/></View>
        {sale.snapshot.credit && <View style={styles.row}><Text style={styles.body}>{sale.state}</Text><Text style={[styles.money, {fontSize: 16}]}>Saldo {cop(sale.balance_cents || 0)}</Text></View>}
        {change !== null && change > 0 && <View style={[styles.row, {backgroundColor: colors.yellowSoft, borderRadius: 10, padding: 10}]}><Text style={[styles.h2, {fontSize: 16}]}>Cambio a entregar</Text><Text style={[styles.metric, {fontSize: 22}]}>{cop(change)}</Text></View>}
      </Card>
      <View style={{gap: 6}}>
        <StatusRow ok text={local ? 'Guardada en este equipo' : 'Guardada en el servidor'}/>
        {local && <StatusRow text="Pendiente de sincronizar: se enviará automáticamente al haber conexión"/>}
      </View>
      {sale.pdf_message && <Banner tone="orange" text={sale.pdf_message}/>}
      <View style={{gap: 10}}>
        <View style={[styles.wrap, {gap: 10}]}>
          <Button title="Ver comprobante" icon="file-text" variant="outline" style={{flexGrow: 1, minWidth: 180}} onPress={() => { setDone(null); onViewSale(sale); }} testID="sale-view-receipt"/>
          <Button title="Compartir" icon="share-2" variant="outline" style={{flexGrow: 1, minWidth: 120}} disabled={busy} onPress={() => run(() => documentAction(`/sales/${sale.id}`, paperWidth, 'share',sale))}/>
        </View>
        <Text style={[styles.small, {textAlign: 'center'}]}>Si la impresora falla, reimprime desde aquí o desde Historial. No registres la venta otra vez.</Text>
        <Button title="Nueva venta" icon="plus" variant="secondary" size="lg" onPress={() => setDone(null)} testID="sale-new"/>
      </View>
    </Page>;
  }

  // ── Venta cuya confirmación quedó en el aire (sin conexión): solo se puede reintentar con la misma referencia.
  if (pending) return <Page>
    <Banner tone="orange" title="Hay una venta sin confirmar" text="Se perdió la conexión mientras se guardaba. No la registres otra vez: toca Reintentar y el sistema confirma o recupera la misma venta, sin duplicarla."/>
    <Card><Text style={styles.small}>Venta conservada para reintentar sin duplicar cobros.</Text><Button title="Reintentar confirmación" icon="refresh-cw" size="lg" loading={busy} onPress={() => run(confirm, 'Venta confirmada')}/></Card>
  </Page>;

  if(!route)return <Page><Banner text="El administrador debe asignarte una ruta para vender."/></Page>;
  if (!session) return <Page><Empty icon="lock" title="Tu caja está cerrada" text="Para registrar ventas, primero abre tu caja con el dinero base. Las ventas anteriores siguen en el historial." action="Abrir mi caja" onAction={onOpenCash}/></Page>;

  const footer = view === 'pay'
    ? <FooterBar>
        <View style={{flex: 1, minWidth: 0}}><Text style={styles.small}>{cart.length} {cart.length === 1 ? 'producto' : 'productos'} · total</Text><Text numberOfLines={1} style={[styles.metric, {color: colors.ink, fontSize: fitSize(cop(total), 22, 9)}]}>{cop(total)}</Text></View>
        <Button title="Confirmar venta" icon="check" size="lg" style={{flexShrink: 1, paddingHorizontal: 16}} loading={busy} disabled={!valid} onPress={() => run(confirm, 'Venta registrada')} testID="confirm-sale"/>
      </FooterBar>
    : <FooterBar>
        <Pressable accessibilityRole="button" accessibilityLabel="Ver productos de la venta" onPress={() => setView('cart')} style={{flex: 1, minWidth: 0}}>
          <Text style={styles.small}>{cart.length === 0 ? 'Sin productos' : `${cart.length} ${cart.length === 1 ? 'producto' : 'productos'} · ver venta`}</Text>
          <Text testID="sale-total" numberOfLines={1} style={[styles.metric, {color: colors.ink, fontSize: fitSize(cop(total), 22, 9)}]}>{cop(total)}</Text>
        </Pressable>
        <Button title="Cobrar" icon="arrow-right" size="lg" style={{flexShrink: 1, paddingHorizontal: 20}} disabled={!agent||!customer||!linesOk} onPress={() => setView('pay')} testID="checkout"/>
      </FooterBar>;

  const customerCard = <Pressable accessibilityRole="button" accessibilityLabel={selectedCustomer ? `Cliente ${selectedCustomer.name}, fijo` : 'Seleccionar cliente'} disabled={!!draft} onPress={() => { setPickCustomer(true); setCustomerSearch(''); setNewCustomer(false); }} testID="customer-picker"
    style={({pressed}) => [{flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 12, borderRadius: 12, backgroundColor: colors.white, borderWidth: 1, borderColor: selectedCustomer ? colors.line : colors.lineStrong, borderStyle: selectedCustomer ? 'solid' : 'dashed'}, pressed && {backgroundColor: colors.subtle}]}>
    <Feather name="user" size={18} color={selectedCustomer ? colors.ink : colors.muted}/>
    <View style={{flex: 1, minWidth: 0}}>
      {selectedCustomer ? <Text numberOfLines={1} style={[styles.body, {color: colors.ink, fontWeight: '700'}]}>{selectedCustomer.name}<Text style={[styles.small, {fontWeight: '400'}]}> · {selectedCustomer.city}</Text></Text>
        : <Text style={[styles.body, {color: colors.text}]}>Cliente <Text style={styles.small}>· obligatorio</Text></Text>}
    </View>
    <Text style={styles.link}>{selectedCustomer ? 'Fijo' : 'Elegir'}</Text>
  </Pressable>;

  return <>
    <Page scrollRef={scroll} footer={keyboard&&view==='catalog'?undefined:footer} testID="sale-screen">
      {draft&&!keyboard&&<Button title="Cancelar venta e iniciar otra" variant="ghost" onPress={()=>setClearCart(true)}/>}
      {!!scanMessage&&<Banner tone="orange" text={scanMessage} onClose={()=>setScanMessage('')}/>}
      {!!priceMessage&&<Banner tone="green" text={priceMessage} onClose={()=>setPriceMessage('')}/>}
      {!!draft&&view!=='pay'&&!keyboard&&<Button title="Actualizar precios y productos" icon="refresh-cw" size="sm" variant="secondary" disabled={busy} onPress={()=>run(refreshPrices)} testID="refresh-prices"/>}
      {view === 'pay' ? <>
        <Pressable accessibilityRole="button" onPress={() => setView('catalog')} style={[styles.row, {justifyContent: 'flex-start', gap: 6, minHeight: 44}]} hitSlop={8}><Feather name="arrow-left" size={18} color={colors.accentDark}/><Text style={styles.link}>Seguir agregando productos</Text></Pressable>
        <View style={{gap: 2}}><Text style={styles.small}>Total a cobrar</Text><Text accessibilityRole="header" testID="pay-total" numberOfLines={1} style={[styles.metric, {fontSize: fitSize(cop(total), 32, 10)}]}>{cop(total)}</Text></View>
        {customerCard}

        {!customer && <View style={[styles.fieldErrorRow, {marginTop: -6}]}><Feather name="info" size={14} color={colors.orange}/><Text style={[styles.small, {color: colors.orange, flex: 1}]}>Elige el cliente para poder confirmar.</Text></View>}
        <Card>
          <View style={styles.row}><Text style={styles.sectionTitle}>Productos</Text><View style={[styles.row,{gap:16}]}><Pressable accessibilityRole="button" disabled={busy} onPress={() => run(refreshPrices)} hitSlop={12} testID="refresh-prices-pay"><Text style={styles.link}>Actualizar precios</Text></Pressable><Pressable accessibilityRole="button" onPress={() => setView('cart')} hitSlop={12}><Text style={styles.link}>Editar</Text></Pressable></View></View>
          {lines.map(l => <View key={l.product.id} style={[styles.row, {alignItems: 'flex-start'}]}>
            <View style={{flex: 1}}><Text style={{color: colors.ink, fontWeight: '600', fontSize: 15}}>{l.product.name}</Text><Text style={styles.small}>{l.milli ? quantityLabel(l.milli, l.product.unit) : '—'} × {cop(l.product.price_cents)}{l.product.unit === 'kg' ? '/kg' : ''}</Text></View>
            <Text style={[styles.money, {fontSize: 15}]}>{cop(l.subtotal)}</Text>
          </View>)}
          <View style={styles.divider}/>
          <View style={styles.row}><Text style={styles.h2}>Total</Text><Text style={[styles.metric, {color: colors.ink}]}>{cop(total)}</Text></View>
        </Card>
        <Card>
          <Text style={styles.sectionTitle}>Método de pago</Text>
          {offlineReady&&<Text style={styles.small}>Modo sin internet: efectivo o crédito. Para pagos electrónicos, cancela esta venta y finaliza el modo con conexión.</Text>}
          <View style={[styles.wrap, {gap: 10}]}>
            {[{id:'mixed',name:'Varios',icon:'layers' as const},{id:'credit',name:'Crédito',icon:'clock' as const},{id: 'cash', name: 'Efectivo', icon: 'dollar-sign' as const}, ...platforms.filter(p => p.active).map(p => ({id: p.id, name: p.name, icon: 'smartphone' as const}))].filter(m=>!offlineReady||m.id==='cash'||m.id==='credit').map(m => {
              const on = pay === m.id;
              return <Pressable key={m.id} accessibilityRole="radio" accessibilityLabel={m.name} accessibilityState={{checked: on}} onPress={() => {setPay(m.id);setReference('');setCredit(m.id==='credit');}}
                style={[{flexGrow: 1, flexBasis: '45%', minHeight: 56, borderRadius: 12, borderWidth: on ? 2 : 1, borderColor: on ? colors.accent : colors.lineStrong, backgroundColor: on ? colors.accentSoft : colors.white, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12}]}>
                <Feather name={on ? 'check-circle' : m.icon} size={18} color={on ? colors.accentDark : colors.muted}/><Text numberOfLines={2} style={{flex: 1, fontWeight: '700', color: colors.ink, fontSize: 14}}>{m.name}</Text>
              </Pressable>;
            })}
          </View>
          {method==='credit'&&<><View style={styles.row}><Text style={styles.label}>Registrar abono inicial</Text><Switch accessibilityLabel="Registrar abono inicial" value={hasInitial} onValueChange={setHasInitial}/></View><Text style={styles.h2}>Saldo pendiente: {cop(Math.max(0,total-initialCents))}</Text></>}
          {method==='electronic'&&<Field label="Referencia de pago" value={reference} onChange={setReference} required/>}
          {usesPaymentLines&&<>{mixed.map((p,i)=><Card key={i}><SearchSelect label={`Medio de pago ${i+1}`} items={[{id:'cash',name:'Efectivo'},...platforms.filter(x=>x.active&&!offlineReady)]} value={p.method} onChange={v=>setMixed(mixed.map((x,j)=>i===j?{...x,method:v,reference:''}:x))}/><Field label={`Importe ${i+1}`} kind="decimal" value={p.amount} onChange={v=>setMixed(mixed.map((x,j)=>i===j?{...x,amount:v}:x))}/>{p.method!=='cash'&&<Field label={`Referencia de pago ${i+1}`} value={p.reference} onChange={v=>setMixed(mixed.map((x,j)=>i===j?{...x,reference:v}:x))} required/>}<Button title="Quitar pago" variant="ghost" onPress={()=>setMixed(mixed.filter((_,j)=>j!==i))}/></Card>)}<Button title="Agregar medio de pago" variant="outline" disabled={mixed.length>=20} onPress={()=>setMixed([...mixed,{method:'cash',amount:'',reference:''}])}/><Text style={styles.body}>Total factura: {cop(total)}</Text><Text style={styles.body}>{method==='credit'?'Total abono inicial':'Total ingresado'}: {cop(mixedEntered)}</Text><Text style={mixedEntered===total||method==='credit'&&mixedEntered<total?styles.h2:styles.fieldError}>{mixedEntered>total?'Excedente: ':'Pendiente: '}{cop(Math.abs(total-mixedEntered))}</Text></>}
          {referenceErrors.map((error,i)=><Text key={i} style={styles.fieldError}>{error}</Text>)}
          {method === 'cash' && !credit && <View style={{gap: 10}}>
            <Field label={priorEnabled&&priorMethod==='cash'?'Efectivo recibido (compra + abono anterior)':'Valor recibido (opcional)'} kind="decimal" prefix="$" value={received} onChange={setReceived} placeholder={cop(total).replace('$', '').trim()} error={receivedError} hint="Escríbelo o toca un billete para calcular el cambio." testID="cash-received"/>
            <Choice items={cashSuggestions(total+(priorEnabled&&priorMethod==='cash'?(priorCents||0):0)).map(v => ({id: String(v), name: v === total ? 'Exacto' : cop(v)}))} value={receivedCents !== null ? String(receivedCents) : ''} onChange={v => setReceived(String(Number(v) / 100))}/>
            {receivedCents !== null && !receivedError && <Card tone={receivedCents > total+(priorEnabled&&priorMethod==='cash'?(priorCents||0):0) ? 'yellow' : 'green'} style={{paddingVertical: 12}}><View style={styles.row}><Text style={[styles.h2, {fontSize: 15}]}>Cambio a entregar</Text><Text testID="cash-change" style={[styles.metric, {color: colors.ink}]}>{cop(receivedCents - total-(priorEnabled&&priorMethod==='cash'?(priorCents||0):0))}</Text></View></Card>}
          </View>}
          {method === 'electronic' && <View style={styles.fieldErrorRow}><Feather name="info" size={14} color={colors.muted}/><Text style={[styles.small, {flex: 1}]}>Verifica que el pago aparezca en la cuenta antes de confirmar.</Text></View>}
          {!method && <Text style={styles.small}>Elige cómo paga el cliente.</Text>}
        </Card>
        {!offlineReady&&!localFirst&&priorDebt>0&&<Card><InfoRow label="Crédito anterior" value={cop(priorDebt)}/><View style={styles.row}><Text style={styles.label}>Abonar al crédito anterior</Text><Switch value={priorEnabled} onValueChange={setPriorEnabled} accessibilityLabel="Abonar al crédito anterior"/></View>{priorEnabled&&<><Field label="Abono al crédito anterior" value={priorAmount} onChange={setPriorAmount} kind="decimal"/><SearchSelect label="Medio del abono anterior" items={[{id:'cash',name:'Efectivo'},...platforms.filter(p=>p.active)]} value={priorMethod} onChange={setPriorMethod}/>{priorMethod!=='cash'&&<Field label="Referencia del abono anterior" value={priorReference} onChange={setPriorReference} required/>}<Text style={styles.small}>Este cobro es adicional al pago de la compra actual; se registra como abono, sin aumentar las ventas.</Text></>}</Card>}
        <Text style={[styles.small, {textAlign: 'center'}]}>Al confirmar, el sistema verifica precios, existencias y caja, y genera el comprobante.</Text>
      </> : <>
        {draft?<View testID="sale-party-compact" style={[styles.row,{gap:8,paddingVertical:2}]}><View style={{flex:1}}><Text numberOfLines={1} style={[styles.body,{fontWeight:'700'}]}>{selectedCustomer?.name}</Text><Text numberOfLines={1} style={styles.small}>{agents.find(a=>a.id===agent)?.name} · {customerTypeLabel(customerType)}</Text></View><IconButton icon="edit-2" label="Cambiar vendedor o cliente iniciando otra venta" onPress={()=>setClearCart(true)}/></View>:<>
        {onlineOnly&&<Text style={styles.small}>Conexión obligatoria: la venta se confirma y recibe su número P únicamente al guardarse en el servidor.</Text>}{route&&<View style={[styles.row, {justifyContent: 'flex-start', gap: 6}]}><Feather name="map-pin" size={14} color={colors.muted}/><Text numberOfLines={2} style={[styles.small, {flex: 1}]}>Ruta {route.name} · {offlineReady?'Ventas guardadas en la terminal y sincronización automática':localFirst?'Guardado local y sincronización automática':'Confirma con conexión'}</Text></View>}
        {localFirst&&<Banner tone="orange" text="Venta provisional: el stock y las referencias se validan al sincronizar. Si falta inventario, el administrador debe resolverla."/>}{offlineEnabled&&!onlineOnly&&!localFirst&&<View style={{gap:8}}><Text style={styles.small}>{offlineReady?'Esta terminal tiene stock reservado para vender sin conexión. Las ventas se guardan aquí y se sincronizan automáticamente.':'Las ventas se guardan primero en este equipo. Necesitas conexión para confirmarlas; otra terminal puede mantener stock para trabajar sin internet.'}</Text>{offlineReady&&<Text style={styles.small}>Pagos electrónicos y abonos de cartera necesitan conexión. Al cerrar se comprueba la sincronización.</Text>}</View>}
        <SearchSelect label="1. Vendedor" items={agents} value={agent} disabled={!!draft} onChange={id=>{setAgent(id);setCustomer('');}}/>
        {!agents.length&&<Banner text="El administrador debe asociar vendedores a tu usuario."/>}
        {!!agent&&customerCard}
        {!!customer&&<Text style={styles.hint}>Precio automático: {customerTypeLabel(customerType)}</Text>}
        </>}
        <Segmented items={[{id: 'catalog', name: 'Productos'}, {id: 'cart', name: `En la venta${cart.length ? ` (${cart.length})` : ''}`}]} value={view} onChange={v => setView(v as SaleView)} testID="sale-tabs"/>
        {view === 'catalog' ? <>
          <View style={[styles.row, {gap: 8}]}>
            <View style={{flex: 1}}><SearchBar inputRef={searchInput} value={query} onChange={t=>{setQuery(t);setLimit(PAGE);}} onSubmit={scan} placeholder="Buscar producto o leer código" testID="product-search"/></View>
            <IconButton icon="refresh-cw" label="Actualizar precios y productos" onPress={() => run(refreshPrices)} disabled={busy} testID="refresh-prices-search"/>
          </View>
          {!query.trim()&&!!draft&&<QuickPicks order={suggest.last_order} frequent={suggest.frequent.map(id=>products.find(p=>p.id===id)).filter((p):p is Product=>!!p&&p.price_cents>0&&(localFirst||p.stock_milli!==0)).slice(0,6)} inCart={id=>!!inCart(id)} onRepeat={repeatLastOrder} onPick={openQuantity}/>}
          {visible.length === 0 && (cart.length===0||!!query.trim()) && !(draft&&!query.trim()&&(suggest.last_order||suggest.frequent.length)) && <Empty icon="search" title={!query?'Busca un producto':products.length?'Sin resultados':'Aún no hay productos'} text={!query?'Escribe parte del nombre o lee el código de barras.':`No encontramos “${query}”. Revisa la escritura o prueba con otra palabra.`}/>}
          <View style={{gap: 8}}>
            {visible.slice(0, limit).map(p => {
              const line = inCart(p.id), out = (!localFirst&&p.stock_milli === 0)||p.price_cents<=0;
              return <Pressable key={p.id} testID={`product-${p.name}`} accessibilityRole="button" accessibilityLabel={`${p.name}, ${cop(p.price_cents)} por ${p.unit === 'kg' ? 'kilogramo' : 'unidad'}`} disabled={out} onPress={() => openQuantity(p)}
                style={({pressed}) => [{flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.white, borderRadius: 12, borderWidth: line ? 2 : 1, borderColor: line ? colors.accent : colors.line, paddingVertical: 10, paddingLeft: 14, paddingRight: 10, minHeight: 64}, pressed && {backgroundColor: colors.subtle}, out && {opacity: 0.55}]}>
                <View style={{flex: 1, gap: 3}}>
                  <Text numberOfLines={2} style={{fontSize: 16, fontWeight: "700", color: colors.ink}}>{p.name}</Text>
                  <View style={[styles.row, {justifyContent: 'flex-start', gap: 6, flexWrap: 'wrap'}]}>
                    <Text style={[styles.money, {fontSize: 15}]}>{p.price_cents?cop(p.price_cents):'Precio sin configurar'}<Text style={styles.small}> / {p.unit === 'kg' ? 'kg' : 'und'}</Text></Text>
                    {p.stock_milli !== null && <Text style={[styles.small, {color: out ? colors.red : p.stock_milli <= (p.unit === 'kg' ? 2000 : 5000) ? colors.orange : colors.muted}]}>{localFirst?'Stock se valida al sincronizar':out ? 'Agotado' : `Quedan ${quantityLabel(p.stock_milli, p.unit)}`} </Text>}
                  </View>
                  {!!p.codes?.length && <Text numberOfLines={1} style={[styles.small, {fontSize: 12}]}>{p.codes.map(c=>c.code).join(' · ')}</Text>}
                  {line && <Badge text={`En la venta: ${line.milli ? quantityLabel(line.milli, p.unit) : line.quantity}`} icon="check" tone="accent"/>}
                </View>
                <Button title={out ? 'Agotado' : 'Agregar'} icon={out ? undefined : 'plus'} size="sm" variant="secondary" disabled={out} onPress={() => quickAdd(p)} testID={`add-${p.name}`}/>
              </Pressable>;
            })}
          </View>
          {visible.length > limit && <Button title={`Ver más productos (${visible.length - limit})`} variant="outline" onPress={() => setLimit(limit + PAGE)}/>}
        </> : null}
          {(view === 'cart' || lines.length > 0) && <Text accessibilityRole="header" style={styles.sectionTitle}>En esta venta{lines.length ? ` · ${lines.length}` : ''}</Text>}
          {lines.length === 0 && view === 'cart' && <Empty icon="shopping-cart" title="La venta está vacía" text="Busca un producto y tócalo para agregarlo." action="Ver productos" onAction={() => setView('catalog')}/>}
          {lines.map(l => <Card key={l.product.id} style={{gap: 10, paddingVertical: 12, paddingHorizontal: 14}}>
            <View style={[styles.row, {alignItems: 'flex-start'}]}>
              <View style={{flex: 1}}><Text style={{fontSize: 16, fontWeight: '700', color: colors.ink}}>{l.product.name}</Text><Text style={styles.small}>{cop(l.product.price_cents)} / {l.product.unit === 'kg' ? 'kg' : 'unidad'}</Text></View>
              <IconButton icon="trash-2" label={`Quitar ${l.product.name}`} tone="gray" size={40} onPress={() => remove(l.product.id)}/>
            </View>
            <View style={[styles.row, {flexWrap: 'wrap'}]}>
              <Stepper label={l.product.unit === 'kg' ? `Kilos de ${l.product.name}` : `Unidades de ${l.product.name}`} value={l.quantity} unit={unitLabel(l.product.unit)} onChange={q => setLine(l.product, q)} onStep={d => step(l, d)} testID={`qty-${l.product.name}`}/>
              <Text style={[styles.money, {fontSize: 17}]}>{cop(l.subtotal)}</Text>
            </View>
            {l.milli === null && <Text accessibilityRole="alert" style={styles.fieldError}>{l.product.unit === 'kg' ? 'Escribe el peso, por ejemplo 0,25 o 1,5' : 'Escribe una cantidad entera mayor a cero'}</Text>}
            {l.short && <Text style={styles.fieldError}>Solo hay {quantityLabel(l.product.stock_milli!, l.product.unit)} disponibles</Text>}
          </Card>)}

      </>}
    </Page>

    <Confirm visible={clearCart} title="¿Cancelar esta venta?" message={`Se quitarán los ${lines.length} productos agregados. La venta todavía no se ha registrado.`} confirmText="Iniciar otra venta" danger onCancel={() => setClearCart(false)} onConfirm={() => { reset(); setClearCart(false); }}/>
    <Sheet visible={!!editing} onClose={() => setEditing(null)} title={editing?.name || ''} subtitle={editing ? `${cop(editing.price_cents)} · ${editing.unit === 'kg'?'¿Cuántos kilogramos desea vender?':'¿Cuántas unidades desea agregar?'}` : ''}
      footer={editing && <>
        <Button title={`Agregar · ${cop(editMilli ? lineSubtotal(editing.price_cents, editMilli) : 0)}`} icon="check" size="lg" disabled={editMilli === null || !!editShort} onPress={saveQuantity} testID="quantity-save"/>
        {inCart(editing.id) && <Button title="Quitar de la venta" variant="ghost" onPress={() => { remove(editing.id); setEditing(null); }}/>}
      </>}>
      {editing && <>
        <Field label={editing.unit === 'kg' ? 'Peso en kilogramos' : 'Cantidad en unidades'} kind={editing.unit === 'kg' ? 'decimal' : 'number'} value={qtyText} onChange={setQtyText} autoFocus large onSubmit={saveQuantity} placeholder={editing.unit === 'kg' ? '0,25' : '1'} testID="quantity-input"
          error={qtyText && editMilli === null ? (editing.unit === 'kg' ? 'Usa coma o punto para decimales: 0,25 · 1,5 · 125,5' : 'Solo números enteros') : editShort ? `Solo hay ${quantityLabel(editing.stock_milli!, editing.unit)} disponibles` : null}
          hint={editing.unit === 'kg' ? 'Ejemplos: 0,25 = media libra · 0,5 = una libra · 1,75 = kilo y tres cuartos' : undefined} right={<Text style={[styles.h2, {color: colors.muted}]}>{unitLabel(editing.unit)}</Text>}/>
        <Choice items={(editing.unit === 'kg' ? KG_PRESETS : UNIT_PRESETS).map(v => ({id: v, name: `${v} ${unitLabel(editing.unit)}`}))} value={qtyText} onChange={setQtyText}/>
      </>}
    </Sheet>

    <Sheet visible={pickCustomer} onClose={() => setPickCustomer(false)} title={newCustomer ? 'Nuevo cliente' : 'Elegir cliente'} subtitle={newCustomer ? 'Se guarda y queda seleccionado en esta venta' : undefined}
      footer={newCustomer ? <>
        <SearchSelect label="Ruta del cliente (obligatoria)" items={route?[route]:[]} value={route?.id||''} disabled onChange={()=>{}}/>
        <Button title="Crear y seleccionar" icon="user-plus" size="lg" disabled={busy || !name.trim() || !city.trim()} loading={busy} testID="customer-create"
          onPress={() => run(async () => { const c = await api<Customer>('/customers', 'POST', {name: name.trim(), city: city.trim(),customer_type:newType,route_id:route!.id}); await chooseCustomer(c.id); setNewCustomer(false); setName(''); setCity(''); await refresh(); }, 'Cliente guardado')}/>
        <Button title="Volver a la lista" variant="ghost" onPress={() => setNewCustomer(false)}/>
      </> : <Button title="Crear cliente nuevo" icon="user-plus" variant="secondary" onPress={() => { setNewCustomer(true); setName(customerSearch.trim()); }} testID="customer-new"/>}>
      {newCustomer ? <>
        <SearchSelect label="Ruta del cliente (obligatoria)" items={route?[route]:[]} value={route?.id||''} disabled onChange={()=>{}}/>
        <Field label="Nombre del cliente" kind="name" value={name} onChange={setName} autoFocus placeholder="Ej. Manuel Rodríguez"/>
        <Choice items={[{id:'normal',name:'Normal'},{id:'wholesale',name:'Mayorista'},{id:'special',name:'Especial'}]} value={newType} onChange={setNewType}/><Field label="Ciudad o municipio" kind="name" value={city} onChange={setCity} placeholder="Ej. El Rosal"/>
      </> : <>
        <SearchBar value={customerSearch} onChange={setCustomerSearch} placeholder="Buscar por nombre o ciudad" testID="customer-search"/>
        {customerMatches.length === 0 && <Text style={[styles.muted, {textAlign: 'center', paddingVertical: 12}]}>{customers.length ? 'Ningún cliente coincide. Créalo con el botón de abajo.' : 'Todavía no hay clientes. Crea el primero.'}</Text>}
        {!customerSearch.trim()&&suggest.recent_customers.some(id=>customerMatches.some(c=>c.id===id))&&<Text style={[styles.label,{marginTop:4}]}>Recientes</Text>}
        <View>{(customerSearch.trim()?customerMatches:[...suggest.recent_customers.map(id=>customerMatches.find(c=>c.id===id)).filter((c):c is Customer=>!!c),...customerMatches.filter(c=>!suggest.recent_customers.includes(c.id))]).map((c,i) => <Fragment key={c.id}>{!customerSearch.trim()&&i===suggest.recent_customers.filter(id=>customerMatches.some(x=>x.id===id)).length&&i>0&&<Text style={[styles.label,{marginTop:12}]}>Todos los clientes</Text>}<Pressable accessibilityRole="button" accessibilityLabel={`${c.name}, ${c.city}`} onPress={() => run(()=>chooseCustomer(c.id))}
          style={({pressed}) => [{flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.line, minHeight: 56}, pressed && {backgroundColor: colors.accentSoft}]}>
          <View style={{width: 36, height: 36, borderRadius: 18, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center'}}><Text style={{fontWeight: '800', color: colors.accent}}>{c.name[0]?.toUpperCase()}</Text></View>
          <View style={{flex: 1}}><Text style={{fontSize: 15, fontWeight: '700', color: colors.ink}}>{c.name}</Text><Text style={styles.small}>{c.city}</Text></View>
          {c.id === customer && <Feather name="check-circle" size={20} color={colors.accent}/>}
        </Pressable></Fragment>)}</View>
      </>}
    </Sheet>
  </>;
}
/** Billetes con los que suele pagar el cliente: exacto y redondeos hacia arriba. */
function cashSuggestions(total: number) {
  if (total <= 0) return [];
  const values = new Set([total]);
  for (const step of [100000, 500000, 1000000, 2000000, 5000000, 10000000]) { const v = Math.ceil(total / step) * step; if (v > total) values.add(v); }
  return [...values].sort((a, b) => a - b).slice(0, 4);
}
function StatusRow({ok, text}: {ok?: boolean; text: string}) {
  return <View style={[styles.row, {justifyContent: 'flex-start', gap: 8, alignItems: 'flex-start'}]}>
    <Feather name={ok ? 'check-circle' : 'clock'} size={16} color={ok ? colors.greenDark : colors.muted} style={{marginTop: 2}}/>
    <Text style={[styles.muted, {flex: 1}]}>{text}</Text>
  </View>;
}
/** Venta rápida: repetir el último pedido del cliente y los productos más vendidos de la ruta, a un toque. */
function QuickPicks({order, frequent, inCart, onRepeat, onPick}: {order: {created_at: string; items: {product_id: string; name: string; unit: string; quantity_milli: number}[]} | null; frequent: Product[]; inCart: (id: string) => boolean; onRepeat: () => void; onPick: (p: Product) => void}) {
  if (!order && !frequent.length) return null;
  const summary = order ? order.items.slice(0, 3).map(i => `${quantityLabel(i.quantity_milli, i.unit)} ${i.name}`).join(' · ') + (order.items.length > 3 ? ` y ${order.items.length - 3} más` : '') : '';
  return <View style={{gap: 12}} testID="quick-picks">
    {order && <Card style={{gap: 8, padding: 14}}>
      <View style={[styles.row, {justifyContent: 'flex-start', gap: 8}]}><Feather name="rotate-ccw" size={16} color={colors.accentDark}/><Text style={[styles.sectionTitle, {flex: 1}]}>Último pedido · {new Date(order.created_at).toLocaleDateString('es-CO', {day: 'numeric', month: 'short'})}</Text></View>
      <Text numberOfLines={2} style={styles.muted}>{summary}</Text>
      <Button title="Repetir pedido" icon="copy" variant="secondary" onPress={onRepeat} testID="repeat-order"/>
    </Card>}
    {!!frequent.length && <View style={{gap: 8}}>
      <Text style={styles.sectionTitle}>Más vendidos</Text>
      <View style={[styles.wrap, {gap: 8}]}>{frequent.map(p => <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={`Agregar ${p.name}`} onPress={() => onPick(p)} testID={`frequent-${p.name}`}
        style={({pressed}) => [{flexGrow: 1, flexBasis: '45%', minHeight: 60, borderRadius: 12, borderWidth: inCart(p.id) ? 2 : 1, borderColor: inCart(p.id) ? colors.accent : colors.line, backgroundColor: colors.white, padding: 10, gap: 2, justifyContent: 'center'}, pressed && {backgroundColor: colors.subtle}]}>
        <Text numberOfLines={2} style={{fontSize: 14, fontWeight: '700', color: colors.ink}}>{p.name}</Text>
        <Text style={[styles.small, {fontVariant: ['tabular-nums']}]}>{cop(p.price_cents)} / {p.unit === 'kg' ? 'kg' : 'und'}</Text>
      </Pressable>)}</View>
    </View>}
  </View>;
}
