import React, {useEffect, useRef, useState} from 'react';
import {AccessibilityInfo, Animated, Platform, Pressable, Text, View, useWindowDimensions} from 'react-native';
import {Feather} from '@expo/vector-icons';
import {colors, styles} from './ui';

/**
 * Temporada navideña: del 1 de diciembre al 6 de enero (Reyes), en hora de Colombia.
 * Fuera de esas fechas ningún adorno se muestra; no hay que desactivar nada a mano.
 */
export function isChristmasSeason(now = new Date()) {
  const [month, day] = new Intl.DateTimeFormat('en-CA', {month: '2-digit', day: '2-digit', timeZone: 'America/Bogota'}).format(now).split('-').map(Number);
  return month === 12 || (month === 1 && day <= 6);
}
export const christmas = {red: '#C62B37', green: '#1F6B45', gold: '#D9A23A', snow: '#FFFFFF'};
const BULBS = [christmas.red, christmas.gold, christmas.green, colors.accent];

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => { void AccessibilityInfo.isReduceMotionEnabled().then(setReduced).catch(() => undefined); }, []);
  return reduced;
}

const native = Platform.OS !== 'web';
/** Reloj compartido de las luces: recorre 0→4 en bucle; cada grupo de bombillos se enciende en su cuarto del ciclo (efecto persecución). */
function useChase(reduced: boolean, duration = 2200) {
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(Animated.timing(t, {toValue: 4, duration, easing: (x: number) => x, useNativeDriver: native}));
    loop.start(); return () => { loop.stop(); t.setValue(0); };
  }, [t, reduced, duration]);
  return t;
}
const pulse = (t: Animated.Value, group: number, low: number, high: number) =>
  t.interpolate({inputRange: [0, group, group + 0.5, group + 1.2, 4.2].map(v => Math.min(v, 4.2)), outputRange: [low, low, high, low, low], extrapolate: 'clamp'});

/** Un bombillo con halo de luz: el halo crece y se ilumina cuando le toca encenderse. */
function Bulb({color, t, group, reduced, size = 1}: {color: string; t: Animated.Value; group: number; reduced: boolean; size?: number}) {
  const glow = reduced ? 0.3 : pulse(t, group, 0.08, 0.45), body = reduced ? 1 : pulse(t, group, 0.55, 1);
  const scale = reduced ? 1 : pulse(t, group, 0.75, 1.05);
  const bw = 7 * size, bh = 10 * size, halo = 15 * size, center = 3 * size + bh / 2;
  return <View style={{width: halo + 4, height: center + halo / 2, alignItems: 'center'}}>
    <Animated.View style={{position: 'absolute', top: center - halo / 2, width: halo, height: halo, borderRadius: halo / 2, backgroundColor: color, opacity: glow, transform: [{scale}]}}/>
    <View style={{width: 4 * size, height: 3 * size, backgroundColor: '#5E6B63', borderRadius: 1}}/>
    <Animated.View style={{width: bw, height: bh, borderRadius: bw / 2, backgroundColor: color, opacity: body, marginTop: -0.5}}>
      <View style={{position: 'absolute', top: bh * 0.18, left: bw * 0.22, width: bw * 0.28, height: bh * 0.3, borderRadius: bw, backgroundColor: 'rgba(255,255,255,0.75)'}}/>
    </Animated.View>
  </View>;
}

/** Guirnalda de luces bajo la cabecera: hilo con leve caída y bombillos que se encienden en secuencia, con halo. Quieta si el equipo pide menos movimiento. */
export function Garland() {
  const {width} = useWindowDimensions();
  const reduced = useReducedMotion(), t = useChase(reduced);
  const count = Math.max(9, Math.floor(Math.min(width, 720) / 24));
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{height: 22, backgroundColor: colors.white, overflow: 'hidden', borderBottomWidth: 1, borderBottomColor: colors.line}}>
    <View style={{position: 'absolute', left: 0, right: 0, top: 2, height: 1.5, backgroundColor: '#4F6B5A'}}/>
    <View style={{flexDirection: 'row', justifyContent: 'space-around', paddingHorizontal: 2}}>
      {Array.from({length: count}, (_, i) => <View key={i} style={{marginTop: i % 2 ? 2 : 0}}><Bulb color={BULBS[i % BULBS.length]} t={t} group={i % 4} reduced={reduced}/></View>)}
    </View>
  </View>;
}

/** Nieve que cae despacio. `tone` claro para fondos oscuros, gris azulado para fondos claros. */
export function Snowfall({width, height, count = 14, tone = 'light'}: {width: number; height: number; count?: number; tone?: 'light' | 'soft'}) {
  const reduced = useReducedMotion();
  const flakes = useRef(Array.from({length: count}, (_, i) => ({
    x: ((i * 37) % 100) / 100, size: 8 + ((i * 7) % 9), duration: 6500 + ((i * 1300) % 5000), delay: (i * 700) % 6000, drift: ((i % 3) - 1) * 14,
    y: new Animated.Value(0),
  }))).current;
  useEffect(() => {
    if (reduced) return;
    const loops = flakes.map(f => Animated.loop(Animated.sequence([Animated.delay(f.delay), Animated.timing(f.y, {toValue: 1, duration: f.duration, easing: (x: number) => x, useNativeDriver: native}), Animated.timing(f.y, {toValue: 0, duration: 0, useNativeDriver: native})])));
    loops.forEach(l => l.start()); return () => loops.forEach(l => l.stop());
  }, [flakes, reduced]);
  const color = tone === 'light' ? 'rgba(255,255,255,0.9)' : '#97AEC4';
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{position: 'absolute', left: 0, top: 0, width, height, overflow: 'hidden'}}>
    {flakes.map((f, i) => <Animated.Text key={i} style={{position: 'absolute', left: f.x * width, top: -16, fontSize: f.size, color, opacity: reduced ? 0.7 : f.y.interpolate({inputRange: [0, 0.1, 0.85, 1], outputRange: [0, 1, 1, 0]}),
      transform: [{translateY: reduced ? ((i * 53) % 100) / 100 * height : f.y.interpolate({inputRange: [0, 1], outputRange: [0, height + 20]})}, {translateX: reduced ? 0 : f.y.interpolate({inputRange: [0, 0.5, 1], outputRange: [0, f.drift, 0]})}]}}>❄</Animated.Text>)}
  </View>;
}

/** Gorro navideño dibujado sobre el logo del pollo (sin tocar el logo original). `size` es el ancho del logo. */
export function SantaHat({size}: {size: number}) {
  // Se apoya en la esquina superior derecha del logo, como el gorro sobre un ícono de app.
  const w = size * 0.44, h = size * 0.34;
  return <View pointerEvents="none" style={{position: 'absolute', top: -h * 0.6, left: size * 0.64, width: w, height: h + w * 0.2, transform: [{rotate: '24deg'}]}}>
    {/* Copa roja */}
    <View style={{position: 'absolute', bottom: h * 0.18, left: w * 0.08, width: 0, height: 0, borderLeftWidth: w * 0.42, borderRightWidth: w * 0.42, borderBottomWidth: h * 0.82, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: christmas.red}}/>
    {/* Borde blanco */}
    <View style={{position: 'absolute', bottom: 0, left: 0, width: w, height: h * 0.3, borderRadius: h * 0.15, backgroundColor: christmas.snow, borderWidth: 0.5, borderColor: '#E4E2DD'}}/>
    {/* Pompón */}
    <View style={{position: 'absolute', top: -w * 0.06, left: w * 0.38, width: w * 0.26, height: w * 0.26, borderRadius: w * 0.13, backgroundColor: christmas.snow, borderWidth: 0.5, borderColor: '#E4E2DD'}}/>
  </View>;
}

/** Tarjeta de temporada en Inicio: vino tinto con guirnalda propia, nieve cayendo y estrellas que titilan. Se puede ocultar por hoy. */
let dismissedToday = '';
export function SeasonGreeting({name}: {name: string}) {
  const today = new Date().toDateString();
  const [hidden, setHidden] = useState(dismissedToday === today), [box, setBox] = useState({width: 0, height: 0});
  const reduced = useReducedMotion(), t = useChase(reduced, 2600);
  if (hidden) return null;
  const newYear = new Date().getMonth() === 0;
  return <View accessibilityRole="text" onLayout={e => setBox({width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height})}
    style={{borderRadius: 16, backgroundColor: '#7A1422', overflow: 'hidden', borderWidth: 1, borderColor: '#5E0F1A'}}>
    {/* Resplandor cálido en la esquina, como luz de vela */}
    <View pointerEvents="none" style={{position: 'absolute', right: -50, top: -70, width: 170, height: 170, borderRadius: 85, backgroundColor: '#A3283A', opacity: 0.5}}/>
    {box.width > 0 && <Snowfall width={box.width} height={box.height} count={10}/>}
    <View pointerEvents="none" style={{flexDirection: 'row', justifyContent: 'space-around', paddingHorizontal: 4}}>
      <View style={{position: 'absolute', left: 0, right: 0, top: 4, height: 1.5, backgroundColor: 'rgba(255,255,255,0.35)'}}/>
      {Array.from({length: 9}, (_, i) => <View key={i} style={{marginTop: i % 2 ? 2 : 0}}><Bulb color={[christmas.gold, '#FF6B6B', '#7EE0A1', '#C9A7F2'][i % 4]} t={t} group={i % 4} reduced={reduced} size={0.85}/></View>)}
    </View>
    <View style={{flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 2, paddingBottom: 14, paddingLeft: 14, paddingRight: 6}}>
      <Text style={{fontSize: 30}}>{newYear ? '✨' : '🎄'}</Text>
      <View style={{flex: 1, minWidth: 0, gap: 2}}>
        <Text style={{fontSize: 17, fontWeight: '800', color: '#F6D88E', letterSpacing: 0.2}}>{newYear ? `¡Feliz año, ${name}!` : `¡Feliz Navidad, ${name}!`}</Text>
        <Text style={{fontSize: 13, lineHeight: 18, color: '#F7E6E8'}}>{newYear ? 'Que este año venga lleno de buenas ventas.' : 'Que esta temporada llegue cargada de buenas ventas.'}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Ocultar saludo de temporada" hitSlop={10} onPress={() => { dismissedToday = today; setHidden(true); }} style={{width: 40, height: 40, alignItems: 'center', justifyContent: 'center'}}>
        <Feather name="x" size={18} color="#F7E6E8"/>
      </Pressable>
    </View>
  </View>;
}

/** Copos discretos alrededor del logo en la pantalla de acceso. */
export function Snowflakes({width}: {width: number}) {
  const flakes = [{x: 0.0, y: 0.12, s: 14}, {x: 0.9, y: 0.2, s: 12}, {x: 0.92, y: 0.56, s: 16}, {x: 0.04, y: 0.5, s: 11}];
  return <View pointerEvents="none" style={{position: 'absolute', left: 0, top: 0, width, height: width * 0.7}}>
    {flakes.map((f, i) => <Text key={i} style={{position: 'absolute', left: f.x * width, top: f.y * width, fontSize: f.s, color: '#B9C9D8'}}>❄</Text>)}
  </View>;
}
