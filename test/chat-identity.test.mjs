import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {openStore} from '../test-support/store.mjs';
import {displayName,setDisplayName,approvedPhoto} from '../server/chat-identity.mjs';
import {makeConversations} from '../server/conversations.mjs';
test('nome opcional e foto temporária somente para participantes autorizados',async()=>{
 const db=openStore(),now=1000;try{
  const a=randomUUID(),b=randomUUID(),c=randomUUID(),listing=randomUUID(),chat=randomUUID();
  for(const id of [a,b,c])db.prepare('INSERT INTO accounts VALUES (?,?,?,?)').run(id,id+'@example.test','fixture',now);
  assert.equal(setDisplayName(db,b,'  Maria  Silva  '),'Maria Silva');
  assert.equal(displayName(db,b),'Maria Silva');
  assert.throws(()=>setDisplayName(db,b,'x'.repeat(41)),{status:400});
  db.prepare("INSERT INTO listings VALUES (?,?,?,?,?,?,?,?,?,?)").run(listing,b,'amizades','RPG','Grupo','BA','Salvador',now,now+100,'approved');
  db.prepare('INSERT INTO listing_photos VALUES (?,?)').run(listing,Buffer.from('fixture'));
  db.prepare('INSERT INTO conversations VALUES (?,?,?,?,?,?,?,?,?)').run(chat,a,b,listing,'RPG','Pessoa','accepted',now,now+1000);
  assert.equal(approvedPhoto(db,b,now),listing);assert.equal(approvedPhoto(db,b,now+101),null);
  let stamp=now;
  const handler=makeConversations(db,{clock:()=>stamp,presence:{get:()=> 'offline'},requireAccount:req=>({id:req.user}),body:async()=>({}),json:(res,status,data)=>({status,data})});
  const path='/api/conversations/'+chat;
  const response=await handler({method:'GET',user:a},{},path);
  assert.equal(response.data.label,'Maria Silva');assert.match(response.data.avatar_url,/avatar\/peer/);assert.ok(!Object.hasOwn(response.data,'recipient_id'));
  let bytes;
  const res={writeHead(status){assert.equal(status,200);},end(value){bytes=Buffer.from(value);}};
  await handler({method:'GET',user:a},res,path+'/avatar/peer');assert.equal(bytes.toString(),'fixture');
  await assert.rejects(handler({method:'GET',user:c},res,path+'/avatar/peer'),{status:404});
  stamp=now+101;await assert.rejects(handler({method:'GET',user:a},res,path+'/avatar/peer'),{status:404});
  stamp=now;db.prepare('INSERT INTO blocks VALUES (?,?,?,?)').run(randomUUID(),a,b,now);
  await assert.rejects(handler({method:'GET',user:a},res,path+'/avatar/peer'),{status:404});
  assert.equal(setDisplayName(db,b,''),null);assert.equal(displayName(db,b),null);
 }finally{db.close();}
});
