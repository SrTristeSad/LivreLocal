import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {openStore} from '../test-support/store.mjs';
import {createMessageQueue,makeMessages} from '../server/messages.mjs';
import {encodeWav,waveform} from '../web/voice.js';
test('atividade efêmera só para participantes de conversa aceita',async()=>{
 const db=openStore();let now=1000;
 try{
  for(const id of ['a','b','c'])db.prepare('INSERT INTO accounts VALUES (?,?,?,?)').run(id,id+'@example.test','fixture',now);
  const conv=randomUUID();
  db.prepare('INSERT INTO conversations VALUES (?,?,?,?,?,?,?,?,?)').run(conv,'a','b','listing','RPG','Pessoa','accepted',now,now+86400000);
  const q=createMessageQueue(db,{clock:()=>now});
  const handler=makeMessages(q,{clock:()=>now,requireAccount:req=>({id:req.user}),body:async req=>req.data,json:(res,status,data)=>({status,data})});
  const route='/api/conversations/'+conv+'/activity';
  assert.equal(q.peerActivity(conv,'b').state,'idle');
  await handler({method:'POST',user:'a',data:{state:'typing'}},{},route);
  assert.equal((await handler({method:'GET',user:'b'},{},route)).data.state,'typing');
  assert.equal(q.peerActivity(conv,'a').state,'idle');
  assert.throws(()=>q.setActivity(conv,'c','typing'),{status:404});
  assert.throws(()=>q.setActivity(conv,'a','unknown'),{status:400});
  now+=6000;assert.equal(q.peerActivity(conv,'b').state,'idle');
  q.setActivity(conv,'a','recording');assert.equal(q.peerActivity(conv,'b').state,'recording');
  q.setActivity(conv,'a','idle');assert.equal(q.peerActivity(conv,'b').state,'idle');
  db.prepare('INSERT INTO blocks VALUES (?,?,?,?)').run(randomUUID(),'b','a',now);
  assert.throws(()=>q.peerActivity(conv,'b'),{status:404});
 }finally{db.close();}
});
test('forma de onda reflete amostras PCM reais',()=>{
 const pcm=new Int16Array(1600);pcm.fill(16384,800);
 const peaks=waveform(encodeWav(pcm.buffer).audio,2);
 assert.deepEqual(peaks,[0,.5]);assert.deepEqual(waveform('invalid!'),[]);
});
