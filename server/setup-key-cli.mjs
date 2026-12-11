import {existsSync,readFileSync} from 'node:fs';
import {openStore} from './store.mjs';
import {setupRequired,setupKeyPath} from './setup.mjs';
const path=process.env.DB_PATH||'data/livrelocal.sqlite';
try{
 if(!existsSync(path))throw Error('Inicie o LivreLocal primeiro.');
 const db=openStore(path);
 try{
  if(!setupRequired(db))console.log('Instalação já concluída. Nenhuma chave disponível.');
  else{
   const key=readFileSync(setupKeyPath(path),'utf8').trim();
   if(!/^[a-f0-9]{64}$/.test(key))throw Error('Chave inválida.');
   console.log(key);
  }
 }finally{db.close();}
}catch(error){console.error(error.message);process.exitCode=1;}
