import {readFileSync} from 'node:fs';
import {createPostgresAdapter} from './db-adapter.mjs';
import {readInstallation} from './db-repositories.mjs';
import {requireServices,postgresKeyPath} from './runtime-config.mjs';
let adapter;
try{
 requireServices();
 adapter=createPostgresAdapter(process.env.DATABASE_URL);
 if(!(await readInstallation(adapter)).required)console.log('Instalação já concluída. Nenhuma chave disponível.');
 else{
  const key=readFileSync(postgresKeyPath(),'utf8').trim();
  if(!/^[a-f0-9]{64}$/.test(key))throw Error('Chave inválida.');
  console.log(key);
 }
}catch{console.error('Chave indisponível. Confira a configuração e inicie o LivreLocal primeiro.');process.exitCode=1;}
finally{await adapter?.close();}
