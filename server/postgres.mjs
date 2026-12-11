import pg from 'pg';
import {readFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
export const TABLES=["installation","accounts","account_names","sessions","session_devices","session_keys","session_key_challenges","listings","listing_photos","blocks","listing_reports","report_photos","community_entries","community_likes","community_reports","conversations","sealed_consents","sealed_message_ids","private_reports","moderators","moderation_events"];
export async function connectPostgres(url){
 if(!/^postgres(?:ql)?:\/\//.test(url||''))throw Error('Defina DATABASE_URL com uma URL PostgreSQL.');
 const client=new pg.Client({connectionString:url,connectionTimeoutMillis:4000,statement_timeout:30000,query_timeout:35000});
 client.on('error',()=>{});
 try{await client.connect();return client;}
 catch{await client.end().catch(()=>{});throw Error('Não foi possível conectar ao PostgreSQL.');}
}
const identifier=name=>{if(!/^[a-z_][a-z0-9_]*$/.test(name))throw Error('Identificador de banco inválido.');return '"'+name+'"';};
async function transaction(client,action){
 await client.query('BEGIN');
 try{
  await client.query('SELECT pg_advisory_xact_lock(17381922)');
  await client.query('CREATE SCHEMA IF NOT EXISTS livrelocal');
  await client.query('SET LOCAL search_path TO livrelocal, pg_catalog');
  const result=await action();
  await client.query('COMMIT');
  return result;
 }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}
}
async function schema(client){
 await client.query(await readFile(new URL('./postgres-schema.sql',import.meta.url),'utf8'));
}
export async function preparePostgres(client){await transaction(client,()=>schema(client));}
// Offline migration only. Source stays read-only, target must be empty.
// Select the imported database explicitly only after backup and verification.
export async function importSQLite(client,path){
 const source=new DatabaseSync(path,{readOnly:true});
 try{
  source.exec('BEGIN');
  const result=await transaction(client,async()=>{
   await schema(client);
   const counts={};
   for(const table of TABLES){
    const name=identifier(table);
    if((await client.query('SELECT EXISTS(SELECT 1 FROM '+name+') AS occupied')).rows[0].occupied)throw Error('Destino não vazio; importação cancelada.');
   }
   for(const table of TABLES){
    const name=identifier(table),columns=source.prepare('PRAGMA table_info('+name+')').all().map(r=>r.name);
    if(!columns.length)throw Error('Tabela ausente no SQLite: '+table);
    const cols=columns.map(identifier).join(','),slots=columns.map((_,i)=>'$'+(i+1)).join(',');
    let n=0;
    for(const row of source.prepare('SELECT '+cols+' FROM '+name).iterate()){
     await client.query('INSERT INTO '+name+' ('+cols+') VALUES ('+slots+')',columns.map(k=>row[k] instanceof Uint8Array?Buffer.from(row[k]):row[k]));
     n++;
    }
    if(BigInt((await client.query('SELECT count(*) AS n FROM '+name)).rows[0].n)!==BigInt(n))throw Error('Contagem divergente: '+table);
    counts[table]=n;
   }
   await client.query("SELECT setval(pg_get_serial_sequence('moderation_events','id'),coalesce(max(id),1),count(*)>0) FROM moderation_events");
   return counts;
  });
  source.exec('COMMIT');return result;
 }finally{source.close();}
}
