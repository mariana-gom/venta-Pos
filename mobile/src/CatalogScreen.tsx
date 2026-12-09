import {customerTypeLabel} from '../../server/src/customer-pricing';
import {SearchSelect} from './SearchSelect';
import React, {useEffect,useMemo, useState} from 'react';
import {Pressable, Switch, Text, View} from 'react-native';
import {Feather} from '@expo/vector-icons';
import {api} from './api';
import {Badge, Button, Choice, Confirm, Empty, Field, Header, Page, SearchBar, Segmented, Sheet, colors, cop, moneyInput, moneyToCents, normalizeMoney, normalizeSearch, parseQuantity, quantityForApi, quantityLabel, quantityText, styles} from './ui';
import type {Product, Customer, User} from './types';
import type {Run} from '../App';
type Props = {products: Product[]; customers: Customer[]; user: User; run: Run; refresh: () => Promise<void>; busy: boolean; initialTab?: 'products' | 'customers'; onBack?: () => void};
const PAGE = 40;

export function CatalogScreen({products, customers, user, run, refresh, busy, initialTab, onBack}: Props) {
  const admin = user.role === 'admin';
  const [tab, setTab] = useState<'products' | 'customers'>(initialTab || (admin ? 'products' : 'customers')), [query, setQuery] = useState(''), [status, setStatus] = useState('active'), [limit, setLimit] = useState(PAGE);
  const [nit, setNit] = useState(''), [address, setAddress] = useState('');
  const [editing, setEditing] = useState<string | null>(null), [name, setName] = useState(''), [price, setPrice] = useState(''), [unit, setUnit] = useState<'unit' | 'kg'>('unit'), [active, setActive] = useState(true), [tracks, setTracks] = useState(false), [stock, setStock] = useState(''), [city, setCity] = useState('');
  const [routes,setRoutes]=useState<{id:string;name:string;active:number}[]>([]),[customerRoute,setCustomerRoute]=useState('');useEffect(()=>{run(async()=>setRoutes(await api('/routes')));},[]);
  const [special,setSpecial]=useState(''),[wholesale,setWholesale]=useState(''),[customerType,setCustomerType]=useState('normal');
  const [codes,setCodes]=useState<{code:string;kind:'internal'|'barcode'}[]>([]);
  const [deactivate, setDeactivate] = useState<{id: string; name: string} | null>(null);
  const isProducts = tab === 'products';

  function open(item: Product | Customer | null) {
    setCustomerRoute(item&&'city' in item?item.route_id||'':routes.length===1?routes[0].id:'');
    setCodes(item&&'price_cents' in item?item.codes||[]:[]);
    setSpecial(item&&'price_cents' in item&&item.special_price_cents?moneyInput(item.special_price_cents):'');
    setWholesale(item&&'price_cents' in item&&item.wholesale_price_cents?moneyInput(item.wholesale_price_cents):'');setCustomerType(item&&'city' in item?item.customer_type||'normal':'normal');
    setEditing(item ? item.id : 'new'); setName(item?.name || '');
    if (item && 'price_cents' in item) { setPrice(moneyInput(item.price_cents)); setUnit(item.unit); setActive(!!item.active); const stock=item.global_stock_milli===undefined?item.stock_milli:item.global_stock_milli;setTracks(stock!==null);setStock(stock===null?'':quantityText(stock)); }
    else { setPrice(''); setUnit('unit'); setActive(true); setTracks(false); setStock(''); setCity(item && 'city' in item ? item.city : ''); setNit(item && 'city' in item ? item.nit || '0000000000' : '0000000000'); setAddress(item && 'city' in item ? item.address || item.city : ''); }
  }
  const priceCents = moneyToCents(price);
  // Existencias: 0 es válido (agotado); vacío con control activo no lo es.
  const stockMilli = stock.trim() === '0' ? 0 : parseQuantity(stock, unit);
  const errors = isProducts
    ? {price: price && (priceCents === null || priceCents <= 0) ? 'Escribe un precio válido, por ejemplo 12.000' : null, stock: tracks && stock && stockMilli === null ? (unit === 'unit' ? 'Solo unidades enteras' : 'Usa coma para decimales: 12,5') : null}
    : {price: null, stock: null};
  const canSave = isProducts ? codes.some(c=>c.code.trim()) && !!name.trim() && priceCents !== null && priceCents > 0 && (!wholesale.trim()||!!moneyToCents(wholesale)) && (!(special.trim()||wholesale.trim())||!!moneyToCents(special.trim()||wholesale)) : !!name.trim() && !!city.trim()&&!!customerRoute;
  async function save() {
    const body = isProducts ? {code:codes[0]?.code.trim(),name:name.trim(),price:normalizeMoney(price),wholesale_price:wholesale.trim()?normalizeMoney(wholesale):null,special_price:(special.trim()||wholesale.trim())?normalizeMoney(special.trim()||wholesale):null,unit,active,expected_updated_at:products.find(p=>p.id===editing)?.updated_at} : {name:name.trim(),city:city.trim(),nit:nit.trim()||'0000000000',address:address.trim()||city.trim(),customer_type:customerType,route_id:customerRoute};
    await api(`/${tab}${editing && editing !== 'new' ? '/' + editing : ''}`, editing === 'new' ? 'POST' : 'PUT', body);
    setEditing(null); await refresh();
  }

  const list = useMemo(() => {
    const q = normalizeSearch(query);
    if (isProducts) return products.filter(p => (status === 'all' || (status === 'active' ? !!p.active : !p.active)) && (!q || (normalizeSearch(p.name).includes(q)||p.codes?.some(c=>normalizeSearch(c.code).includes(q)))));
    return customers.filter(c => !q || normalizeSearch(c.name).includes(q) || normalizeSearch(c.city).includes(q));
  }, [products, customers, query, status, isProducts]);
  const canCreate = admin || !isProducts;

  return <Page onRefresh={() => run(refresh)}>
    <Header title="Catálogo" onBack={onBack} backLabel="Volver a Más"/>
    <Segmented items={[{id: 'products', name: `Productos (${products.filter(p => p.active).length})`}, {id: 'customers', name: `Clientes (${customers.length})`}]} value={tab} onChange={v => { setTab(v as typeof tab); setQuery(''); setLimit(PAGE); }} testID="catalog-tabs"/>
    <View style={[styles.row, {gap: 8}]}>
      <View style={{flex: 1}}><SearchBar value={query} onChange={t => { setQuery(t); setLimit(PAGE); }} placeholder={isProducts ? 'Buscar producto' : 'Buscar cliente o ciudad'}/></View>
      {canCreate && <Button title="Nuevo" icon="plus" onPress={() => open(null)} testID="catalog-new" style={{paddingHorizontal: 14}}/>}
    </View>
    {isProducts && admin && <Choice items={[{id: 'active', name: 'Disponibles'}, {id: 'inactive', name: 'Inactivos'}, {id: 'all', name: 'Todos'}]} value={status} onChange={setStatus}/>}
    {list.length === 0 && <Empty icon={isProducts ? 'package' : 'users'} title={query ? 'Sin resultados' : isProducts ? 'Aún no hay productos' : 'Aún no hay clientes'}
      text={query ? `No encontramos “${query}”.` : isProducts ? (admin ? 'Crea tu primer producto con el botón Nuevo.' : 'Un administrador debe crear los productos.') : 'Crea clientes aquí o directamente desde una venta.'}
      action={!query && canCreate ? (isProducts ? 'Crear producto' : 'Crear cliente') : undefined} onAction={() => open(null)}/>}
    <View style={{gap: 8}}>
      {list.slice(0, limit).map(item => {
        const p = 'price_cents' in item ? item : null;
        const editable = admin;
        return <Pressable key={item.id} testID={`catalog-${item.name}`} accessibilityRole={editable ? 'button' : undefined} accessibilityLabel={editable ? `Editar ${item.name}` : item.name} disabled={!editable} onPress={() => open(item)}
          style={({pressed}) => [{flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.white, borderRadius: 14, borderWidth: 1, borderColor: colors.line, paddingVertical: 12, paddingHorizontal: 14, minHeight: 62}, pressed && {backgroundColor: colors.subtle}, p && !p.active && {opacity: 0.6}]}>
          <View style={{width: 40, height: 40, borderRadius: 12, backgroundColor: colors.subtle, alignItems: 'center', justifyContent: 'center'}}>
            {p ? <Text style={{fontSize: 12, fontWeight: '900', color: p.unit === 'kg' ? colors.text : colors.ink}}>{p.unit === 'kg' ? 'KG' : 'UND'}</Text> : <Text style={{fontSize: 16, fontWeight: '800', color: colors.ink}}>{item.name[0]?.toUpperCase()}</Text>}
          </View>
          <View style={{flex: 1, gap: 3}}>
            <Text numberOfLines={2} style={{fontSize: 15, fontWeight: '700', color: colors.ink}}>{item.name}</Text>
            {p ? <View style={[styles.row, {justifyContent: 'flex-start', gap: 8, flexWrap: 'wrap'}]}>
              <Text style={[styles.money, {fontSize: 14, color: colors.ink}]}>{cop(p.price_cents)}<Text style={styles.small}>/{p.unit === 'kg' ? 'kg' : 'und'}</Text></Text>
              <Text style={[styles.small, p.stock_milli === 0 && {color: colors.red, fontWeight: '700'}]}>{p.stock_milli === null ? 'Inventario por ruta' : p.stock_milli === 0 ? 'Agotado' : `Stock: ${quantityLabel(p.stock_milli, p.unit)}`}</Text>
              {!p.active && <Badge text="Inactivo" tone="gray"/>}
            </View> : <Text style={styles.small}><Feather name="map-pin" size={12}/> {(item as Customer).city} · {customerTypeLabel((item as Customer).customer_type)}</Text>}
          </View>
          {editable && <Feather name="chevron-right" size={20} color={colors.muted}/>}
        </Pressable>;
      })}
    </View>
    {list.length > limit && <Button title={`Ver más (${list.length - limit})`} variant="outline" onPress={() => setLimit(limit + PAGE)}/>}
    {!admin && isProducts && <Text style={[styles.small, {textAlign: 'center'}]}>Solo un administrador puede crear o editar productos.</Text>}

    <Sheet visible={!!editing} onClose={() => setEditing(null)} title={`${editing === 'new' ? 'Nuevo' : 'Editar'} ${isProducts ? 'producto' : 'cliente'}`}
      footer={<>
        <Button title="Guardar" icon="check" size="lg" disabled={busy || !canSave} loading={busy} onPress={() => run(save, isProducts ? 'Producto guardado' : 'Cliente guardado')} testID="catalog-save"/>
        {admin && editing && editing !== 'new' && (!isProducts || active) && <Button title={`Desactivar ${isProducts ? 'producto' : 'cliente'}`} icon="slash" variant="ghost" onPress={() => { setDeactivate({id: editing, name}); setEditing(null); }}/>}
      </>}>
      <Field label="Nombre" kind={isProducts ? 'text' : 'name'} value={name} onChange={setName} placeholder={isProducts ? 'Ej. Pechuga de pollo' : 'Ej. Manuel Rodríguez'} autoFocus={editing === 'new'} testID="catalog-name"/>
      {isProducts ? <>
        <Field label="Código" value={codes[0]?.code||''} onChange={v=>setCodes([{code:v,kind:'internal'}])} placeholder="Código interno o de barras"/>
        <View style={{gap: 6}}><Text style={styles.label}>¿Cómo se vende?</Text>
          <Segmented items={[{id: 'unit', name: 'Por unidad'}, {id: 'kg', name: 'Por kilogramo'}]} value={unit} onChange={v => setUnit(v as 'unit' | 'kg')}/>
          {editing !== 'new' && <Text style={styles.hint}>Si el producto ya tiene ventas, conserva su unidad. Para cambiarla, crea otro producto.</Text>}
        </View>
        <Field label={unit === 'kg' ? 'Precio normal por kilogramo' : 'Precio normal por unidad'} kind="decimal" prefix="$" value={price} onChange={setPrice} placeholder="0" error={errors.price} hint={priceCents ? `${cop(priceCents)} por ${unit === 'kg' ? 'kg' : 'unidad'}` : undefined} testID="catalog-price"/>
        <Field label="Precio mayorista por KG o unidad" kind="decimal" prefix="$" value={wholesale} onChange={setWholesale} hint="Independiente del precio normal. Obligatorio para vender a mayoristas."/>
        <Field label="Precio especial por KG o unidad" kind="decimal" prefix="$" value={special} onChange={setSpecial} placeholder={wholesale||'Precio especial'} hint="Inicialmente usa el mayorista. Puedes cambiarlo de forma independiente."/>
        <Text style={styles.hint}>Las existencias se entregan y ajustan en Rutas.</Text>
        <View style={[styles.row, {paddingVertical: 4}]}>
          <View style={{flex: 1}}><Text style={styles.label}>Disponible para la venta</Text><Text style={styles.hint}>Los inactivos no aparecen en Vender; su historial se conserva.</Text></View>
          <Switch accessibilityLabel="Disponible para la venta" value={active} onValueChange={setActive} trackColor={{true: colors.accent, false: colors.lineStrong}} thumbColor={colors.white}/>
        </View>
      </> : <><SearchSelect label="Ruta del cliente (obligatoria)" items={routes.filter(r=>r.active)} value={customerRoute} onChange={setCustomerRoute}/><Text style={styles.label}>Tipo de cliente (obligatorio)</Text><Choice items={[{id:'normal',name:'Normal'},{id:'wholesale',name:'Mayorista'},{id:'special',name:'Especial'}]} value={customerType} onChange={setCustomerType}/><Field label="NIT o cédula" kind="plain" value={nit} onChange={setNit} placeholder="0000000000" hint="Si no lo tienes, deja 0000000000 y cámbialo después." error={nit && !/^[0-9A-Za-z .-]*$/.test(nit) ? 'Usa solo números, letras, puntos y guiones.' : null} testID="catalog-nit"/><Field label="Ciudad o municipio" kind="name" value={city} onChange={setCity} placeholder="Ej. El Rosal" testID="catalog-city"/><Field label="Dirección" value={address} onChange={setAddress} placeholder={city.trim() || 'Ej. Calle 10 # 5-20'} hint="Si la dejas vacía, se usa la ciudad o municipio." testID="catalog-address"/></>}
    </Sheet>
    <Confirm visible={!!deactivate} title={`¿Desactivar “${deactivate?.name}”?`} message={isProducts ? 'Dejará de aparecer en Vender. Las ventas anteriores no cambian y puedes reactivarlo después.' : 'Dejará de aparecer en la lista de clientes. Las ventas anteriores conservan su nombre.'}
      confirmText="Desactivar" danger busy={busy} onCancel={() => setDeactivate(null)}
      onConfirm={() => run(async () => { await api(`/${tab}/${deactivate!.id}`, 'DELETE'); setDeactivate(null); setEditing(null); await refresh(); }, 'Desactivado; historial conservado')}/>
  </Page>;
}
