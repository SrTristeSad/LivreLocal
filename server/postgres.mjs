import pg from 'pg';
import {readFile} from 'node:fs/promises';
export const TABLES=["installation","accounts","account_names","sessions","session_devices","session_keys","session_key_challenges","listings","listing_photos","blocks","listing_reports","report_photos","community_entries","community_likes","community_reports","conversations","sealed_consents","sealed_message_ids","private_reports","moderators","moderation_events"];
export async function connectPostgres(url){
 if(!/^postgres(?:ql)?:\/\//.test(url||''))throw Error('Defina DATABASE_URL com uma URL PostgreSQL.');
 const client=new pg.Client({connectionString:url,connectionTimeoutMillis:4000,statement_timeout:30000,query_timeout:35000});
 client.on('error',()=>{});
 try{await client.connect();return client;}
 catch{await client.end().catch(()=>{});throw Error('Não foi possível conectar ao PostgreSQL.');}
}
export const identifier=name=>{if(!/^[a-z_][a-z0-9_]*$/.test(name))throw Error('Identificador de banco inválido.');return '"'+name+'"';};
export async function transaction(client,action){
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
export async function schema(client){
 await client.query(await readFile(new URL('./postgres-schema.sql',import.meta.url),'utf8'));
}
export async function preparePostgres(client){await transaction(client,()=>schema(client));}
