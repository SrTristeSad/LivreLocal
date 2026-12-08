import {openStore} from './store.mjs';
const [action,id]=process.argv.slice(2);
if(!['grant','revoke'].includes(action)||!id||! /^[0-9a-f-]{36}$/.test(id)){
  console.error('Uso: npm run moderator -- grant|revoke UUID_DA_CONTA');
  process.exitCode=1;
}else{
  const db=openStore(process.env.DB_PATH||'data/livrelocal.sqlite');
  try{
    if(!db.prepare('SELECT 1 FROM accounts WHERE id=?').get(id))throw Error('Conta não encontrada.');
    if(action==='grant')db.prepare('INSERT OR IGNORE INTO moderators VALUES (?)').run(id);
    else db.prepare('DELETE FROM moderators WHERE account_id=?').run(id);
    console.log(action==='grant'?'Permissão concedida.':'Permissão revogada.');
  }catch(error){console.error(error.message);process.exitCode=1;}
  finally{db.close();}
}
