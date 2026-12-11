import assert from 'node:assert/strict';
import {randomUUID,webcrypto} from 'node:crypto';
import {sql} from '../server/db-adapter.mjs';
import {makeDeviceKeys} from '../server/device-keys.mjs';
import {generateIdentity,signEnrollment,identityFingerprint} from '../web/device-keys.js';
export async function exerciseDeviceRepository(repository,db){
 let now=Date.now();
 const a=randomUUID(),b=randomUUID(),c=randomUUID(),conv=randomUUID(),sessions={};
 for(const user of [a,b,c]){
  sessions[user]=randomUUID();
  await db.run(sql`INSERT INTO accounts(id,email,password_hash,created_at) VALUES (${user},${user+'@example.test'},'fixture',${now})`);
  await db.run(sql`INSERT INTO sessions(token_hash,account_id,expires_at) VALUES (${user},${user},${now+86400000})`);
  await db.run(sql`INSERT INTO session_devices(token_hash,id,label,created_at,last_seen) VALUES (${user},${sessions[user]},'Test',${now},${now})`);
 }
 const handler=makeDeviceKeys(null,{repository,clock:()=>now,requireAccount:async req=>({id:req.user}),sessionHash:req=>req.user,body:async req=>req.data,json:(res,status,data)=>({status,data})});
 const call=(user,method,path,data)=>handler({user,method,data},{},path);
 const route='/api/me/keys';
 async function enrollment(user){
  const id=await generateIdentity(webcrypto.subtle),challenge=(await call(user,'POST',route+'/challenge')).data;
  return {identity:id,input:{session_id:sessions[user],nonce:challenge.nonce,signing:id.signing,agreement:id.agreement,signature:await signEnrollment(id,sessions[user],challenge.nonce,webcrypto.subtle)}};
 }
 const x=await enrollment(a);
 await assert.rejects(call(b,'POST',route,x.input),e=>e.status===409);
 await assert.rejects(call(a,'POST',route,{...x.input,signing:{...x.input.signing,d:'private'}}),e=>e.status===400);
 const wrong=await generateIdentity(webcrypto.subtle);
 await assert.rejects(call(a,'POST',route,{...x.input,agreement:wrong.agreement}),e=>e.status===400);
 const races=await Promise.allSettled([call(a,'POST',route,x.input),call(a,'POST',route,x.input)]);
 assert.equal(races.filter(r=>r.status==='fulfilled').length,1);
 const own=(await call(a,'GET',route)).data;
 assert.equal(own.key.fingerprint,await identityFingerprint(x.identity,webcrypto.subtle));
 await assert.rejects(call(a,'POST',route+'/challenge'),e=>e.status===409);
 const y=await enrollment(b);await call(b,'POST',route,y.input);
 await db.run(sql`INSERT INTO conversations(id,sender_id,recipient_id,listing_id,listing_title,sender_label,status,created_at,expires_at) VALUES (${conv},${a},${b},'listing','RPG','Pessoa','pending',${now},${now+86400000})`);
 const directory='/api/conversations/'+conv+'/keys';
 await assert.rejects(call(b,'GET',directory),e=>e.status===404);
 await db.run(sql`UPDATE conversations SET status='accepted' WHERE id=${conv}`);
 assert.equal((await call(b,'GET',directory)).data.items[0].fingerprint,own.key.fingerprint);
 await assert.rejects(call(c,'GET',directory),e=>e.status===404);
 assert.equal((await repository.consent(conv,sessions[a],sessions[b],now)).ready,false);
 assert.equal((await repository.consent(conv,sessions[b],sessions[a],now)).ready,true);
 const id=randomUUID();
 await repository.reserve(conv,sessions[a],sessions[b],id,now);
 await assert.rejects(async()=>repository.reserve(conv,sessions[a],sessions[b],id,now),e=>e.status===409);
 await repository.revoke(conv,sessions[a],now);
 assert.equal((await repository.pair(conv,sessions[b],now)).ready,false);
 await assert.rejects(async()=>repository.reserve(conv,sessions[a],sessions[b],randomUUID(),now),e=>e.status===409);
 const z=await enrollment(c);now+=120000;
 await assert.rejects(call(c,'POST',route,z.input),e=>e.status===409);
 await db.run(sql`INSERT INTO blocks(id,owner_id,target_id,created_at) VALUES (${randomUUID()},${b},${a},${now})`);
 await assert.rejects(call(b,'GET',directory),e=>e.status===404);
 await assert.rejects(async()=>repository.pair(conv,sessions[a],now),e=>e.status===404);
 await db.run(sql`DELETE FROM sessions WHERE token_hash=${a}`);
 assert.equal((await db.get(sql`SELECT count(*) AS n FROM session_keys WHERE session_id=${sessions[a]}`)).n,0);
}
