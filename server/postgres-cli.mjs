import {connectPostgres,preparePostgres} from './postgres.mjs';
let client;
try{
 client=await connectPostgres(process.env.DATABASE_URL);
 await preparePostgres(client);
 console.log('Esquema PostgreSQL preparado.');
}catch{console.error('Não foi possível preparar o PostgreSQL.');process.exitCode=1;}
finally{await client?.end().catch(()=>{});}
