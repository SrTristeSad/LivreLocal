import {test} from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto,randomUUID} from 'node:crypto';
import {generateIdentity,identityFingerprint} from '../web/device-keys.js';
import {sealMessage,openMessage,openSentMessage,verifyPeerKey,normalizeFingerprint} from '../web/message-crypto.js';
async function identity(){
 const key={...await generateIdentity(webcrypto.subtle),session:randomUUID(),expires_at:Date.now()+60000};
 const publicKey={session_id:key.session,signing:key.signing,agreement:key.agreement,fingerprint:await identityFingerprint(key,webcrypto.subtle)};
 return {key,publicKey};
}
test('experimental envelope: shared secret, authentication and context binding',async()=>{
 const a=await identity(),b=await identity(),c=await identity(),conversation=randomUUID(),id=randomUUID(),plaintext='Mensagem privada 🐝';
 const options={identity:a.key,peer:b.publicKey,expectedFingerprint:b.publicKey.fingerprint,conversation,id,plaintext};
 const envelope=await sealMessage(options,webcrypto);
 assert.ok(!JSON.stringify(envelope).includes(plaintext));
 const receive={identity:b.key,peer:a.publicKey,expectedFingerprint:a.publicKey.fingerprint,conversation,envelope};
 assert.equal(await openMessage(receive,webcrypto),plaintext);
 const sent={identity:a.key,peer:b.publicKey,expectedFingerprint:b.publicKey.fingerprint,conversation,envelope};
 assert.equal(await openSentMessage(sent,webcrypto),plaintext);
 await assert.rejects(openMessage(sent,webcrypto));
 await assert.rejects(openSentMessage(receive,webcrypto));
 await assert.rejects(openSentMessage({...sent,envelope:{...envelope,id:randomUUID()}},webcrypto));
 const second=await sealMessage(options,webcrypto);assert.notEqual(second.ciphertext,envelope.ciphertext);
 await assert.rejects(openMessage({...receive,conversation:randomUUID()},webcrypto));
 await assert.rejects(openMessage({...receive,identity:c.key},webcrypto));
 await assert.rejects(openMessage({...receive,expectedFingerprint:c.publicKey.fingerprint},webcrypto));
 await assert.rejects(sealMessage({...options,expectedFingerprint:''},webcrypto));
 await assert.rejects(sealMessage({...options,peer:c.publicKey},webcrypto));
 for(const field of ['ciphertext','signature','iv','salt']){
  const changed={...envelope,[field]:(envelope[field][0]==='A'?'B':'A')+envelope[field].slice(1)};
  await assert.rejects(openMessage({...receive,envelope:changed},webcrypto));
 }
 await assert.rejects(openMessage({...receive,envelope:{...envelope,id:randomUUID()}},webcrypto));
 await assert.rejects(openMessage({...receive,envelope:{...envelope,extra:true}},webcrypto));
 await assert.rejects(verifyPeerKey({...a.publicKey,agreement:c.publicKey.agreement},a.publicKey.fingerprint,webcrypto.subtle));
 assert.equal(normalizeFingerprint(' AA BB \n CC '),'aabbcc');
});
