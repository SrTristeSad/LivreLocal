import {connectPostgres} from './postgres.mjs';
import {connectRedis} from './redis-presence.mjs';
import {requireServices} from './runtime-config.mjs';
let pg,redis;
try{
 requireServices();
}catch(error){console.error(error.message);process.exit(1);}
let failed=false;
try{
 pg=await connectPostgres(process.env.DATABASE_URL);
 await pg.query('SELECT 1');
 console.log('PostgreSQL: conexão aprovada.');
}catch{console.error('PostgreSQL: falha de conexão ou consulta. Confira DATABASE_URL, serviço e credenciais.');failed=true;}
finally{await pg?.end().catch(()=>{});}
try{
 redis=await connectRedis(process.env.REDIS_URL);
 console.log('Redis: conexão aprovada.');
}catch{console.error('Redis: falha de conexão. Confira REDIS_URL, serviço e credenciais.');failed=true;}
finally{redis?.disconnect();}
if(failed)process.exitCode=1;
