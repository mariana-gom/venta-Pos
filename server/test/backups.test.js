import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,utimesSync,existsSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {openDatabase} from '../src/db.js';
import {createUser,login} from '../src/auth.js';
import {createApp} from '../src/app.js';
import {createBackup,listBackups,pruneBackups,scheduleBackups} from '../src/backups.js';

test('Copias: consistentes, una diaria automática, se conservan 14 días y solo el administrador las descarga',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'pos-backups-'));process.env.BACKUP_DIR=dir;
 const db=openDatabase(join(dir,'pos.sqlite'));
 await createUser(db,{name:'Admin',username:'backup-admin',password:'test-password-123',role:'admin'});
 await createUser(db,{name:'Vendedor',username:'backup-seller',password:'test-password-123',role:'seller'});
 // La copia abre como base válida y contiene los datos.
 const path=await createBackup(db,dir);const copy=new DatabaseSync(path,{readOnly:true});
 assert.equal(copy.prepare('SELECT count(*) n FROM users').get().n,2);assert.equal(copy.prepare('PRAGMA integrity_check').get().integrity_check,'ok');copy.close();
 // Programación: si ya hay copia de hoy no crea otra.
 const before=listBackups(dir).length;const stop=scheduleBackups(db,{dir,log:{log(){},error(){}}});await new Promise(r=>setTimeout(r,200));stop();
 assert.equal(listBackups(dir).length,before);
 // Retención: 20 días de copias antiguas → quedan las 14 más recientes (una por día).
 for(let d=1;d<=20;d++){const at=new Date(Date.now()-d*86400000),name=`pos-${at.toISOString().replaceAll(':','-')}.sqlite`;writeFileSync(join(dir,name),'x');utimesSync(join(dir,name),at,at);}
 pruneBackups(dir,14);assert.equal(listBackups(dir).length,14);assert.ok(existsSync(path));
 // API: vendedor no; administrador lista y descarga; nombres inválidos rechazados.
 const server=createApp(db).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base=`http://127.0.0.1:${server.address().port}/api`;
 const token=async u=>(await login(db,u,'test-password-123')).token;
 try{
  assert.equal((await fetch(base+'/backups',{headers:{Authorization:'Bearer '+await token('backup-seller')}})).status,403);
  const auth={Authorization:'Bearer '+await token('backup-admin')};
  const list=await (await fetch(base+"/backups",{headers:auth})).json();assert.equal(list.keep_days,14);assert.ok(list.backups.length>=14);
  const name=path.split('/').pop();const file=await fetch(base+'/backups/'+name,{headers:auth});assert.equal(file.status,200);
  assert.deepEqual(Buffer.from(await file.arrayBuffer()),readFileSync(path));
  assert.equal((await fetch(base+'/backups/..%2Fpos.sqlite',{headers:auth})).status,404);
  assert.equal((await fetch(base+'/backups',{method:'POST',headers:auth})).status,201);
 }finally{server.close();db.close();delete process.env.BACKUP_DIR;}
});
