import React, {useEffect, useRef, useState} from 'react';
import {AppState, Pressable, Text, View} from 'react-native';
import * as Updates from 'expo-updates';
import {Feather} from '@expo/vector-icons';
import {colors, styles} from './ui';

const EVERY = 3 * 60 * 60 * 1000;
/**
 * Actualizaciones automáticas: la app descarga en segundo plano la versión nueva (firmada) y avisa.
 * Nunca reinicia sola: la persona elige el momento para no interrumpir una venta.
 */
export function UpdateBanner() {
  const [ready, setReady] = useState(false), [applying, setApplying] = useState(false);
  const last = useRef(0), checking = useRef(false);
  useEffect(() => {
    if (!Updates.isEnabled || __DEV__) return;
    const check = async () => {
      if (checking.current || Date.now() - last.current < 10 * 60 * 1000) return;
      checking.current = true; last.current = Date.now();
      try { const r = await Updates.checkForUpdateAsync(); if (r.isAvailable && (await Updates.fetchUpdateAsync()).isNew) setReady(true); }
      catch { /* Sin conexión o servidor sin paquete: se vuelve a intentar más tarde. */ }
      finally { checking.current = false; }
    };
    void check();
    const sub = AppState.addEventListener('change', s => { if (s === 'active') void check(); });
    const timer = setInterval(() => void check(), EVERY);
    return () => { sub.remove(); clearInterval(timer); };
  }, []);
  if (!ready) return null;
  return <View accessibilityLiveRegion="polite" style={{flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, paddingHorizontal: 12, backgroundColor: colors.accentSoft, borderBottomWidth: 1, borderBottomColor: colors.accentLine}}>
    <Feather name="download-cloud" size={16} color={colors.accentDark}/>
    <Text style={[styles.small, {flex: 1, color: colors.accentDark, fontWeight: '600'}]}>Hay una actualización lista. Reinicia cuando termines la venta.</Text>
    <Pressable accessibilityRole="button" accessibilityLabel="Reiniciar para actualizar" disabled={applying} hitSlop={8} onPress={() => { setApplying(true); void Updates.reloadAsync().catch(() => setApplying(false)); }}
      style={{minHeight: 36, paddingHorizontal: 12, borderRadius: 999, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center'}}>
      <Text style={{color: 'white', fontWeight: '700', fontSize: 13}}>{applying ? 'Reiniciando…' : 'Reiniciar'}</Text>
    </Pressable>
  </View>;
}
