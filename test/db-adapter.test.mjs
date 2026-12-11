import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {openStore} from '../test-support/store.mjs';
import {sql,createSQLiteAdapter} from '../server/db-adapter.mjs';
import {readInstallation,createInitialModerator,findAccountByEmail,findAccountIdentity,sweepExpiredAsync} from '../server/db-repositories.mjs';
test('portable SQL binds all interpolated values and keeps quoted literals',()=>{
 const input="' OR 1=1 --",q=sql`SELECT '?' AS literal, ${input} AS value, ${42} AS n`;
 assert.equal(q.sqlite,"SELECT '?' AS literal, ? AS value, ? AS n");
 assert.equal(q.postgres,"SELECT '?' AS literal, $1 AS value, $2 AS n");
 assert.deepEqual(q.values,[input,42]);
});
test('async SQLite transactions serialize, rollback and bootstrap once',async()=>{
 const db=createSQLiteAdapter(openStore());
 try{
  const id=randomUUID(),now=Date.now(),data={id,email:'admin@example.test',passwordHash:'fixture',name:'Admin',now};
  assert.equal((await readInstallation(db)).required,true);
  const r=await Promise.allSettled([createInitialModerator(db,data),createInitialModerator(db,{...data,id:randomUUID()})]);
  assert.equal(r.filter(x=>x.status==='fulfilled').length,1);
  assert.equal((await findAccountByEmail(db,data.email)).created_at,now);
  assert.equal(Boolean((await findAccountIdentity(db,id)).moderator),true);
  assert.equal((await readInstallation(db)).required,false);
  await assert.rejects(db.transaction(async tx=>{await tx.run(sql`INSERT INTO sessions VALUES ('rollback',${id},${now})`);throw Error('abort');}),/abort/);
  assert.equal(await db.get(sql`SELECT 1 FROM sessions WHERE token_hash='rollback'`),undefined);
  await db.run(sql`INSERT INTO sessions VALUES ('expired',${id},${now-1})`);
  await db.run(sql`INSERT INTO sessions VALUES ('active',${id},${now+1000})`);
  assert.deepEqual(await sweepExpiredAsync(db,now),{sessions:1,listings:0,community:0,conversations:0});
  assert.equal((await db.all(sql`SELECT token_hash FROM sessions`))[0].token_hash,'active');
 }finally{await db.close();}
});
