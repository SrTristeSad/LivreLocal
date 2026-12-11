import {test} from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto,randomUUID} from 'node:crypto';
import {openStore} from '../test-support/store.mjs';
import {makeDeviceKeys} from '../server/device-keys.mjs';
import {generateIdentity,signEnrollment,identityFingerprint} from '../web/device-keys.js';
test('enrollment proves signing-key possession, binds public keys to session and restricts directory',async()=>{
 const db=openStore();let now=1000;
 try{
  const sessions={};
  for(const user of ['a','b','c']){
   db.prepare('INSERT INTO accounts VALUES (?,?,?,?)').run(user,user+'@example.test','fixture',now);
   db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(user,user,now+86400000);
   sessions[user]=randomUUID();db.prepare('INSERT INTO session_devices VALUES (?,?,?,?,?)').run(user,sessions[user],'Test',now,now);
  }
  const handler=makeDeviceKeys(db,{clock:()=>now,requireAccount:req=>({id:req.user}),sessionHash:req=>req.user,body:async req=>req.data,json:(res,status,data)=>({status,data})});
  const call=(user,method,path,data)=>handler({user,method,data},{},path);
  const route='/api/me/keys';
  const identity=await generateIdentity(webcrypto.subtle);
  assert.equal(identity.signingPrivate.extractable,false);assert.equal(identity.agreementPrivate.extractable,false);
  await assert.rejects(webcrypto.subtle.exportKey('jwk',identity.signingPrivate));
  const challenge=(await call('a','POST',route+'/challenge')).data;
  const input={session_id:sessions.a,nonce:challenge.nonce,signing:identity.signing,agreement:identity.agreement,signature:await signEnrollment(identity,sessions.a,challenge.nonce,webcrypto.subtle)};
  await assert.rejects(call('b','POST',route,input),{status:409});
  await assert.rejects(call('a','POST',route,{...input,signing:{...input.signing,d:'private'}}),{status:400});
  const wrong=await generateIdentity(webcrypto.subtle);
  await assert.rejects(call('a','POST',route,{...input,agreement:wrong.agreement}),{status:400});
  const result=await call('a','POST',route,input);
  assert.equal(result.status,201);assert.equal(result.data.key.fingerprint,await identityFingerprint(identity,webcrypto.subtle));
  await assert.rejects(call('a','POST',route,input),{status:409});
  const conv=randomUUID();
  db.prepare('INSERT INTO conversations VALUES (?,?,?,?,?,?,?,?,?)').run(conv,'a','b','listing','RPG','Pessoa','pending',now,now+86400000);
  const directory='/api/conversations/'+conv+'/keys';
  await assert.rejects(call('b','GET',directory),{status:404});
  db.prepare("UPDATE conversations SET status='accepted' WHERE id=?").run(conv);
  assert.equal((await call('b','GET',directory)).data.items[0].fingerprint,result.data.key.fingerprint);
  await assert.rejects(call('c','GET',directory),{status:404});
  const exp=(await call('c','POST',route+'/challenge')).data;
  const expired={...input,session_id:sessions.c,nonce:exp.nonce,signature:await signEnrollment(identity,sessions.c,exp.nonce,webcrypto.subtle)};
  now+=120000;await assert.rejects(call('c','POST',route,expired),{status:409});
  db.prepare('INSERT INTO blocks VALUES (?,?,?,?)').run(randomUUID(),'b','a',now);
  await assert.rejects(call('b','GET',directory),{status:404});
  db.prepare('DELETE FROM sessions WHERE token_hash=?').run('a');
  assert.equal(db.prepare('SELECT count(*) AS n FROM session_keys').get().n,0);
 }finally{db.close();}
});
