import {dirname,join,resolve} from 'node:path';
import {backup} from 'node:sqlite';
import {mkdirSync,cpSync,existsSync,chmodSync,readdirSync,statSync,rmSync,createReadStream} from 'node:fs';
import {admin} from './auth.js';
import {audit} from './db.js';

// Copias de seguridad de la base. En Coolify BACKUP_DIR apunta al volumen persistente (/data/backups).
export const backupDir=()=>resolve(process.env.BACKUP_DIR||'./backups');
export const KEEP_DAYS=Number(process.env.BACKUP_KEEP_DAYS||14);
const NAME=/^pos-(\d{4}-\d{2}-\d{2})T[\d-]+(?:\.\d+)?Z\.sqlite$/;
const bogotaDay=(date=new Date())=>new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'America/Bogota'}).format(date);

/** Copia consistente (API de backup de SQLite, segura con la base en uso) más las evidencias de gastos. */
export async function createBackup(db,dir=backupDir()){
 mkdirSync(dir,{recursive:true});
 const path=join(dir,`pos-${new Date().toISOString().replaceAll(':','-')}.sqlite`);
 await backup(db,path);chmodSync(path,0o600);
 const evidence=process.env.EXPENSE_FILES_DIR||join(dirname(db.prepare('PRAGMA database_list').get().file),'expense-evidence');
 if(existsSync(evidence)){cpSync(evidence,path+'.files',{recursive:true});chmodSync(path+'.files',0o700);}
 return path;
}

export function listBackups(dir=backupDir()){
 if(!existsSync(dir))return [];
 return readdirSync(dir).filter(n=>NAME.test(n)).map(name=>{const s=statSync(join(dir,name));return {name,size:s.size,created_at:s.mtime.toISOString()};}).sort((a,b)=>b.name.localeCompare(a.name));
}

/** Conserva la copia más reciente de cada uno de los últimos KEEP_DAYS días (hora de Colombia); borra el resto. */
export function pruneBackups(dir=backupDir(),keepDays=KEEP_DAYS){
 const keep=new Set(),days=new Set();
 for(const b of listBackups(dir)){const day=bogotaDay(new Date(b.created_at));if(days.has(day))continue;if(days.size>=keepDays)break;days.add(day);keep.add(b.name);}
 for(const b of listBackups(dir))if(!keep.has(b.name)){rmSync(join(dir,b.name),{force:true});rmSync(join(dir,b.name+'.files'),{recursive:true,force:true});}
}

/** Copia diaria automática: al arrancar y cada hora revisa si ya existe la copia de hoy; si no, la crea. */
export function scheduleBackups(db,{dir=backupDir(),every=60*60*1000,log=console}={}){
 let running=false;
 const tick=async()=>{
  if(running)return;running=true;
  try{if(!listBackups(dir).some(b=>bogotaDay(new Date(b.created_at))===bogotaDay())){const path=await createBackup(db,dir);log.log(`Copia diaria creada: ${path}`);}pruneBackups(dir);}
  catch(error){log.error(`No se pudo crear la copia diaria: ${error.message}`);}
  finally{running=false;}
 };
 void tick();const timer=setInterval(()=>void tick(),every);timer.unref?.();
 return ()=>clearInterval(timer);
}

/** Solo administradores: consultar, crear y descargar copias. */
export function mountBackups(app,db){
 app.get('/api/backups',admin,(req,res)=>res.json({keep_days:KEEP_DAYS,backups:listBackups()}));
 app.post('/api/backups',admin,async(req,res,next)=>{try{const path=await createBackup(db);pruneBackups();audit(db,req.user.id,'backup.create','backup',{});res.status(201).json(listBackups().find(b=>path.endsWith(b.name)));}catch(e){next(e);}});
 app.get('/api/backups/:name',admin,(req,res)=>{
  const name=String(req.params.name);
  if(!NAME.test(name)||!listBackups().some(b=>b.name===name))return res.status(404).json({error:'Copia no encontrada.'});
  audit(db,req.user.id,'backup.download','backup',{name});
  res.setHeader('Content-Type','application/vnd.sqlite3');res.setHeader('Content-Disposition',`attachment; filename="${name}"`);
  createReadStream(join(backupDir(),name)).pipe(res);
 });
}
