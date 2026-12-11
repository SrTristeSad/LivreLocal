import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {openStore} from '../test-support/store.mjs';
import {createMessageQueue} from '../server/messages.mjs';
test('fila privada: consentimento, idempotência, confirmação, expiração e bloqueio',()=>{
 const db=openStore();let now=1000;
 try{
  for(const id of ['a','b','c'])db.prepare('INSERT INTO accounts VALUES (?,?,?,?)').run(id,id+'@example.test','fixture',now);
  const conversation=randomUUID();
  db.prepare("INSERT INTO conversations VALUES (?,?,?,?,?,?,?, ?,?)").run(conversation,'a','b','listing','RPG','Pessoa','pending',now,now+7*86400000);
  const q=createMessageQueue(db,{clock:()=>now});
  const msg={id:randomUUID(),text:'Olá'};
  assert.throws(()=>q.send(conversation,'a',msg),{status:404});
  db.prepare("UPDATE conversations SET status='accepted' WHERE id=?").run(conversation);
  assert.throws(()=>q.send(conversation,'c',msg),{status:404});
  const receipt=q.send(conversation,'a',msg);
  assert.deepEqual(q.send(conversation,'a',msg),receipt);
  assert.throws(()=>q.send(conversation,'a',{...msg,text:'Outro'}),{status:409});
  assert.equal(q.receive(conversation,'a').length,0);
  assert.equal(q.ack(conversation,'a',[msg.id]).acknowledged,0);
  assert.equal(q.receive(conversation,'b')[0].text,'Olá');
  assert.equal(q.ack(conversation,'b',[msg.id]).acknowledged,1);
  assert.equal(q.receive(conversation,'b').length,0);
  assert.deepEqual(q.send(conversation,'a',msg),receipt);
  assert.equal(q.receive(conversation,'b').length,0);
  q.send(conversation,'a',{id:randomUUID(),text:'Expira'});
  now+=86400001;assert.equal(q.receive(conversation,'b').length,0);
  q.send(conversation,'a',{id:randomUUID(),text:'Bloqueada'});
  db.prepare('INSERT INTO blocks VALUES (?,?,?,?)').run(randomUUID(),'b','a',now);
  assert.throws(()=>q.receive(conversation,'b'),{status:404});
  q.sweep();assert.throws(()=>q.send(conversation,'a',msg),{status:404});
 }finally{db.close();}
});
