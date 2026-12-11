import {expiryQueries} from '../server/db-repositories.mjs';
// Development retention only. The legacy synchronous SQLite path shares the
// same statements with the async repository; production retention is pending.
export function sweepExpired(db,now=Date.now()){
 db.exec('BEGIN IMMEDIATE');
 try{
  const counts={};
  for(const [name,q] of expiryQueries(now)){
   const result=db.prepare(q.sqlite).run(...q.values);
   if(name!=='challenges')counts[name]=result.changes;
  }
  db.exec('COMMIT');return counts;
 }catch(error){db.exec('ROLLBACK');throw error;}
}
