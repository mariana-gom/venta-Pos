import {openDatabase} from './db.js';
import {createBackup} from './backups.js';
// Copia manual (npm run backup). En hosting con disco montado, BACKUP_DIR debe apuntar al volumen persistente (p. ej. /data/backups).
const db=openDatabase();
try{const path=await createBackup(db);console.log(`Copia consistente creada: ${path}`);}finally{db.close();}
