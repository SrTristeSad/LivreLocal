import {connectPostgres} from './postgres.mjs';
import {connectRedis} from './redis-presence.mjs';
let pg,redis;
try{
 pg=await connectPostgres(process.env.DATABASE_URL);
 await pg.query('SELECT 1');
 console.log('PostgreSQL: conexão aprovada.');
 redis=await connectRedis(process.env.REDIS_URL||'');
 console.log('Redis: conexão aprovada.');
}catch{console.error('Verifique DATABASE_URL, REDIS_URL, serviços e credenciais.');process.exitCode=1;}
finally{await pg?.end().catch(()=>{});redis?.disconnect();}
