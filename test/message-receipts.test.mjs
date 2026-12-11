import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {openStore} from '../test-support/store.mjs';
import {createMessageQueue,makeMessages} from '../server/messages.mjs';
test('inbox e recibos temporários somente para contas autorizadas',async()=>{
 const db=openStore();let now=1000;
 try{
  for(const id of ['a','b','c'])db.prepare('INSERT INTO accounts VALUES (?,?,?,?)').run(id,id+'@example.test','fixture',now);
  const conv=randomUUID();
  db.prepare('INSERT INTO conversations VALUES (?,?,?,?,?,?,?,?,?)').run(conv,'a','b','listing','RPG','Pessoa','accepted',now,now+7*86400000);
  const q=createMessageQueue(db,{clock:()=>now}),id=randomUUID();
  const handler=makeMessages(q,{clock:()=>now,requireAccount:req=>({id:req.user}),body:async req=>req.data,json:(res,status,data)=>({status,data})});
  const route='/api/conversations/'+conv+'/messages';
  q.send(conv,'a',{id,text:'Olá'});
  assert.deepEqual(q.inbox('b'),{total:1,items:[{id:conv,pending:1}]});
  assert.equal(q.inbox('a').total,0);assert.equal(q.inbox('c').total,0);
  const badge=await handler({method:'GET',user:'b'},{},'/api/conversations/inbox');assert.equal(badge.data.total,1);
  assert.deepEqual(q.receipts(conv,'a'),[]);
  assert.equal(q.ack(conv,'a',[id]).acknowledged,0);
  q.receive(conv,'b');assert.equal(q.inbox('b').total,1);
  now+=10;q.ack(conv,'b',[id]);
  assert.equal(q.inbox('b').total,0);assert.deepEqual(q.receipts(conv,'a'),[{id,delivered_at:now}]);assert.deepEqual(q.receipts(conv,'b'),[]);
  const receipt=await handler({method:'GET',user:'a'},{},route+'/receipts');assert.equal(receipt.data.items[0].id,id);
  await assert.rejects(handler({method:'GET',user:'c'},{},route+'/receipts'),{status:404});
  await assert.rejects(handler({method:'POST',user:'a',data:{}},{},route+'/receipts'),{status:405});
  q.send(conv,'a',{id:randomUUID(),text:'Outra'});db.prepare('INSERT INTO blocks VALUES (?,?,?,?)').run(randomUUID(),'b','a',now);
  assert.equal(q.inbox('b').total,0);assert.throws(()=>q.receipts(conv,'a'),{status:404});
 }finally{db.close();}
});
