import React,{useEffect,useRef,useState} from 'react';
import {Platform,Pressable,Switch,Text,TextInput,View,useWindowDimensions} from 'react-native';
import {forgetSavedLogin,readSavedLogin} from './credentials';
import {Feather} from '@expo/vector-icons';
import {API_URL} from './api';
import {SantaHat,Snowfall,Snowflakes,isChristmasSeason} from './Christmas';
import {Button,Card,Field,Logo,Page,colors,styles} from './ui';
export function LoginScreen({busy,onSubmit}:{busy:boolean;onSubmit:(username:string,password:string,remember:boolean)=>void}){
 const [username,setUsername]=useState(''),[password,setPassword]=useState(''),[show,setShow]=useState(false);
 // En la web la contraseña la recuerda el navegador; en Android, la app (cifrada) si se activa el interruptor.
 const canRemember=Platform.OS!=='web',[remember,setRemember]=useState(canRemember),[saved,setSaved]=useState(false);
 useEffect(()=>{void readSavedLogin().then(l=>{if(!l)return;setUsername(u=>u||l.username);if(l.password){setPassword(p=>p||l.password!);setSaved(true);}});},[]);
 const passwordRef=useRef<React.ComponentRef<typeof TextInput>>(null);
 const ready=!busy&&!!username.trim()&&!!password;
 const submit=()=>{if(ready){onSubmit(username.trim(),password,canRemember&&remember);if(!(canRemember&&remember))setPassword('');}};
 const {width,height}=useWindowDimensions();
 return <View style={{flex:1}}><Page>
  <View style={{alignItems:'center',gap:6,marginTop:16}}>
   <View style={{width:150,height:110,alignItems:'center',justifyContent:'center'}}>{isChristmasSeason()&&<Snowflakes width={150}/>}<View><Logo width={96}/>{isChristmasSeason()&&<SantaHat size={96}/>}</View></View>
   <Text accessibilityRole="header" style={[styles.title,{textAlign:'center'}]}>DOK POLLO MC</Text>
   {isChristmasSeason()&&<Text style={[styles.small,{textAlign:'center',color:'#9A3B32',fontWeight:'700',letterSpacing:0.5}]}>✦ Felices fiestas ✦</Text>}
   <Text style={[styles.muted,{textAlign:'center'}]}>Punto de venta · pollos campesinos</Text>
  </View>
  <Card style={{width:'100%',maxWidth:440,alignSelf:'center',gap:14}}>
   <Text accessibilityRole="header" style={styles.h2}>Inicia sesión</Text>
   <Field label="Usuario" value={username} onChange={setUsername} placeholder="Tu usuario" kind="plain" autoComplete="username" returnKey="next" onSubmit={()=>passwordRef.current?.focus()}/>
   <Field label="Contraseña" value={password} onChange={setPassword} secure={!show} placeholder="Tu contraseña" autoComplete={Platform.OS==='web'?'current-password':'password'} returnKey="go" inputRef={passwordRef} onSubmit={submit}
    right={<Pressable accessibilityRole="button" accessibilityLabel={show?'Ocultar contraseña':'Mostrar contraseña'} hitSlop={10} onPress={()=>setShow(!show)}><Feather name={show?'eye-off':'eye'} size={20} color={colors.muted}/></Pressable>}/>
   {canRemember&&<Pressable accessible={false} onPress={()=>setRemember(!remember)} style={[styles.row,{minHeight:48}]}>
    <View style={{flex:1,gap:2}}><Text style={styles.label}>Recordar contraseña en este equipo</Text><Text style={styles.hint}>Se guarda cifrada. Desactívalo si otras personas usan esta terminal.</Text></View>
    <Switch accessibilityLabel="Recordar contraseña en este equipo" value={remember} onValueChange={setRemember} trackColor={{true:colors.accent,false:colors.lineStrong}} thumbColor={colors.white}/>
   </Pressable>}
   <Button title="Entrar" icon="log-in" size="lg" loading={busy} disabled={!ready} onPress={submit}/>
   {saved&&<Pressable accessibilityRole="button" hitSlop={10} onPress={()=>{void forgetSavedLogin();setUsername('');setPassword('');setSaved(false);}} style={{alignSelf:'center',minHeight:44,justifyContent:'center'}}><Text style={styles.link}>Olvidar usuario y contraseña guardados</Text></Pressable>}
  </Card>
  <View style={{alignItems:'center',gap:4}}>
   <Text style={[styles.small,{textAlign:'center'}]}>¿No tienes usuario? Pídelo al administrador del negocio.</Text>
   <Text style={styles.small}>Versión {require('../app.json').expo.version}</Text>
   <Text style={[styles.small,{fontSize:11,textAlign:'center'}]}>Servidor: {API_URL}</Text>
  </View>
 </Page>{isChristmasSeason()&&<Snowfall width={width} height={height} count={18} tone="soft"/>}</View>;
}
