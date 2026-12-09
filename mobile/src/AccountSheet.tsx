import React, {useEffect, useState} from 'react';
import {Text, View} from 'react-native';
import {Feather} from '@expo/vector-icons';
import {Badge, Button, ListRow, Sheet, colors, initials, styles} from './ui';
import {syncSummary, useSyncStatus} from './DeviceSettings';
import {syncNow} from './offline/runtime';
import type {User} from './types';
import type {Run} from '../App';
type Props = {visible: boolean; onClose: () => void; user: User; route: {id: string; name: string} | null; run: Run; busy: boolean; onSettings: () => void; onLogout: () => void};

/**
 * Menú de cuenta desde el avatar: quién está conectado, su ruta, el estado de sincronización
 * y "Cerrar sesión" sin desplazarse. La confirmación aparece en la misma hoja (avatar → Cerrar sesión → Sí).
 */
export function AccountSheet({visible, onClose, user, route, run, busy, onSettings, onLogout}: Props) {
  const [confirming, setConfirming] = useState(false);
  const sync = useSyncStatus(), state = sync && syncSummary(sync);
  useEffect(() => { if (!visible) setConfirming(false); }, [visible]);
  const admin = user.role === 'admin';
  const pending = sync?.pending || 0;
  return <Sheet visible={visible} onClose={onClose} title="Mi cuenta" footer={confirming ? <>
      <Text style={[styles.small, {textAlign: 'center'}]}>{pending ? `Tienes ${pending} ${pending === 1 ? 'operación' : 'operaciones'} sin enviar: se conservan en este equipo y se envían al volver a entrar.` : 'Tus ventas quedan guardadas y la caja no se cierra al salir.'}</Text>
      <Button title="Sí, cerrar sesión" icon="log-out" variant="danger" size="lg" loading={busy} onPress={() => { onClose(); onLogout(); }} testID="logout-confirm"/>
      <Button title="Cancelar" variant="ghost" disabled={busy} onPress={() => setConfirming(false)}/>
    </> : <Button title="Cerrar sesión" icon="log-out" variant="outline" danger size="lg" onPress={() => setConfirming(true)} testID="logout"/>}>
    <View style={[styles.row, {justifyContent: 'flex-start', gap: 12}]}>
      <View style={{width: 52, height: 52, borderRadius: 26, backgroundColor: colors.accentDark, alignItems: 'center', justifyContent: 'center'}}><Text style={{color: 'white', fontSize: 18, fontWeight: '800'}}>{initials(user.name)}</Text></View>
      <View style={{flex: 1, minWidth: 0, gap: 3}}>
        <Text numberOfLines={1} style={styles.h2}>{user.name}</Text>
        <Text numberOfLines={1} style={styles.small}>@{user.username}{route ? ` · ${route.name}` : ''}</Text>
        <Badge text={admin ? 'Administrador' : 'Vendedor'} icon={admin ? 'shield' : 'user'} tone="accent"/>
      </View>
    </View>
    {state && <View style={[styles.row, {padding: 10, borderRadius: 10, backgroundColor: colors.subtle}]}>
      <View style={[styles.row, {justifyContent: 'flex-start', gap: 8, flex: 1}]}>
        <Feather name={state.icon} size={16} color={state.tone === 'green' ? colors.greenDark : state.tone === 'orange' ? colors.orange : colors.muted}/>
        <Text numberOfLines={2} style={[styles.body, {flex: 1, fontSize: 15}]}>{state.text}</Text>
      </View>
      <Button title="Sincronizar" size="sm" variant="secondary" disabled={busy || !!sync?.running} onPress={() => run(syncNow, 'Sincronización solicitada')}/>
    </View>}
    <ListRow icon="settings" title="Perfil y configuración" subtitle={admin ? 'Impresora, usuarios, pagos y negocio' : 'Impresora y sincronización'} onPress={() => { onClose(); onSettings(); }} testID="account-settings"/>
  </Sheet>;
}
