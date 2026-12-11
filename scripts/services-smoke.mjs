import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {connectPostgres,preparePostgres,importSQLite,TABLES} from '../server/postgres.mjs';
import {connectRedis,createRedisPresence} from '../server/redis-presence.mjs';
import {makeServer} from '../server/index.mjs';
import {sql,createPostgresAdapter} from '../server/db-adapter.mjs';
import {createAsyncAuthRepository} from '../server/auth-repository.mjs';
import {exerciseAuthRepository} from './auth-repository-check.mjs';
import {createAsyncListingRepository} from '../server/listing-repository.mjs';
import {exerciseListingRepository} from './listing-repository-check.mjs';
import {createAsyncCommunityRepository} from '../server/community-repository.mjs';
import {exerciseCommunityRepository} from './community-repository-check.mjs';
import {findAccountByEmail,findAccountIdentity,readInstallation,sweepExpiredAsync,createInitialModerator} from '../server/db-repositories.mjs';
const dir=mkdtempSync(join(tmpdir(),'ll-services-')),path=join(dir,'db.sqlite'),now=Date.now(),a=randomUUID(),b=randomUUID(),listing=randomUUID(),conv=randomUUID();
let pg,redis,server,adapter;
try{
 const db=openStore(path);
 db.prepare('INSERT INTO accounts VALUES (?,?,?,?)').run(a,'a@example.test','fixture',now);
 db.prepare('INSERT INTO accounts VALUES (?,?,?,?)').run(b,'b@example.test','fixture',now);
 db.prepare('INSERT INTO listings VALUES (?,?,?,?,?,?,?,?,?,?)').run(listing,a,'amizades','Teste','Descricao','BA','Salvador',now,now+86400000,'approved');
 db.prepare('INSERT INTO listing_photos VALUES (?,?)').run(listing,Buffer.from([1,2,3]));
 db.prepare('INSERT INTO conversations VALUES (?,?,?,?,?,?,?,?,?)').run(conv,a,b,listing,'Teste','Pessoa','accepted',now,now+86400000);
 db.close();
 pg=await connectPostgres(process.env.DATABASE_URL);await preparePostgres(pg);
 const counts=await importSQLite(pg,path);assert.equal(counts.accounts,2);assert.equal(Object.keys(counts).length,TABLES.length);
 assert.deepEqual((await pg.query('SELECT jpeg FROM livrelocal.listing_photos WHERE listing_id=$1',[listing])).rows[0].jpeg,Buffer.from([1,2,3]));
 assert.equal((await pg.query('SELECT created_at FROM livrelocal.accounts WHERE id=$1',[a])).rows[0].created_at,String(now));
 await assert.rejects(importSQLite(pg,path),/Destino não vazio/);
 await pg.query('INSERT INTO livrelocal.blocks VALUES ($1,$2,$3,$4)',[randomUUID(),a,b,now]);
 assert.equal((await pg.query('SELECT status FROM livrelocal.conversations WHERE id=$1',[conv])).rows[0].status,'closed');
 adapter=createPostgresAdapter(process.env.DATABASE_URL);
 assert.equal((await findAccountByEmail(adapter,'a@example.test')).created_at,now);
 assert.equal((await findAccountIdentity(adapter,a)).moderator,false);
 assert.equal((await readInstallation(adapter)).required,false);
 await assert.rejects(createInitialModerator(adapter,{id:randomUUID(),email:'admin@example.test',passwordHash:'fixture',name:'Admin',now}),/Instalação já concluída/);
 await assert.rejects(adapter.transaction(async tx=>{
  await tx.run(sql`INSERT INTO sessions VALUES ('rollback',${a},${now})`);
  throw Error('rollback test');
 }),/rollback test/);
 assert.equal(await adapter.get(sql`SELECT 1 FROM sessions WHERE token_hash='rollback'`),undefined);
 await adapter.run(sql`INSERT INTO sessions VALUES ('expired',${a},${now-1})`);
 await adapter.run(sql`INSERT INTO sessions VALUES ('active',${a},${now+1000})`);
 assert.deepEqual(await sweepExpiredAsync(adapter,now),{sessions:1,listings:0,community:0,conversations:0});
 assert.equal((await adapter.get(sql`SELECT token_hash FROM sessions`)).token_hash,'active');
 // This database is a disposable CI fixture. Test fresh bootstrap after clearing
 // the imported fixture; never execute destructive cleanup in application code.
 if(process.env.LL_TEST_DISPOSABLE_POSTGRES==='1'){
  await pg.query('TRUNCATE livrelocal.accounts,livrelocal.installation CASCADE');
  const initial={id:randomUUID(),email:'initial@example.test',passwordHash:'fixture',name:'Admin',now};
  const attempts=await Promise.allSettled([createInitialModerator(adapter,initial),createInitialModerator(adapter,{...initial,id:randomUUID()})]);
  assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);
  assert.equal((await readInstallation(adapter)).required,false);
  assert.equal((await findAccountIdentity(adapter,initial.id))?.moderator===true||(await adapter.all(sql`SELECT account_id FROM moderators`)).length===1,true);
 }
 await exerciseAuthRepository(createAsyncAuthRepository(adapter));
 await exerciseListingRepository(createAsyncListingRepository(adapter),adapter);
 await exerciseCommunityRepository(createAsyncCommunityRepository(adapter),adapter);
 redis=await connectRedis(process.env.REDIS_URL);let time=now;
 const p=createRedisPresence(redis,{clock:()=>time,prefix:'ll-test:'+randomUUID()});
 assert.equal(await p.get(a),'offline');assert.equal(await p.update('s1',a,'available'),true);
 await p.update('s2',a,'busy');assert.equal(await p.get(a),'busy');
 await p.remove('s2',a);assert.equal(await p.get(a),'available');
 time+=66000;assert.equal(await p.get(a),'offline');
 server=makeServer({dbPath:path,presence:p});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 const call=(path,method='GET',data,cookie)=>fetch(base+path,{method,headers:{origin:base,...(data?{'content-type':'application/json'}:{}),...(cookie?{cookie}:{})},...(data?{body:JSON.stringify(data)}:{})});
 const reg=await call('/api/auth/register','POST',{email:'redis@example.test',password:'test-password-123'});
 assert.equal(reg.status,201);const cookie=reg.headers.get('set-cookie').split(';')[0],user=await reg.json();
 assert.equal((await call('/api/me/presence','POST',{state:'busy'},cookie)).status,200);
 assert.equal(await p.get(user.id),'busy');
 assert.equal((await call('/api/auth/logout','POST',undefined,cookie)).status,200);
 assert.equal(await p.get(user.id),'offline');
 console.log('PostgreSQL: schema, cópia, binário, timestamp, trigger e proteção contra sobrescrita; Redis: presença, TTL, prioridade e logout aprovados.');
}finally{if(server)await new Promise(r=>server.close(r));redis?.disconnect();await adapter?.close().catch(()=>{});await pg?.end().catch(()=>{});rmSync(dir,{recursive:true,force:true});}
