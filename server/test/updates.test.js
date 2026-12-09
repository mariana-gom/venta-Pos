import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDatabase} from '../src/db.js';
import {createApp} from '../src/app.js';

test('Actualizaciones: sin paquete responde 204; con paquete entrega manifiesto firmado y archivos, sin salir de la carpeta',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'pos-updates-'));process.env.UPDATES_DIR=dir;
 const db=openDatabase(':memory:');const server=createApp(db).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 const base=`http://127.0.0.1:${server.address().port}/api/updates`;
 const ask=(runtime='dok-1',extra={})=>fetch(base+'/manifest',{headers:{'expo-protocol-version':'1','expo-platform':'android','expo-runtime-version':runtime,'expo-expect-signature':'sig, keyid="main", alg="rsa-v1_5-sha256"',...extra}});
 try{
  assert.equal((await ask()).status,204);
  assert.equal((await ask('../x')).status,400);
  const target=join(dir,'dok-1','android');mkdirSync(join(target,'files','_expo'),{recursive:true});
  const manifest=JSON.stringify({id:'00000000-0000-4000-8000-000000000001',runtimeVersion:'dok-1',launchAsset:{url:'x'},assets:[]});
  writeFileSync(join(target,'manifest.json'),manifest);
  assert.equal((await ask()).status,500,'Sin firma no se entrega a una app que la exige');
  writeFileSync(join(target,'signature.txt'),'sig="abc", keyid="main"');writeFileSync(join(target,'files','_expo','entry.hbc'),'codigo');
  const r=await ask();assert.equal(r.status,200);assert.equal(r.headers.get('expo-protocol-version'),'1');assert.match(r.headers.get('content-type'),/^multipart\/mixed; boundary=/);
  const body=await r.text();assert.ok(body.includes('name="manifest"'));assert.ok(body.includes('expo-signature: sig="abc", keyid="main"'));assert.ok(body.includes(manifest));
  const file=await fetch(base+'/files/dok-1/android/files/_expo/entry.hbc');assert.equal(file.status,200);assert.equal(await file.text(),'codigo');
  assert.notEqual((await fetch(base+'/files/..%2F..%2Fetc%2Fpasswd')).status,200);
 }finally{server.close();db.close();delete process.env.UPDATES_DIR;}
});
