import express from 'express';
import {existsSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';

// Actualizaciones automáticas de la app (protocolo de expo-updates, versión 1).
// El paquete lo prepara y firma `npm run publish:update` en el computador del administrador; aquí solo se sirve.
// Estructura: updates/<runtimeVersion>/android/{manifest.json,signature.txt,files/...}
export const updatesDir=()=>resolve(process.env.UPDATES_DIR||fileURLToPath(new URL('../updates',import.meta.url)));
const SAFE=/^[A-Za-z0-9._-]{1,40}$/;

export function mountUpdates(app){
 // Públicas: el teléfono consulta antes de iniciar sesión. Solo entregan código firmado; la app rechaza lo que no lo esté.
 app.get('/api/updates/manifest',(req,res)=>{
  const runtime=String(req.get('expo-runtime-version')||req.query['runtime-version']||''),platform=String(req.get('expo-platform')||req.query.platform||'');
  if(!SAFE.test(runtime)||platform!=='android')return res.status(400).json({error:'Versión o plataforma no válida.'});
  const dir=join(updatesDir(),runtime,platform),manifestPath=join(dir,'manifest.json');
  res.set({'expo-protocol-version':'1','expo-sfv-version':'0','cache-control':'private, max-age=0'});
  if(!existsSync(manifestPath))return res.status(204).end();
  const manifest=readFileSync(manifestPath,'utf8'),signature=existsSync(join(dir,'signature.txt'))?readFileSync(join(dir,'signature.txt'),'utf8').trim():'';
  if(req.get('expo-expect-signature')&&!signature)return res.status(500).json({error:'La actualización no está firmada.'});
  const boundary='dok-'+randomUUID();
  const parts=[
   `--${boundary}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Disposition: form-data; name="manifest"\r\n${signature?`expo-signature: ${signature}\r\n`:''}\r\n${manifest}\r\n`,
   `--${boundary}\r\nContent-Type: application/json\r\nContent-Disposition: form-data; name="extensions"\r\n\r\n{"assetRequestHeaders":{}}\r\n`,
   `--${boundary}--\r\n`,
  ];
  res.status(200).type(`multipart/mixed; boundary=${boundary}`).send(parts.join(''));
 });
 // Archivos del paquete: nombres con su huella, por eso se pueden guardar en caché indefinidamente.
 app.use('/api/updates/files',express.static(updatesDir(),{immutable:true,maxAge:'365d',index:false,dotfiles:'deny',fallthrough:false,
  setHeaders:(res,path)=>{if(path.endsWith('.json')||path.endsWith('.txt'))res.set('Cache-Control','no-store');if(path.endsWith('.bundle')||path.endsWith('.hbc'))res.type('application/javascript');}}));
}
