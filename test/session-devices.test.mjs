import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {makeServer} from '../test-support/index.mjs';
import {openStore} from '../test-support/store.mjs';
import {listSessions,deviceLabel} from '../server/session-devices.mjs';
import {sweepExpired} from '../test-support/maintenance.mjs';
test('legacy sessions use opaque IDs; metadata expires with session',()=>{
 const db=openStore();
 try{
  db.prepare('INSERT INTO accounts VALUES (?,?,?,?)').run('a','a@example.test','fixture',0);
  db.prepare('INSERT INTO sessions VALUES (?,?,?)').run('hash','a',1000);
  const first=listSessions(db,'a','hash',0)[0];
  assert.equal(first.created_at,null);assert.equal(first.current,true);assert.ok(!Object.hasOwn(first,'token_hash'));
  assert.equal(listSessions(db,'a','hash',1)[0].id,first.id);
  sweepExpired(db,1000);assert.equal(db.prepare('SELECT count(*) AS n FROM session_devices').get().n,0);
  assert.equal(deviceLabel('Mozilla/5.0 (Linux; Android 14) Chrome/123.0'),'Chrome · Android');
 }finally{db.close();}
});
test('HTTP: sessions are private, revoke other devices and keep current login',async t=>{
 let now=Date.now();const server=makeServer({clock:()=>now});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const base='http://127.0.0.1:'+server.address().port;
 const call=(path,method='GET',data,cookie,agent='Mozilla/5.0 (Windows NT 10.0) Chrome/123.0')=>fetch(base+'/api'+path,{method,headers:{origin:base,'user-agent':agent,...(data?{'content-type':'application/json'}:{}),...(cookie?{cookie}:{})},...(data?{body:JSON.stringify(data)}:{})});
 const credentials={email:'device@example.test',password:'senha-longa-teste'};
 const auth=async(path,data=credentials,cookie,agent)=>{
  const r=await call('/auth/'+path,'POST',data,cookie,agent);assert.ok(r.ok);return r.headers.get('set-cookie').split(';')[0];
 };
 const a=await auth('register'),b=await auth('login',credentials,undefined,'Mozilla/5.0 (Linux; Android 14) Chrome/123.0'),c=await auth('register',{...credentials,email:'other@example.test'});
 const sessions=async cookie=>(await (await call('/me/sessions','GET',undefined,cookie)).json()).items;
 assert.equal((await call('/me/sessions')).status,401);
 const items=await sessions(a);assert.equal(items.length,2);assert.equal(items[0].current,true);
 assert.ok(items.some(i=>i.label==='Chrome · Android'));
 assert.ok(!JSON.stringify(items).includes(createHash('sha256').update(a.split('=')[1]).digest('hex')));
 const peer=items.find(i=>!i.current).id;
 assert.equal((await call('/me/sessions/'+peer,'DELETE',undefined,c)).status,404);
 assert.equal((await call('/me/sessions/'+items[0].id,'DELETE',undefined,a)).status,409);
 await call('/me/presence','POST',{state:'available'},b);
 assert.equal((await call('/me/sessions/'+peer,'DELETE',undefined,a)).status,200);
 assert.equal((await call('/me','GET',undefined,b)).status,401);
 const d=await auth('login');assert.equal((await sessions(a)).length,2);
 assert.equal((await (await call('/me/sessions/others','DELETE',undefined,a)).json()).revoked,1);
 assert.equal((await call('/me','GET',undefined,d)).status,401);assert.equal((await call('/me','GET',undefined,a)).status,200);
 const replacement=await auth('login',credentials,a);
 assert.equal((await call('/me','GET',undefined,a)).status,401);assert.equal((await sessions(replacement)).length,1);
 now+=7*86400000;assert.equal((await call('/me','GET',undefined,replacement)).status,401);
 });
