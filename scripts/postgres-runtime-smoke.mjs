import {IMAGE_POLICY_VERSION} from '../shared/image-policy.mjs';
import assert from 'node:assert/strict';
import {request} from 'node:http';
import sharp from 'sharp';
import {randomUUID,randomBytes,webcrypto} from 'node:crypto';
import {mkdtempSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {makePostgresServer} from '../server/index.mjs';
import {createPostgresAdapter,sql} from '../server/db-adapter.mjs';
import {generateIdentity,signEnrollment,identityFingerprint} from '../web/device-keys.js';
import {sealMessage,openMessage} from '../web/message-crypto.js';
if(process.env.LL_TEST_DISPOSABLE_POSTGRES!=='1'||new URL(process.env.DATABASE_URL).pathname!=='/livrelocal_runtime_test')throw Error('Use apenas banco dedicado de teste descartável.');
const publicOrigin='https://beta.example.test',proxyKey=randomBytes(32).toString('hex');
const dir=mkdtempSync(join(tmpdir(),'ll-pg-runtime-')),installKeyFile=join(dir,'pg.install-key'),options={databaseURL:process.env.DATABASE_URL,redisURL:process.env.REDIS_URL,redisPrefix:'ll-runtime:'+randomUUID(),installKeyFile,publicOrigin,proxyKey};
const db=createPostgresAdapter(options.databaseURL);
let server,base;
async function start(){server=await makePostgresServer(options);await new Promise(r=>server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+server.address().port;}
async function stop(){if(server){const s=server;server=null;await new Promise(r=>s.close(r));}}
async function call(path,method='GET',data,cookie,status=200){
 const r=await fetch(base+path,{method,headers:{origin:base,...(data!==undefined?{'content-type':'application/json'}:{}),...(cookie?{cookie}:{})},...(data!==undefined?{body:JSON.stringify(data)}:{})});
 const result=await r.json();assert.equal(r.status,status,method+' '+path+' '+JSON.stringify(result));
 return {...result,cookie:r.headers.get('set-cookie')?.split(';')[0]};
}
// Simulate the local reverse proxy via actual HTTP, with no TLS certificate
// or public network. TLS termination itself is configured externally.
function proxied(path,{method='GET',data,cookie,headers={}}={}){
 return new Promise((resolve,reject)=>{
  const payload=data===undefined?undefined:JSON.stringify(data);
  const req=request(base+path,{method,headers:{host:'beta.example.test','x-forwarded-proto':'https','x-real-ip':'192.0.2.5','x-livrelocal-proxy-key':proxyKey,origin:publicOrigin,...(cookie?{cookie}:{}),...(payload?{'content-type':'application/json','content-length':Buffer.byteLength(payload)}:{}),...headers}},res=>{
   const chunks=[];res.on('data',chunk=>chunks.push(chunk));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,text:Buffer.concat(chunks).toString()}));
  });
  req.on('error',reject);req.end(payload);
 });
}
const password='runtime-test-password';
async function register(email){return call('/api/auth/register','POST',{email,password},null,201);}
async function login(email){return call('/api/auth/login','POST',{email,password});}
async function enroll(account){
 const cookie=account.cookie;
 const challenge=await call('/api/me/keys/challenge','POST',undefined,cookie,201);
 const identity={...await generateIdentity(webcrypto.subtle),session:challenge.session_id,expires_at:Date.now()+3600000};
 const input={session_id:identity.session,nonce:challenge.nonce,signing:identity.signing,agreement:identity.agreement,signature:await signEnrollment(identity,identity.session,challenge.nonce,webcrypto.subtle)};
 const result=await call('/api/me/keys','POST',input,cookie,201);
 const fingerprint=await identityFingerprint(identity,webcrypto.subtle);assert.equal(result.key.fingerprint,fingerprint);
 return {identity,peer:{session_id:identity.session,signing:identity.signing,agreement:identity.agreement,fingerprint}};
}
try{
 await start();
 assert.equal((await call('/api/health')).database,'postgres');
 const invalidHost=await new Promise((resolve,reject)=>{
  const req=request(base+'/api/health',{headers:{host:'untrusted.example.test'}},res=>{res.resume();resolve(res.statusCode);});
  req.on('error',reject);req.end();
 });
 assert.equal(invalidHost,421);
 const health=await fetch(base+'/api/health');
 assert.equal(health.headers.get('x-frame-options'),'DENY');
 assert.equal(health.headers.get('cross-origin-resource-policy'),'same-origin');
 assert.match(health.headers.get('permissions-policy'),/microphone=\(self\)/);
 assert.equal((await fetch(base+'/api/health',{method:'POST'})).status,405);
 assert.equal((await call('/api/install')).required,true);
 for(const path of ['/install','/install.js','/api/install','/api/health'])assert.equal((await proxied(path)).status,404);
 assert.equal((await proxied('/')).status,503);
 assert.equal((await proxied('/api/auth/register',{method:'POST',data:{email:'early-proxy@example.test',password}})).status,503);
 assert.equal((await proxied('/',{headers:{'x-livrelocal-proxy-key':'0'.repeat(64)}})).status,421);
 assert.equal((await proxied('/',{headers:{'x-forwarded-proto':'http'}})).status,421);
 assert.equal((await proxied('/install',{headers:{host:'localhost'}})).status,421);
 assert.equal((await call('/api/install')).redis,true);
 assert.equal((await fetch(base+'/',{redirect:'manual'})).status,302);
 await call('/api/auth/register','POST',{email:'early@example.test',password},null,503);
 const key=readFileSync(installKeyFile,'utf8').trim(),adminData={key,name:'Admin Teste',email:'runtime-admin@example.test',password};
 await call('/api/install','POST',{...adminData,key:'0'.repeat(64)},null,403);
 await call('/api/install','POST',adminData,null,201);
 assert.equal(existsSync(installKeyFile),false);
 await call('/api/install','POST',adminData,null,409);
 const m=await login(adminData.email),a=await register('runtime-a@example.test'),b=await register('runtime-b@example.test');
 assert.equal(m.moderator,true);
 assert.equal((await proxied('/')).status,200);
 assert.equal((await proxied('/')).headers['strict-transport-security'],'max-age=86400');
 const wrongOrigin=await proxied('/api/auth/login',{method:'POST',data:{email:adminData.email,password},headers:{origin:'https://untrusted.example.test'}});
 assert.equal(wrongOrigin.status,403);
 const secureLogin=await proxied('/api/auth/login',{method:'POST',data:{email:adminData.email,password}});
 assert.equal(secureLogin.status,200);
 const secureCookie=secureLogin.headers['set-cookie'][0];
 assert.match(secureCookie,/^__Host-ll_session=[a-f0-9]{64};/);
 for(const flag of ['Secure','HttpOnly','SameSite=Strict','Path=/'])assert.ok(secureCookie.includes(flag));
 assert.ok(!/Domain=/i.test(secureCookie));
 assert.equal((await proxied('/api/me',{cookie:m.cookie})).status,401);
 const publicCookie=secureCookie.split(';')[0];
 assert.equal((await call('/api/me','GET',undefined,publicCookie,401)).error,'Entre na sua conta.');
 const publicMe=await proxied('/api/me',{cookie:publicCookie});
 assert.equal(publicMe.status,200);assert.equal(JSON.parse(publicMe.text).account.id,m.id);
 const loggedOut=await proxied('/api/auth/logout',{method:'POST',cookie:publicCookie});
 assert.equal(loggedOut.status,200);assert.match(loggedOut.headers['set-cookie'][0],/Max-Age=0; Secure/);
 assert.equal((await proxied('/api/me',{cookie:publicCookie})).status,401);
 assert.equal((await proxied('/api/install')).status,404);
 // Oversized Content-Length is rejected before reading or authenticating.
 const oversized=await fetch(base+'/api/me/name',{method:'POST',headers:{origin:base,cookie:a.cookie,'content-type':'application/json'},body:JSON.stringify({display_name:'x'.repeat(17000)})});
 assert.equal(oversized.status,413);
 // A chunked body must still obey the streaming limit.
 const chunked=await new Promise((resolve,reject)=>{
  const req=request(base+'/api/me/name',{method:'POST',headers:{origin:base,cookie:a.cookie,'content-type':'application/json','transfer-encoding':'chunked'}},res=>{
   res.resume();res.on('end',()=>resolve(res.statusCode));
  });
  req.on('error',reject);req.write('{"display_name":"');req.write('x'.repeat(17000));req.end('"}');
 });
 assert.equal(chunked,413);
 const compressed=await fetch(base+'/api/me/name',{method:'POST',headers:{origin:base,cookie:a.cookie,'content-type':'application/json','content-encoding':'gzip'},body:'{}'});
 assert.equal(compressed.status,415);
 assert.equal((await call('/api/me','GET',undefined,a.cookie)).account.id,a.id);

 await call('/api/me/name','POST',{display_name:'Pessoa B'},b.cookie);
 assert.equal((await call('/api/me','GET',undefined,b.cookie)).account.display_name,'Pessoa B');
 assert.equal((await call('/api/me/sessions','GET',undefined,a.cookie)).items.length,1);
 await call('/api/me','GET',undefined,a.cookie+'; '+b.cookie,401);
 const second=await login('runtime-a@example.test');
 const devices=(await call('/api/me/sessions','GET',undefined,a.cookie)).items;
 const other=devices.find(x=>!x.current);
 assert.ok(other);
 await call('/api/me/sessions/'+other.id,'DELETE',undefined,b.cookie,404);
 await call('/api/me/sessions/'+other.id,'DELETE',undefined,a.cookie);
 await call('/api/me','GET',undefined,second.cookie,401);
 await db.transaction(tx=>tx.run(sql`DELETE FROM moderators WHERE account_id=${m.id}`),{authLock:true});
 await call('/api/admin/listings','GET',undefined,m.cookie,403);
 await call('/api/community/admin/queue','GET',undefined,m.cookie,403);
 await call('/api/admin/private-reports','GET',undefined,m.cookie,403);
 await db.transaction(tx=>tx.run(sql`INSERT INTO moderators VALUES (${m.id})`),{authLock:true});
 const adData={category:'amizades',title:'Runtime',description:'Teste',state:'BA',city:'Salvador',hours:24};
 await call('/api/listings','POST',{...adData,photo:'invalid!'},b.cookie,400);
 const photo=(await sharp({create:{width:32,height:32,channels:3,background:'#fff'}}).jpeg().toBuffer()).toString('base64');
 await call('/api/listings','POST',{...adData,photo},b.cookie,400);
 const ad=await call('/api/listings','POST',{...adData,photo,photo_policy:IMAGE_POLICY_VERSION},b.cookie,201);
 assert.equal((await db.get(sql`SELECT policy_version FROM listing_photos WHERE listing_id=${ad.id}`)).policy_version,IMAGE_POLICY_VERSION);
 assert.equal(ad.has_photo,true);
 const photoURL=base+'/api/listings/'+ad.id+'/photo';
 assert.equal((await fetch(photoURL)).status,404);
 const owned=await fetch(photoURL,{headers:{cookie:b.cookie}});
 assert.equal(owned.status,200);assert.equal(owned.headers.get('content-type'),'image/jpeg');await owned.arrayBuffer();
 await call('/api/admin/listings/'+ad.id,'POST',{decision:'approved'},m.cookie);
 const publicPhoto=await fetch(photoURL);assert.equal(publicPhoto.status,200);await publicPhoto.arrayBuffer();
 const noticeInput={email:'claimant@example.test',reference:ad.id,role:'self',reason:'unauthorized',detail:'Minha foto está sendo usada sem autorização.',confirm:true};
 await call('/api/image-notices','POST',{...noticeInput,confirm:false},null,400);
 const notice=await call('/api/image-notices','POST',noticeInput,null,201);
 const urgent=await call('/api/image-notices','POST',{...noticeInput,reason:'intimate'},null,201);
 await call('/api/admin/image-notices','GET',undefined,null,401);
 await call('/api/admin/image-notices','GET',undefined,a.cookie,403);
 assert.equal((await call('/api/admin/image-notices','GET',undefined,m.cookie)).items[0].id,urgent.id);
 assert.equal((await call('/api/admin/image-notices','GET',undefined,m.cookie)).items.find(x=>x.id===notice.id).email,noticeInput.email);
 await db.transaction(tx=>tx.run(sql`INSERT INTO moderators VALUES (${b.id})`),{authLock:true});
 await call('/api/admin/image-notices/'+notice.id,'POST',{decision:'removed'},b.cookie,409);
 await db.transaction(tx=>tx.run(sql`DELETE FROM moderators WHERE account_id=${b.id}`),{authLock:true});
 await call('/api/admin/image-notices/'+urgent.id,'POST',{decision:'dismissed'},m.cookie);
 assert.equal((await fetch(photoURL)).status,200);
 const unknown=await call('/api/image-notices','POST',{...noticeInput,reference:randomUUID()},null,201);
 await call('/api/admin/image-notices/'+unknown.id,'POST',{decision:'removed'},m.cookie,409);
 await call('/api/admin/image-notices/'+unknown.id,'POST',{decision:'reviewed'},m.cookie);
 await call('/api/me/presence','POST',{state:'busy'},b.cookie);
 assert.equal((await call('/api/listings?category=amizades','GET',undefined,a.cookie)).items.find(x=>x.id===ad.id).presence,'busy');
 await call('/api/conversations','POST',{listing_id:ad.id},a.cookie,409);
 await call('/api/me/presence','POST',{state:'available'},b.cookie);
 const chat=await call('/api/conversations','POST',{listing_id:ad.id},a.cookie,201),route='/api/conversations/'+chat.id;
 await call(route,'POST',{action:'accept'},b.cookie);
 const photoMsg={id:randomUUID(),kind:'photo',photo};
 await call(route+'/messages','POST',photoMsg,a.cookie,400);
 await call(route+'/messages','POST',{...photoMsg,photo_policy:IMAGE_POLICY_VERSION},a.cookie,201);
 assert.equal((await call(route+'/messages','GET',undefined,b.cookie)).items[0].kind,'photo');
 await call(route+'/messages/ack','POST',{ids:[photoMsg.id]},b.cookie);
 const msg={id:randomUUID(),text:'Texto temporário'};
 await call(route+'/messages','POST',msg,a.cookie,201);
 assert.equal((await call(route+'/messages','GET',undefined,b.cookie)).items[0].text,msg.text);
 await call(route+'/messages/ack','POST',{ids:[msg.id]},b.cookie);
 assert.ok((await call(route+'/messages/receipts','GET',undefined,a.cookie)).items.some(x=>x.id===msg.id));
 const ka=await enroll(a),kb=await enroll(b);
 await call(route+'/sealed/consent','POST',{peer_id:kb.identity.session},a.cookie);
 await call(route+'/sealed/consent','POST',{peer_id:ka.identity.session},b.cookie);
 const envelope=await sealMessage({identity:ka.identity,peer:kb.peer,expectedFingerprint:kb.peer.fingerprint,conversation:chat.id,id:randomUUID(),plaintext:'Cifrada'},webcrypto);
 await call(route+'/sealed/messages','POST',envelope,a.cookie,201);
 const received=(await call(route+'/sealed/messages','GET',undefined,b.cookie)).items[0].envelope;
 assert.equal(await openMessage({identity:kb.identity,peer:ka.peer,expectedFingerprint:ka.peer.fingerprint,conversation:chat.id,envelope:received},webcrypto),'Cifrada');
 await call(route+'/sealed/ack','POST',{ids:[envelope.id]},b.cookie);
 const report={message_id:msg.id,kind:'text',reason:'harassment',detail:'Teste',evidence:{text:msg.text}};
 await call(route+'/report','POST',report,b.cookie,400);
 const r=await call(route+'/report','POST',{...report,share_evidence:true},b.cookie,201);
 assert.equal((await call(route+'/report','POST',{...report,share_evidence:true},b.cookie)).id,r.id);
 await call('/api/admin/private-reports','GET',undefined,b.cookie,403);
 const queue=await call('/api/admin/private-reports','GET',undefined,m.cookie);
 assert.ok(queue.items.some(x=>x.id===r.id&&!Object.hasOwn(x,'evidence')));
 const evidence=await call('/api/admin/private-reports/'+r.id+'/evidence','GET',undefined,m.cookie);
 assert.equal(evidence.source,'user_submitted_unverified');assert.equal(evidence.evidence.text,msg.text);
 await call('/api/admin/private-reports/'+r.id,'POST',{decision:'reviewed'},m.cookie);
 await call('/api/admin/private-reports/'+r.id+'/evidence','GET',undefined,m.cookie,404);
 const post=await call('/api/community/posts','POST',{nickname:'A',content:'Teste'},a.cookie,201);
 await call('/api/community/admin/queue/'+post.id,'POST',{decision:'approved'},m.cookie);
 await call('/api/community/entries/'+post.id+'/like','POST',undefined,b.cookie);
 assert.equal((await call('/api/community/posts','GET',undefined,b.cookie)).items.find(x=>x.id===post.id).likes,1);
 await call('/api/community/entries/'+post.id,'DELETE',undefined,a.cookie);
 await call(route+'/block','POST',undefined,b.cookie);
 await call(route+'/messages','GET',undefined,a.cookie,404);
 await call(route+'/sealed/messages','GET',undefined,a.cookie,404);
 await call('/api/admin/image-notices/'+notice.id,'POST',{decision:'removed'},m.cookie);
 assert.equal((await fetch(photoURL)).status,404);
 assert.equal((await fetch(photoURL,{headers:{cookie:b.cookie}})).status,404);
 assert.equal((await db.get(sql`SELECT moderation FROM listings WHERE id=${ad.id}`)).moderation,'rejected');
 assert.equal((await db.get(sql`SELECT count(*) AS n FROM listing_photos WHERE listing_id=${ad.id}`)).n,0);
 await call('/api/admin/image-notices/'+notice.id,'POST',{decision:'dismissed'},m.cookie,409);
 await call('/api/listings/'+ad.id,'DELETE',undefined,b.cookie);
 assert.equal((await fetch(photoURL)).status,404);
 assert.equal((await db.get(sql`SELECT count(*) AS n FROM private_reports WHERE id=${r.id}`)).n,1);
 assert.equal((await db.get(sql`SELECT count(*) AS n FROM accounts WHERE id=${a.id}`)).n,1);
 await stop();await start();
 assert.equal((await call('/api/install')).required,false);
 for(const path of ['/data/livrelocal.sqlite','/data/postgres.install-key','/test-support/index.mjs','/tools/import-legacy.mjs','/.env','/server/postgres.mjs']){
  assert.equal((await fetch(base+path)).status,404,path+' must not be exposed');
 }
 assert.equal((await login(adminData.email)).moderator,true);
 assert.equal((await call('/api/me','GET',undefined,a.cookie)).account.id,a.id);
 console.log('PostgreSQL + Redis runtime: instalação, persistência, contas, mural, classificados, chat comum e cifrado, denúncias e bloqueios aprovados.');
}finally{await stop();await db.close();rmSync(dir,{recursive:true,force:true});}
