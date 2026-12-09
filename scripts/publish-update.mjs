// Prepara y firma una actualización automática de la app para las terminales con la misma versión nativa.
// Uso: npm run publish:update   → luego subir a GitHub para que Coolify la publique.
import {execFileSync} from 'node:child_process';
import {createHash,createPrivateKey,sign} from 'node:crypto';
import {cpSync,existsSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {dirname,extname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const API=process.env.EXPO_PUBLIC_API_URL||'https://backend-pos.dromos.co';
const keyPath=process.env.UPDATES_PRIVATE_KEY||join(root,'secrets/updates-keys/private-key.pem');
if(!existsSync(keyPath)){console.error(`Falta la llave privada de firma: ${keyPath}. Sin ella las terminales rechazan la actualización.`);process.exit(1);}
const app=JSON.parse(readFileSync(join(root,'mobile/app.json'),'utf8')).expo;const runtime=app.runtimeVersion;
if(typeof runtime!=='string'||!/^[A-Za-z0-9._-]{1,40}$/.test(runtime)){console.error('mobile/app.json necesita runtimeVersion fijo (por ejemplo "dok-1").');process.exit(1);}
const out=join(root,'tmp','update-export');rmSync(out,{recursive:true,force:true});
console.log(`Exportando la app para Android (versión nativa ${runtime}, servidor ${API})…`);
execFileSync('npm',['exec','-w','mobile','--','expo','export','--platform','android','--output-dir',out,'--clear'],{cwd:root,env:{...process.env,EXPO_PUBLIC_API_URL:API,NODE_ENV:'production'},stdio:'inherit'});
const meta=JSON.parse(readFileSync(join(out,'metadata.json'),'utf8')).fileMetadata.android;
const target=join(root,'server','updates',runtime,'android');rmSync(target,{recursive:true,force:true});mkdirSync(join(target,'files'),{recursive:true});
const TYPES={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',svg:'image/svg+xml',ttf:'font/ttf',otf:'font/otf',json:'application/json'};
const describe=(path,contentType,fileExtension)=>{
 const data=readFileSync(join(out,path));mkdirSync(dirname(join(target,'files',path)),{recursive:true});cpSync(join(out,path),join(target,'files',path));
 return {hash:createHash('sha256').update(data).digest('base64url'),key:createHash('md5').update(data).digest('hex'),contentType,fileExtension,url:`${API}/api/updates/files/${runtime}/android/files/${path}`};
};
const launchAsset=describe(meta.bundle,'application/javascript','.bundle');
const assets=meta.assets.map(a=>describe(a.path,TYPES[a.ext]||'application/octet-stream','.'+a.ext));
const config=JSON.parse(execFileSync('npm',['exec','-w','mobile','--','expo','config','--type','public','--json'],{cwd:root,env:{...process.env,EXPO_PUBLIC_API_URL:API}}).toString());
// Identificador estable derivado del contenido: publicar dos veces lo mismo no fuerza otra descarga.
const digest=createHash('sha256').update(JSON.stringify({launchAsset,assets,runtime})).digest('hex');
const id=`${digest.slice(0,8)}-${digest.slice(8,12)}-4${digest.slice(13,16)}-${(8+parseInt(digest[16],16)%4).toString(16)}${digest.slice(17,20)}-${digest.slice(20,32)}`;
const manifest=JSON.stringify({id,createdAt:new Date().toISOString(),runtimeVersion:runtime,launchAsset,assets,metadata:{},extra:{expoClient:config}});
const signature=sign('sha256',Buffer.from(manifest,'utf8'),createPrivateKey(readFileSync(keyPath))).toString('base64');
writeFileSync(join(target,'manifest.json'),manifest);writeFileSync(join(target,'signature.txt'),`sig="${signature}", keyid="main"`);
console.log(`Actualización ${id} lista en server/updates/${runtime}/android (versión ${app.version}, ${assets.length} archivos).`);
console.log('Súbela a GitHub: al desplegar el servidor, las terminales la descargan al abrir la app y la aplican al reiniciarla.');
