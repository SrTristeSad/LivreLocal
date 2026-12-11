import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {openStore} from '../test-support/store.mjs';
import {validateVoice} from '../server/voice.mjs';
import {encodeWav} from '../web/voice.js';
import {createMessageQueue} from '../server/messages.mjs';
test('WAV mono: valida formato, calcula duração e rejeita metadados ou tamanho inválido',()=>{
 const clip=encodeWav(new Int16Array(16000).buffer);
 assert.equal(clip.duration_ms,1000);assert.equal(validateVoice(clip.audio).duration_ms,1000);
 const bad=Buffer.from(clip.audio,'base64');bad.writeUInt16LE(2,22);
 assert.throws(()=>validateVoice(bad.toString('base64')),{status:400});
 assert.throws(()=>validateVoice('invalid!'),{status:400});
 assert.throws(()=>validateVoice(encodeWav(new Int16Array(480001).buffer).audio),{status:400});
 assert.throws(()=>validateVoice(encodeWav(new Int16Array(0).buffer).audio),{status:400});
});
test('voz na fila: consentimento, recibos e bloqueio',()=>{
 const db=openStore(),now=1000;
 try{
  for(const id of ['a','b','c'])db.prepare('INSERT INTO accounts VALUES (?,?,?,?)').run(id,id+'@example.test','fixture',now);
  const conv=randomUUID();
  db.prepare('INSERT INTO conversations VALUES (?,?,?,?,?,?,?,?,?)').run(conv,'a','b','listing','RPG','Pessoa','accepted',now,now+86400000);
  const queue=createMessageQueue(db,{clock:()=>now});
  const voice={id:randomUUID(),...encodeWav(new Int16Array(8000).buffer),duration_ms:999999};
  assert.throws(()=>queue.send(conv,'c',voice),{status:404});
  assert.throws(()=>queue.send(conv,'a',{...voice,forwarded:true}),{status:400});
  const receipt=queue.send(conv,'a',voice);
  assert.deepEqual(queue.send(conv,'a',voice),receipt);
  assert.equal(queue.receive(conv,'a').length,0);
  const item=queue.receive(conv,'b')[0];assert.equal(item.kind,'voice');assert.equal(item.audio,voice.audio);assert.equal(item.duration_ms,500);
  assert.equal(queue.ack(conv,'b',[voice.id]).acknowledged,1);assert.equal(queue.receive(conv,'b').length,0);
  assert.equal(queue.receipts(conv,'a')[0].id,voice.id);
  db.prepare('INSERT INTO blocks VALUES (?,?,?,?)').run(randomUUID(),'b','a',now);
  assert.throws(()=>queue.send(conv,'a',{...voice,id:randomUUID()}),{status:404});
 }finally{db.close();}
});
