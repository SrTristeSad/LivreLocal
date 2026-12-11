import {exerciseAdminAccess} from './admin-access-check.mjs';
import {exerciseAuthLimit} from './auth-limit-check.mjs';
import {exerciseSealedRepository} from './sealed-repository-check.mjs';
import {createAsyncDeviceRepository} from '../server/device-repository.mjs';
import {exerciseDeviceRepository} from './device-repository-check.mjs';
import {createAsyncConversationRepository} from '../server/conversation-repository.mjs';
import {exerciseConversationRepository} from './conversation-repository-check.mjs';
import {exerciseMessageRepository} from './message-repository-check.mjs';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {connectPostgres,preparePostgres} from '../server/postgres.mjs';
import {connectRedis,createRedisPresence} from '../server/redis-presence.mjs';
import {sql,createPostgresAdapter} from '../server/db-adapter.mjs';
import {createAsyncAuthRepository} from '../server/auth-repository.mjs';
import {exerciseAuthRepository} from './auth-repository-check.mjs';
import {createAsyncListingRepository} from '../server/listing-repository.mjs';
import {exerciseListingRepository} from './listing-repository-check.mjs';
import {createAsyncCommunityRepository} from '../server/community-repository.mjs';
import {exerciseCommunityRepository} from './community-repository-check.mjs';
import {findAccountByEmail,findAccountIdentity,readInstallation,sweepExpiredAsync,createInitialModerator} from '../server/db-repositories.mjs';
if(process.env.LL_TEST_DISPOSABLE_POSTGRES!=='1'||new URL(process.env.DATABASE_URL).pathname!=='/livrelocal_test')throw Error('Use apenas banco de teste descartável.');
const now=Date.now(),a=randomUUID(),b=randomUUID(),listing=randomUUID(),conv=randomUUID();
let pg,redis,adapter;
try{
 pg=await connectPostgres(process.env.DATABASE_URL);await preparePostgres(pg);
 adapter=createPostgresAdapter(process.env.DATABASE_URL);
 await adapter.run(sql`INSERT INTO accounts VALUES (${a},'a@example.test','fixture',${now})`);
 await adapter.run(sql`INSERT INTO accounts VALUES (${b},'b@example.test','fixture',${now})`);
 await adapter.run(sql`INSERT INTO listings VALUES (${listing},${a},'amizades','Teste','Descricao','BA','Salvador',${now},${now+86400000},'approved')`);
 await adapter.run(sql`INSERT INTO listing_photos VALUES (${listing},${Buffer.from([1,2,3])})`);
 await adapter.run(sql`INSERT INTO conversations VALUES (${conv},${a},${b},${listing},'Teste','Pessoa','accepted',${now},${now+86400000})`);
 assert.deepEqual((await pg.query('SELECT jpeg FROM livrelocal.listing_photos WHERE listing_id=$1',[listing])).rows[0].jpeg,Buffer.from([1,2,3]));
 assert.equal((await pg.query('SELECT created_at FROM livrelocal.accounts WHERE id=$1',[a])).rows[0].created_at,String(now));
 await pg.query('INSERT INTO livrelocal.blocks VALUES ($1,$2,$3,$4)',[randomUUID(),a,b,now]);
 assert.equal((await pg.query('SELECT status FROM livrelocal.conversations WHERE id=$1',[conv])).rows[0].status,'closed');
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
 // the fixture; never execute destructive cleanup in application code.
 if(process.env.LL_TEST_DISPOSABLE_POSTGRES==='1'){
  await pg.query('TRUNCATE livrelocal.accounts,livrelocal.installation CASCADE');
  const initial={id:randomUUID(),email:'initial@example.test',passwordHash:'fixture',name:'Admin',now};
  const attempts=await Promise.allSettled([createInitialModerator(adapter,initial),createInitialModerator(adapter,{...initial,id:randomUUID()})]);
  assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);
  assert.equal((await readInstallation(adapter)).required,false);
  assert.equal((await findAccountIdentity(adapter,initial.id))?.moderator===true||(await adapter.all(sql`SELECT account_id FROM moderators`)).length===1,true);
 }
 await exerciseAuthRepository(createAsyncAuthRepository(adapter));
 await exerciseAdminAccess(adapter);
 // Pool admission must reject immediately rather than accumulating requests.
 const bounded=createPostgresAdapter(process.env.DATABASE_URL,{max:1,maxPending:1});
 let entered,release;
 const started=new Promise(r=>entered=r),gate=new Promise(r=>release=r);
 const held=bounded.transaction(async()=>{entered();await gate;});
 try{
  await started;
  await assert.rejects(bounded.get(sql`SELECT 1`),{status:503});
 }finally{release();await held;await bounded.close();}

 await exerciseListingRepository(createAsyncListingRepository(adapter),adapter);
 await exerciseCommunityRepository(createAsyncCommunityRepository(adapter),adapter);
 await exerciseConversationRepository(createAsyncConversationRepository(adapter),adapter);
 await exerciseMessageRepository(createAsyncConversationRepository(adapter),adapter);
 await exerciseDeviceRepository(createAsyncDeviceRepository(adapter),adapter);
 await exerciseSealedRepository(createAsyncDeviceRepository(adapter),adapter);
 redis=await connectRedis(process.env.REDIS_URL);await exerciseAuthLimit(redis);let time=now;
 const p=createRedisPresence(redis,{clock:()=>time,prefix:'ll-test:'+randomUUID()});
 assert.equal(await p.get(a),'offline');assert.equal(await p.update('s1',a,'available'),true);
 await p.update('s2',a,'busy');assert.equal(await p.get(a),'busy');
 await p.remove('s2',a);assert.equal(await p.get(a),'available');
 time+=66000;assert.equal(await p.get(a),'offline');
 assert.equal(await p.update('s3',b,'available'),true);
 await p.remove('s3',b);assert.equal(await p.get(b),'offline');
 console.log('PostgreSQL: transações, esquema, permissões e repositórios; Redis: presença e expiração aprovados.');
}finally{redis?.disconnect();await adapter?.close().catch(()=>{});await pg?.end().catch(()=>{});}
