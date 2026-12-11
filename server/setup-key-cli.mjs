import {existsSync,readFileSync} from 'node:fs';
import {openStore} from './store.mjs';
import {setupRequired,setupKeyPath} from './setup.mjs';
import {createPostgresAdapter} from './db-adapter.mjs';
import {readInstallation} from './db-repositories.mjs';
import {databaseMode,postgresKeyPath} from './runtime-config.mjs';
let db,adapter;
try{
 const mode=databaseMode(),path=process.env.DB_PATH||'data/livrelocal.sqlite';
 let required,keyPath;
 if(mode==='postgres'){
  adapter=createPostgresAdapter(process.env.DATABASE_URL);
  required=(await readInstallation(adapter)).required;
  keyPath=postgresKeyPath();
 }else{
  if(!existsSync(path))throw Error('Inicie o LivreLocal primeiro.');
  db=openStore(path);required=setupRequired(db);keyPath=setupKeyPath(path);
 }
 if(!required)console.log('Instalação já concluída. Nenhuma chave disponível.');
 else{
  const key=readFileSync(keyPath,'utf8').trim();
  if(!/^[a-f0-9]{64}$/.test(key))throw Error('Chave inválida.');
  console.log(key);
 }
}catch{console.error('Chave indisponível. Confira o banco selecionado e inicie o LivreLocal primeiro.');process.exitCode=1;}
finally{db?.close();await adapter?.close();}
