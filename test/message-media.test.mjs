import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {openStore} from '../test-support/store.mjs';
import {createMessageQueue,makeMessages} from '../server/messages.mjs';
test('mídias privadas: tipos, normalização, acesso, confirmação e limite',async()=>{
 const db=openStore();let now=1000;
 try{
  for(const id of ['a','b','c'])db.prepare('INSERT INTO accounts VALUES (?,?,?,?)').run(id,id+'@example.test','fixture',now);
  const conv=randomUUID();
  db.prepare('INSERT INTO conversations VALUES (?,?,?,?,?,?,?,?,?)').run(conv,'a','b','listing','RPG','Pessoa','accepted',now,now+86400000);
  const queue=createMessageQueue(db,{clock:()=>now});
  const handler=makeMessages(queue,{clock:()=>now,requireAccount:req=>({id:req.user}),body:async req=>req.data,json:(res,status,data)=>({status,data})});
  const route='/api/conversations/'+conv+'/messages';
  const send=(user,data)=>handler({method:'POST',user,data},{},route);
  const sticker={id:randomUUID(),kind:'sticker',sticker:'hello'};
  assert.equal((await send('a',sticker)).status,201);
  await assert.rejects(send('a',{id:randomUUID(),kind:'sticker',sticker:'missing'}),{status:400});
  await assert.rejects(send('c',sticker),{status:404});
  await assert.rejects(send('a',{id:randomUUID(),kind:'photo',photo:'invalid'}),{status:400});
  const source=await sharp({create:{width:1100,height:800,channels:3,background:'#505050'}}).jpeg().withMetadata().toBuffer();
  const photo={id:randomUUID(),kind:'photo',photo:source.toString('base64')};
  const result=await send('a',photo);assert.equal(result.status,201);
  const output=await sharp(Buffer.from(result.data.photo,'base64')).metadata();
  assert.equal(output.format,'jpeg');assert.ok(output.width<=960);assert.ok(!output.exif);
  const items=queue.receive(conv,'b');assert.equal(items[0].sticker,'hello');assert.equal(items[1].photo,result.data.photo);
  assert.equal(queue.receive(conv,'a').length,0);
  assert.equal(queue.ack(conv,'b',items.map(i=>i.id)).acknowledged,2);
  assert.equal(queue.receive(conv,'b').length,0);
  await send('a',photo);assert.equal(queue.receive(conv,'b').length,0);
  const tiny=createMessageQueue(db,{clock:()=>now,maxBytes:10});
  assert.throws(()=>tiny.send(conv,'a',sticker),{status:429});
  db.prepare('INSERT INTO blocks VALUES (?,?,?,?)').run(randomUUID(),'b','a',now);
  await assert.rejects(send('a',{...sticker,id:randomUUID()}),{status:404});
 }finally{db.close();}
});
