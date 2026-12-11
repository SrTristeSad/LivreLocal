import {DatabaseSync} from 'node:sqlite';
import {TABLES,identifier,transaction,schema} from '../server/postgres.mjs';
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
