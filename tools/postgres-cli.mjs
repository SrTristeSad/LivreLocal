import {connectPostgres,preparePostgres} from '../server/postgres.mjs';
const [action,path]=process.argv.slice(2);
let client;
try{
 if(!['prepare','import'].includes(action)||action==='import'&&!path)throw Error('Uso: npm run postgres:prepare ou npm run postgres:import -- CAMINHO_SQLITE');
 client=await connectPostgres(process.env.DATABASE_URL);
 if(action==='prepare'){await preparePostgres(client);console.log('Esquema PostgreSQL preparado.');}
 else{const {importSQLite}=await import('./import-legacy.mjs');const counts=await importSQLite(client,path);console.log('Cópia concluída: '+Object.values(counts).reduce((a,b)=>a+b,0)+' registros. Nenhuma troca automática de banco.');}
}catch(e){console.error('Operação PostgreSQL falhou'+(e.message==='Destino não vazio; importação cancelada.'?': destino não vazio.':'. Verifique configuração, permissões e esquema.'));process.exitCode=1;}
finally{await client?.end().catch(()=>{});}
