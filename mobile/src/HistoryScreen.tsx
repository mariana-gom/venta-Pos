import {CashMovements} from './CashMovements';
import {FinancialSummary,InventorySummary} from './ResultsScreen';
import React, {useEffect, useMemo, useState, useRef} from 'react';
import {AppState, Pressable, ScrollView, Text, View} from 'react-native';
import {Feather} from '@expo/vector-icons';
import {api, documentAction} from './api';
import {Receipt} from './Receipt';
import {Badge, Banner, Button, Card, Chip, Choice, Divider, Empty, Field, FooterBar, Header, IconButton, InfoRow, Loading, Page, SearchBar, Section, Segmented, Sheet, bogotaDay, colors, cop, date, dayLabel, diff, isIsoDate, normalizeSearch, quantityLabel, receiptNumber, saleNumber, shortDate, signed, styles, time, useBack} from './ui';
import type {Sale, Closure, SalesPage, Settings, User, Customer, CashSession} from './types';
import type {Run} from '../App';
type Props = {user: User; settings: Settings; run: Run; busy: boolean; initialSale: Sale | null; initialClosure: Closure | null; sessionFilter: string; clearInitial: () => void; customers: Customer[]; sessions: CashSession[]};
type Period = 'today' | 'yesterday' | 'week' | 'all' | 'range';
const PERIODS: {id: Period; name: string}[] = [{id: 'today', name: 'Hoy'}, {id: 'yesterday', name: 'Ayer'}, {id: 'week', name: '7 días'}, {id: 'all', name: 'Todo'}];
const METHODS = [{id: '', name: 'Todo pago'}, {id: 'cash', name: 'Efectivo'}, {id: 'electronic', name: 'Electrónico'}, {id: 'credit', name: 'Crédito'}];
const methodName = (s: {method?: string; platform_name?: string | null}) => s.method === 'credit' ? 'Crédito' : s.method === 'cash' ? 'Efectivo' : s.platform_name || 'Electrónico';

export function HistoryScreen({user, settings, run, busy, initialSale, initialClosure, sessionFilter, clearInitial, customers, sessions}: Props) {
  const admin = user.role === 'admin';
  const [today,setToday]=useState(bogotaDay());
  useEffect(()=>{const update=()=>setToday(bogotaDay());const timer=setInterval(update,1000);const app=AppState.addEventListener('change',state=>{if(state==='active')update();});return()=>{clearInterval(timer);app.remove();};},[]);
  const visibleSale=(s:Sale)=>admin||(s.seller_id===user.id&&new Date(Date.parse(s.created_at)-18000000).toISOString().slice(0,10)===today);
  const [tab, setTab] = useState(initialClosure ? 'closures' : 'sales'), [activeSession, setActiveSession] = useState(sessionFilter);
  const [sale, setSale] = useState<Sale | null>(initialSale&&visibleSale(initialSale)?initialSale:null), [receipt, setReceipt] = useState(!!initialSale), [closure, setClosure] = useState<Closure | null>(initialClosure);
  const [page, setPage] = useState<SalesPage | null>(null), [list, setList] = useState<Sale[]>([]), [closures, setClosures] = useState<Closure[] | null>(null);
  const [period, setPeriod] = useState<Period>(admin&&sessionFilter ? 'all' : 'today'), [from, setFrom] = useState(''), [to, setTo] = useState(''), [method, setMethod] = useState(''), [customer, setCustomer] = useState(''), [seller, setSeller] = useState('');
  const [filters, setFilters] = useState(false), [customerSearch, setCustomerSearch] = useState(''), [showGroups, setShowGroups] = useState(false), [group, setGroup] = useState('method');
  const [width, setWidth] = useState<58 | 80>(settings.paper_width), [note, setNote] = useState('');
  useBack(!!sale || !!closure, back);

  const range = useMemo(() => {
    if (!admin || period === 'today') return {from: today, to: today};
    if (period === 'yesterday') return {from: bogotaDay(-1), to: bogotaDay(-1)};
    if (period === 'week') return {from: bogotaDay(-6), to: bogotaDay(0)};
    if (period === 'range') return {from: isIsoDate(from) ? from : '', to: isIsoDate(to) ? to : ''};
    return {from: '', to: ''};
  }, [period, from, to,admin,today]);
  const rangeError = period === 'range' && ((from && !isIsoDate(from)) || (to && !isIsoDate(to))) ? 'Usa el formato AAAA-MM-DD, por ejemplo 2026-10-01' : period === 'range' && range.from && range.to && range.from > range.to ? 'La fecha inicial debe ser anterior a la final' : null;

  async function load(next = 1) {
    const params = new URLSearchParams({page: String(next)});
    if (activeSession) params.set('session_id', activeSession);
    if (method) params.set('method', method);
    if (range.from) params.set('from', range.from);
    if (range.to) params.set('to', range.to);
    if (customer) params.set('customer_id', customer);
    if (seller) params.set('seller_id', seller);
    const result = await api<SalesPage>('/sales?' + params);
    setPage(result); setList(current => next === 1 ? result.sales : [...current, ...result.sales]);
  }
  useEffect(()=>{if(!sale?.provisional)return;let live=true;const timer=setInterval(()=>{void api<Sale>('/sales/'+sale.id).then(s=>{if(live&&!s.provisional)setSale(s);}).catch(()=>{});},3000);return()=>{live=false;clearInterval(timer);};},[sale?.id,sale?.provisional]);
  const previousDay=useRef(today);
  useEffect(()=>{if(previousDay.current!==today&&!admin){setSale(null);setReceipt(false);setPage(null);setList([]);}previousDay.current=today;},[today]);
  useEffect(() => { if (tab === 'sales' && !rangeError) run(() => load(1)); }, [tab, range.from, range.to, method, customer, seller, activeSession]);
  useEffect(() => { if (tab === 'closures' && admin) run(async () => setClosures(await api<Closure[]>('/closures'))); }, [tab]);

  function back() { if (receipt && sale) { setReceipt(false); return; } setSale(null); setClosure(null); setReceipt(false); clearInitial(); }
  const sellers = Array.from(new Map(sessions.map(s => [s.opened_by, {id: s.opened_by, name: s.opener_name}])).values());
  const customerName = (id: string) => customers.find(c => c.id === id)?.name;
  const sessionNumber = sessions.find(s => s.id === activeSession)?.number;
  const pdf = (path: string, action: 'print' | 'share' | 'open') => run(() => documentAction(path, width, action,sale?.id===path.slice(7)?sale:undefined));
  const BackLink = ({text}: {text: string}) => <Pressable accessibilityRole="button" onPress={back} hitSlop={8} style={[styles.row, {justifyContent: 'flex-start', gap: 6, minHeight: 44}]}><Feather name="arrow-left" size={18} color={colors.accentDark}/><Text style={styles.link}>{text}</Text></Pressable>;
  const WidthPicker = () => <View style={{gap: 6}}><Text style={styles.label}>Tamaño del papel</Text><Segmented items={[{id: '58', name: '58 mm'}, {id: '80', name: '80 mm'}]} value={String(width)} onChange={v => setWidth(Number(v) as 58 | 80)}/></View>;

  // ── Vista previa del comprobante: datos históricos guardados, nunca los precios actuales.
  if (sale && visibleSale(sale) && receipt) return <Page testID="receipt-screen" footer={<FooterBar>
      <Button title="Compartir" icon="share-2" variant="secondary" style={{flex: 1}} disabled={busy} onPress={() => pdf(`/sales/${sale.id}`, 'share')}/>
      <Button title="PDF" icon="download" variant="outline" disabled={busy} onPress={() => pdf(`/sales/${sale.id}`, 'open')} testID="receipt-pdf"/>
    </FooterBar>}>
    <BackLink text="Volver al detalle de la venta"/>
    {sale.pdf_message && <Banner tone="orange" text={sale.pdf_message}/>}
    <WidthPicker/>
    <View style={{backgroundColor: colors.subtle, borderRadius: 18, paddingVertical: 20, paddingHorizontal: 8}}><Receipt sale={sale} width={width}/></View>
    <Text style={[styles.small, {textAlign: 'center'}]}>Vista de impresión en blanco y negro. Imprime al 100 %, sin “ajustar a página”.</Text>
  </Page>;

  // ── Detalle de venta
  if (sale && visibleSale(sale)) return <Page testID="sale-detail">
    <BackLink text="Historial"/>
    <Header eyebrow="VENTA REGISTRADA" title={`Venta ${saleNumber(sale)}`} subtitle={date(sale.created_at)} right={<Badge text="Guardada" icon="check"/>}/>
    <Card>
      <InfoRow label="Cliente" value={sale.snapshot.customer_name} strong/>
      {!!sale.snapshot.customer_nit && <InfoRow label="NIT" value={sale.snapshot.customer_nit}/>}
      <InfoRow label="Ciudad" value={sale.snapshot.customer_city}/>
      {!!sale.snapshot.customer_address && <InfoRow label="Dirección" value={sale.snapshot.customer_address}/>}
      <InfoRow label="Vendedor" value={sale.snapshot.seller_name}/>
      {!!sale.session_number && <InfoRow label="Caja" value={`#${sale.session_number}`}/>}
      <InfoRow label="Fecha y hora" value={`${shortDate(sale.created_at)} · ${time(sale.created_at)}`}/>
    </Card>
    <Card>
      <Text style={styles.sectionTitle}>Productos</Text>
      {sale.items?.map(i => <View key={i.id} style={[styles.row, {alignItems: 'flex-start'}]}>
        <View style={{flex: 1}}><Text style={{color: colors.ink, fontWeight: '600', fontSize: 15}}>{i.name}</Text><Text style={styles.small}>{quantityLabel(i.quantity_milli, i.unit)} × {cop(i.price_cents)}{i.unit === 'kg' ? '/kg' : ''}</Text></View>
        <Text style={[styles.money, {fontSize: 15}]}>{cop(i.subtotal_cents)}</Text>
      </View>)}
      <Divider/>
      <View style={styles.row}><Text style={styles.h2}>Total</Text><Text style={styles.metric}>{cop(sale.total_cents)}</Text></View>
      {sale.payments?.map((p, i) => <InfoRow key={i} label="Método de pago" value={p.method === 'cash' ? 'Efectivo' : `Electrónico · ${p.platform_name}`}/>)}
    </Card>
    <Button title="Ver comprobante" icon="file-text" size="lg" onPress={() => setReceipt(true)} testID="view-receipt"/>
    <View style={[styles.row, {gap: 10}]}>
      <Button title="Compartir" icon="share-2" variant="secondary" style={{flex: 1}} disabled={busy} onPress={() => pdf(`/sales/${sale.id}`, 'share')}/>
    </View>
    <Text style={[styles.small, {textAlign: 'center'}]}>Las ventas confirmadas son definitivas. El sistema no permite anularlas ni editarlas.</Text>
  </Page>;

  // ── Detalle de cierre
  if (closure) { const c = closure.snapshot; return <Page testID="closure-detail">
    <BackLink text="Historial de cierres"/>
    {closure.pdf_message && <Banner tone="orange" text={closure.pdf_message}/>}
    <Header eyebrow="CIERRE DE CAJA" title={`Cierre ${receiptNumber(closure.number)}`} subtitle={date(c.closed_at)} right={<Badge text="Definitivo" icon="lock" tone="gray"/>}/>
    <Card>
      {!!closure.session_number && <InfoRow label="Caja" value={`#${closure.session_number}`}/>}
      <InfoRow label="Abrió" value={c.opener_name}/>
      <InfoRow label="Apertura" value={`${shortDate(c.opened_at)} · ${time(c.opened_at)}`}/>
      <InfoRow label="Cerró" value={c.admin_name}/>
      <InfoRow label="Cierre" value={`${shortDate(c.closed_at)} · ${time(c.closed_at)}`}/>
      <Divider/>
      <InfoRow label={`Total vendido · ${c.sale_count} ventas`} value={cop(c.total_cents)} strong/>
      <InfoRow label="Efectivo recibido (ventas + abonos)" value={cop(c.cash_cents)}/>
      <InfoRow label="Electrónico recibido (ventas + abonos)" value={cop(c.electronic_cents)}/>
      {c.platforms.map((p, i) => <InfoRow key={i} label={`· ${p.platform_name}`} value={cop(p.amount)}/>)}
      <InfoRow label="Base inicial" value={cop(c.opening_cents)}/><InfoRow label="Gastos en efectivo" value={cop(c.expense_cents||0)}/>
    </Card>
    <Card>
      <Text style={styles.sectionTitle}>Conciliación</Text>
      <InfoRow label="Efectivo esperado" value={cop(c.expected_cash_cents)}/>
      <InfoRow label="Efectivo contado" value={cop(c.declared_cash_cents)}/>
      <InfoRow label="Diferencia efectivo" value={signed(c.cash_difference_cents)} tone={c.cash_difference_cents === 0 ? 'green' : 'orange'}/>
      <Text style={styles.small}>{diff(c.cash_difference_cents)}</Text>
      <Divider/>
      <InfoRow label="Electrónico registrado" value={cop(c.electronic_cents)}/>
      <InfoRow label="Electrónico verificado" value={cop(c.declared_electronic_cents)}/>
      <InfoRow label="Diferencia electrónico" value={signed(c.electronic_difference_cents)} tone={c.electronic_difference_cents === 0 ? 'green' : 'orange'}/>
      <Text style={styles.small}>{diff(c.electronic_difference_cents)}</Text>
      <Divider/>
      <InfoRow label="Diferencia total" value={signed(c.total_difference_cents)} strong/>
      {!!c.notes && <Text style={styles.body}>Observaciones: {c.notes}</Text>}
    </Card>
    {c.financial_details&&<Card><Text style={styles.h2}>Ventas por vendedor y cobros</Text>{c.financial_details.by_seller.map((s:any)=><View key={s.user_id+'/'+s.agent_id}><Text style={styles.h2}>{s.seller_name} · {s.user_name}</Text><FinancialSummary value={s}/></View>)}<FinancialSummary value={c.financial_details}/></Card>}

    <Card><CashMovements value={c}/></Card>
    <Button title="Ver ventas incluidas" icon="list" variant="secondary" onPress={() => { setActiveSession(closure.session_id); setPeriod('all'); setClosure(null); setTab('sales'); }}/>
    <Card>
      <Text style={styles.sectionTitle}>Documento del cierre</Text>
      <WidthPicker/>
      <View style={[styles.row, {gap: 10, flexWrap: 'wrap'}]}>
        <Button title="Compartir" icon="share-2" variant="secondary" style={{flexGrow: 1}} disabled={busy} onPress={() => pdf(`/closures/${closure.id}`, 'share')}/>
        <Button title="PDF" icon="download" variant="outline" style={{flexGrow: 1}} disabled={busy} onPress={() => pdf(`/closures/${closure.id}`, 'open')}/>
      </View>
    </Card>
    <Card>
      <Text style={styles.sectionTitle}>Aclaraciones</Text>
      {closure.annotations?.length ? closure.annotations.map(n => <View key={n.id} style={{gap: 2, paddingVertical: 4}}><Text style={styles.body}>{n.note}</Text><Text style={styles.small}>{n.author_name} · {date(n.created_at)}</Text></View>) : <Text style={styles.small}>Sin aclaraciones.</Text>}
      <Field label="Agregar aclaración" value={note} onChange={setNote} multiline placeholder="No cambia los valores del cierre; queda registrada con tu nombre."/>
      <Button title="Guardar aclaración" variant="secondary" disabled={busy || !note.trim()} onPress={() => run(async () => { setClosure(await api<Closure>(`/closures/${closure.id}/notes`, 'POST', {note})); setNote(''); }, 'Aclaración guardada')}/>
    </Card>
  </Page>; }

  // ── Listado
  const totals = page?.groups.method?.reduce((a, g) => ({count: a.count + g.count, total: a.total + g.total_cents}), {count: 0, total: 0});
  const sections: {day: string; items: Sale[]}[] = [];
  for (const s of list.filter(visibleSale)) { const day = dayLabel(s.created_at); const last = sections[sections.length - 1]; if (last?.day === day) last.items.push(s); else sections.push({day, items: [s]}); }
  const rangeText = period === 'range' ? `${range.from ? shortDate(range.from + 'T12:00:00Z') : '…'} – ${range.to ? shortDate(range.to + 'T12:00:00Z') : '…'}` : '';
  const activeChips = [
    period === 'range' && {key: 'range', text: rangeText, clear: () => { setPeriod('today'); setFrom(''); setTo(''); }},
    activeSession && {key: 'session', text: `Caja${sessionNumber ? ' #' + sessionNumber : ''}`, clear: () => setActiveSession('')},
    customer && {key: 'customer', text: customerName(customer) || 'Cliente', clear: () => setCustomer('')},
    seller && {key: 'seller', text: sellers.find(s => s.id === seller)?.name || 'Vendedor', clear: () => setSeller('')},
  ].filter(Boolean) as {key: string; text: string; clear: () => void}[];
  const clearAll = () => { setPeriod('today'); setFrom(''); setTo(''); setMethod(''); setCustomer(''); setSeller(''); setActiveSession(''); };
  const count = totals?.count ?? page?.count ?? 0;

  return <Page onRefresh={() => run(() => tab === 'sales' ? load(1) : api<Closure[]>('/closures').then(setClosures))}>
    <View style={[styles.row, {gap: 8}]}>
      <Text accessibilityRole="header" style={[styles.title, {flex: 1}]}>Historial</Text>
      {tab === 'sales' && <Pressable accessibilityRole="button" accessibilityLabel={`Más filtros${activeChips.length ? `, ${activeChips.length} activos` : ''}`} onPress={() => setFilters(true)} testID="history-filters"
        style={({pressed}) => [{flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: activeChips.length ? colors.accent : colors.lineStrong, backgroundColor: activeChips.length ? colors.accentSoft : colors.white}, pressed && {opacity: 0.8}]}>
        <Feather name="sliders" size={16} color={activeChips.length ? colors.accentDark : colors.ink}/><Text style={[styles.chipText, activeChips.length > 0 && {color: colors.accentDark}]}>Filtros{activeChips.length ? ` · ${activeChips.length}` : ''}</Text>
      </Pressable>}
    </View>
    {admin && <Segmented items={[{id: 'sales', name: 'Ventas'}, {id: 'closures', name: 'Cierres'}]} value={tab} onChange={setTab} testID="history-tabs"/>}
    {tab === 'sales' ? <>
      <View style={{gap: 8}}>
        {admin?<Segmented items={PERIODS} value={period} onChange={v => setPeriod(v as Period)} testID="history-period"/>:<Text style={styles.small}>Solo puedes consultar tus ventas de hoy.</Text>}
        {/* Medio de pago en una sola fila: se desliza si no cabe, sin empujar los resultados hacia abajo. */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{gap: 8}}>
          {METHODS.map(m => <Chip key={m.id} text={m.name} on={method === m.id} onPress={() => setMethod(m.id)}/>)}
        </ScrollView>
        {activeChips.length > 0 && <View style={[styles.wrap, {alignItems: 'center'}]}>
          {activeChips.map(c => <Pressable key={c.key} accessibilityRole="button" accessibilityLabel={`Quitar filtro ${c.text}`} onPress={c.clear} hitSlop={4} style={[styles.chip, styles.chipOn, {minHeight: 36}]}><Text style={[styles.chipText, {color: colors.accentDark}]}>{c.text}</Text><Feather name="x" size={14} color={colors.accentDark}/></Pressable>)}
          <Pressable accessibilityRole="button" onPress={clearAll} hitSlop={10}><Text style={styles.link}>Limpiar</Text></Pressable>
        </View>}
      </View>

      {page && <View style={{gap: 8}}>
        <View style={[styles.row, {paddingHorizontal: 2}]}>
          <Text style={styles.muted}>{count} {count === 1 ? 'venta' : 'ventas'}</Text>
          <View style={[styles.row, {gap: 4}]}>
            <Text testID="history-total" style={[styles.metric, {fontSize: 20}]}>{cop(totals?.total || 0)}</Text>
            {admin && page.count > 0 && <IconButton icon={showGroups ? 'chevron-up' : 'bar-chart-2'} label={showGroups ? 'Ocultar totales' : 'Ver totales por grupo'} onPress={() => setShowGroups(!showGroups)} size={36}/>}
          </View>
        </View>
        {showGroups && admin && <Card style={{gap: 8, paddingVertical: 12}}>
          <Choice items={[{id: 'method', name: 'Pago'}, {id: 'platform', name: 'Plataforma'}, {id: 'seller', name: 'Vendedor'}, {id: 'customer', name: 'Cliente'}, {id: 'date', name: 'Fecha'}]} value={group} onChange={setGroup}/>
          {page.groups[group]?.map((g, i) => <InfoRow key={i} label={`${group === 'customer' ? customerName(g.key || '') || 'Cliente no disponible' : group === 'seller' ? sellers.find(s => s.id === g.key)?.name || 'Usuario no disponible' : g.key === 'mixed'?'Varios':g.key === 'credit'?'Crédito':g.key === 'cash' ? 'Efectivo' : g.key === 'electronic' ? 'Electrónico' : g.key || 'Efectivo'} · ${g.count}`} value={cop(g.total_cents)}/>)}
        </Card>}
      </View>}

      {!page && busy && <Loading text="Buscando ventas…"/>}
      {rangeError && <Banner tone="orange" text={rangeError} action="Ajustar fechas" onAction={() => setFilters(true)}/>}
      {page && list.length === 0 && <Empty icon="calendar" title={period === 'today' && !method && !activeChips.length ? 'Sin ventas hoy' : 'Sin ventas con estos filtros'} text={period === 'today' && !method && !activeChips.length ? 'Las ventas confirmadas hoy aparecerán aquí.' : 'Prueba otro periodo o quita filtros.'} action={admin&&(period !== 'all' || method || activeChips.length) ? 'Ver todas las ventas' : undefined} onAction={() => { clearAll(); setPeriod('all'); }}/>}
      {sections.map(section => <Section key={section.day} title={section.day.charAt(0).toUpperCase() + section.day.slice(1)}>
        <View style={{backgroundColor: colors.white, borderRadius: 14, borderWidth: 1, borderColor: colors.line, overflow: 'hidden'}}>
          {section.items.map((s, i) => <Pressable key={s.id} testID={`sale-row-${s.number}`} accessibilityRole="button" accessibilityLabel={`Venta ${saleNumber(s)}, ${s.snapshot.customer_name}, ${cop(s.total_cents)}`} onPress={() => run(async () => { setSale(await api<Sale>(`/sales/${s.id}`)); setReceipt(false); })}
            style={({pressed}) => [{flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14, minHeight: 64}, i > 0 && {borderTopWidth: 1, borderTopColor: colors.line}, pressed && {backgroundColor: colors.accentSoft}]}>
            <View style={{flex: 1, gap: 2}}>
              <Text style={{fontSize: 16, fontWeight: '700', color: colors.ink}}>Venta {saleNumber(s)}</Text>
              <Text numberOfLines={1} style={styles.small}>{time(s.created_at)} · {s.snapshot.customer_name}{admin ? ` · ${s.snapshot.seller_name}` : ''}</Text>
              <Text style={styles.small}>{s.snapshot.credit?'Venta a crédito':'Venta de contado'} · Total {cop(s.total_cents)}</Text>
              {s.snapshot.credit&&<Text style={styles.small}>{(s.snapshot.initial_paid_cents||0)>0?'Pago inicial: '+cop(s.snapshot.initial_paid_cents||0):'Sin pago inicial'}</Text>}
              {(s.payments||[]).map((p,n)=><Text key={n} style={styles.small}>{p.method==='cash'?'Efectivo':p.platform_name||'Electrónico'}: {cop(p.amount_cents)}</Text>)}
              {s.snapshot.credit&&<Text style={[styles.small,{fontWeight:'700'}]}>Saldo pendiente: {cop(s.balance_cents||0)}</Text>}
            </View>
            <View style={{alignItems: 'flex-end', gap: 4}}><Text style={[styles.money, {fontSize: 15}]}>{cop(s.total_cents)}</Text>{s.state==='ANULADA'&&<Badge text="ANULADA" tone="orange"/>}<Badge text={methodName(s)} tone="gray"/></View>
          </Pressable>)}
        </View>
      </Section>)}
      {page && list.length < page.count && <Button title={`Cargar más (${page.count - list.length})`} variant="outline" loading={busy} onPress={() => run(() => load(page.page + 1))}/>}
    </> : <>
      {closures === null && <Loading text="Cargando cierres…"/>}
      {closures?.length === 0 && <Empty icon="archive" title="Sin cierres todavía" text="Cada cierre de caja queda guardado aquí de forma permanente."/>}
      {closures?.map(c => <Card key={c.id} testID={`closure-row-${c.number}`} onPress={() => run(async () => setClosure(await api<Closure>(`/closures/${c.id}`)))}>
        <View style={styles.row}>
          <View style={{flex: 1, gap: 2}}><Text style={styles.h2}>Cierre {receiptNumber(c.number)}</Text><Text style={styles.small}>{c.session_number ? `Caja #${c.session_number} · ` : ''}{c.snapshot.opener_name} · {shortDate(c.created_at)}</Text></View>
          <Text style={styles.money}>{cop(c.snapshot.total_cents)}</Text>
        </View>
        <View style={styles.wrap}>
          <Badge tone={c.snapshot.cash_difference_cents === 0 ? 'green' : 'orange'} text={`Efectivo ${c.snapshot.cash_difference_cents === 0 ? 'cuadra' : signed(c.snapshot.cash_difference_cents)}`}/>
          <Badge tone={c.snapshot.electronic_difference_cents === 0 ? 'green' : 'orange'} text={`Electrónico ${c.snapshot.electronic_difference_cents === 0 ? 'cuadra' : signed(c.snapshot.electronic_difference_cents)}`}/>
        </View>
      </Card>)}
    </>}

    <Sheet visible={filters} onClose={() => setFilters(false)} title="Filtros" subtitle={admin?"Hoy, Ayer, 7 días y medio de pago están en la pantalla principal":"Ventas de hoy por cliente y medio de pago"} footer={<>
      <Button title="Ver resultados" size="lg" disabled={!!rangeError} onPress={() => setFilters(false)}/>
      <Button title="Quitar todos los filtros" variant="ghost" onPress={() => { clearAll(); setFilters(false); }}/>
    </>}>
      {admin&&<View style={{gap: 8}}>
        <Text style={styles.label}>Rango de fechas</Text>
        <View style={[styles.row, {alignItems: 'flex-start', gap: 10}]}>
          <View style={{flex: 1}}><Field label="Desde" kind="date" value={from} onChange={t => { setFrom(t); setPeriod('range'); }} placeholder={bogotaDay(-30)} returnKey="next"/></View>
          <View style={{flex: 1}}><Field label="Hasta" kind="date" value={to} onChange={t => { setTo(t); setPeriod('range'); }} placeholder={bogotaDay(0)}/></View>
        </View>
        {rangeError ? <Text style={styles.fieldError}>{rangeError}</Text> : <Text style={styles.hint}>Formato AAAA-MM-DD. Deja uno vacío para no limitar ese extremo.</Text>}
      </View>}
      {admin && sellers.length > 0 && <View style={{gap: 8}}><Text style={styles.label}>Vendedor</Text><Choice items={[{id: '', name: 'Todos'}, ...sellers]} value={seller} onChange={setSeller}/></View>}
      <View style={{gap: 8}}>
        <Text style={styles.label}>Cliente{customer ? `: ${customerName(customer)}` : ''}</Text>
        <SearchBar value={customerSearch} onChange={setCustomerSearch} placeholder="Buscar cliente"/>
        <Choice items={[{id: '', name: 'Todos'}, ...customers.filter(c => !customerSearch || normalizeSearch(c.name).includes(normalizeSearch(customerSearch))).slice(0, 20).map(c => ({id: c.id, name: c.name}))]} value={customer} onChange={setCustomer}/>
      </View>
    </Sheet>
  </Page>;
}
