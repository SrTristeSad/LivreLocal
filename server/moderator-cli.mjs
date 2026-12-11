import {openStore} from './store.mjs';
import {createPostgresAdapter,createSQLiteAdapter,sql} from './db-adapter.mjs';
import {databaseMode} from './runtime-config.mjs';
const [action,id]=process.argv.slice(2);
let db;
try{
 if(!['grant','revoke'].includes(action)||!id||! /^[0-9a-f-]{36}$/.test(id))throw Error('Uso: npm run moderator -- grant|revoke UUID_DA_CONTA');
 db=databaseMode()==='postgres'?createPostgresAdapter(process.env.DATABASE_URL):createSQLiteAdapter(openStore(process.env.DB_PATH||'data/livrelocal.sqlite'));
 await db.transaction(async tx=>{
  if(!await tx.get(sql`SELECT 1 FROM accounts WHERE id=${id}`))throw Object.assign(Error('Conta não encontrada.'),{safe:true});
  if(action==='grant')await tx.run(sql`INSERT INTO moderators(account_id) VALUES (${id}) ON CONFLICT(account_id) DO NOTHING`);
  else await tx.run(sql`DELETE FROM moderators WHERE account_id=${id}`);
 },{authLock:true});
 console.log(action==='grant'?'Permissão concedida.':'Permissão revogada.');
}catch(error){console.error(error.safe?error.message:'Não foi possível alterar a permissão. Confira o banco e o comando.');process.exitCode=1;}
finally{await db?.close();}
