import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {openStore} from '../test-support/store.mjs';
import {createMessageQueue} from '../server/messages.mjs';
test('respostas referenciam mensagens sem guardar cópia; encaminhamento restrito',()=>{
 const db=openStore(),now=1000;
 try{
  for(const id of ['a','b','c'])db.prepare('INSERT INTO accounts VALUES (?,?,?,?)').run(id,id+'@example.test','fixture',now);
  const conv=randomUUID(),other=randomUUID();
  for(const [id,peer] of [[conv,'b'],[other,'c']])db.prepare('INSERT INTO conversations VALUES (?,?,?,?,?,?,?,?,?)').run(id,'a',peer,'listing','RPG','Pessoa','accepted',now,now+86400000);
  const q=createMessageQueue(db,{clock:()=>now}),original=randomUUID(),reply=randomUUID();
  q.send(conv,'a',{id:original,text:'Oi'});
  q.ack(conv,'b',[original]);
  const input={id:reply,text:'Olá',reply_to:{id:original,direction:'incoming',text:'texto falso'}};
  q.send(conv,'b',input);
  const received=q.receive(conv,'a')[0];
  assert.deepEqual(received.reply_to,{id:original,direction:'incoming'});
  assert.equal(received.text,'Olá');
  assert.throws(()=>q.send(conv,'b',{...input,reply_to:{id:original,direction:'outgoing'}}),{status:409});
  assert.throws(()=>q.send(conv,'b',{id:randomUUID(),text:'x',reply_to:{id:'bad',direction:'incoming'}}),{status:400});
  assert.throws(()=>q.send(conv,'c',{id:randomUUID(),text:'x'}),{status:404});
  q.send(other,'a',{id:randomUUID(),kind:'sticker',sticker:'hello',forwarded:true});
  assert.equal(q.receive(other,'c')[0].forwarded,true);
  assert.throws(()=>q.send(other,'a',{id:randomUUID(),text:'x',forwarded:true,reply_to:{id:original,direction:'outgoing'}}),{status:400});
  assert.throws(()=>q.send(other,'a',{id:randomUUID(),kind:'photo',forwarded:true},Buffer.from('test')),{status:400});
 }finally{db.close();}
});
