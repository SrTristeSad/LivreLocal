import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,webcrypto} from 'node:crypto';
import {openStore} from '../server/store.mjs';
import {createSealedTransport} from '../server/sealed-transport.mjs';
import {generateIdentity,identityFingerprint} from '../web/device-keys.js';
import {encodeWav} from '../web/voice.js';
import {packSealedContent,unpackSealedContent} from '../web/sealed-content.js';
import {sealMessage,openMessage} from '../web/message-crypto.js';
test('two-session consent, opaque delivery, signature and replay protection',async()=>{
 const db=openStore(),now=Date.now(),conv=randomUUID(),ids={};
 try{
  for(const user of ['a','b','c']){
   db.prepare('INSERT INTO accounts VALUES (?,?,?,?)').run(user,user+'@example.test','fixture',now);
   db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(user,user,now+86400000);
   const session=randomUUID(),identity={...await generateIdentity(webcrypto.subtle),session,expires_at:now+86400000};
   const peer={session_id:session,signing:identity.signing,agreement:identity.agreement,fingerprint:await identityFingerprint(identity,webcrypto.subtle)};
   db.prepare('INSERT INTO session_devices VALUES (?,?,?,?,?)').run(user,session,'Test',now,now);
   db.prepare('INSERT INTO session_keys VALUES (?,?,?,?,?)').run(session,JSON.stringify(peer.signing),JSON.stringify(peer.agreement),peer.fingerprint,now);
   ids[user]={identity,peer,session};
  }
  db.prepare('INSERT INTO conversations VALUES (?,?,?,?,?,?,?,?,?)').run(conv,'a','b','listing','RPG','Pessoa','accepted',now,now+86400000);
  const q=createSealedTransport(db,{clock:()=>now}),a=ids.a,b=ids.b,c=ids.c;
  const e=await sealMessage({identity:a.identity,peer:b.peer,expectedFingerprint:b.peer.fingerprint,conversation:conv,id:randomUUID(),plaintext:'Teste privado'},webcrypto);
  assert.throws(()=>q.send(conv,a.session,e),{status:409});
  assert.throws(()=>q.consent(conv,a.session,c.session),{status:404});
  q.consent(conv,a.session,b.session);assert.equal(q.state(conv,a.session).ready,false);
  q.consent(conv,b.session,a.session);assert.equal(q.state(conv,a.session).ready,true);
  assert.throws(()=>q.send(conv,a.session,{...e,ciphertext:(e.ciphertext[0]==='A'?'B':'A')+e.ciphertext.slice(1)}),{status:400});
  assert.throws(()=>q.send(conv,a.session,{...e,text:'leak'}),{status:400});
  const receipt=q.send(conv,a.session,e);assert.deepEqual(q.send(conv,a.session,e),receipt);
  assert.equal(q.receive(conv,a.session).items.length,0);
  assert.throws(()=>q.receive(conv,c.session),{status:404});
  const delivered=q.receive(conv,b.session).items[0].envelope;
  assert.ok(!JSON.stringify(delivered).includes('Teste privado'));
  assert.equal(await openMessage({identity:b.identity,peer:a.peer,expectedFingerprint:a.peer.fingerprint,conversation:conv,envelope:delivered},webcrypto),'Teste privado');
  assert.equal(q.receipts(conv,a.session).items.length,0);
  assert.equal(q.ack(conv,a.session,[e.id]).acknowledged,0);
  assert.equal(q.ack(conv,b.session,[e.id]).acknowledged,1);
  assert.equal(q.receive(conv,b.session).items.length,0);
  assert.deepEqual(q.receipts(conv,a.session).items,[{id:e.id,delivered_at:now}]);
  assert.equal(q.receipts(conv,b.session).items.length,0);
  assert.throws(()=>q.receipts(conv,c.session),{status:404});
  assert.deepEqual(q.send(conv,a.session,e),receipt);
  const restarted=createSealedTransport(db,{clock:()=>now});assert.throws(()=>restarted.send(conv,a.session,e),{status:409});
  const clip=encodeWav(new Int16Array(480000).buffer);
  const media=await sealMessage({identity:a.identity,peer:b.peer,expectedFingerprint:b.peer.fingerprint,conversation:conv,id:randomUUID(),plaintext:packSealedContent(clip)},webcrypto);
  const media2=await sealMessage({identity:a.identity,peer:b.peer,expectedFingerprint:b.peer.fingerprint,conversation:conv,id:randomUUID(),plaintext:packSealedContent(clip)},webcrypto);
  q.send(conv,a.session,media);q.send(conv,a.session,media2);
  const batch=q.receive(conv,b.session).items;assert.equal(batch.length,1);
  assert.equal(unpackSealedContent(await openMessage({identity:b.identity,peer:a.peer,expectedFingerprint:a.peer.fingerprint,conversation:conv,envelope:batch[0].envelope},webcrypto)).duration_ms,30000);
  q.ack(conv,b.session,[media.id]);assert.equal(q.receive(conv,b.session).items[0].envelope.id,media2.id);
  q.revoke(conv,b.session);assert.equal(q.state(conv,a.session).ready,false);assert.equal(q.state(conv,b.session).ready,false);
  q.consent(conv,a.session,b.session);q.consent(conv,b.session,a.session);
  db.prepare('INSERT INTO blocks VALUES (?,?,?,?)').run(randomUUID(),'b','a',now);
  assert.throws(()=>q.receive(conv,b.session),{status:404});
 }finally{db.close();}
});
