import {createPublicKey,verify,createHash} from 'node:crypto';
import {createLegacyDeviceRepository} from './device-repository.mjs';
const VERSION='livrelocal-envelope-experimental-v1',DAY=86400000,MAX_CIPHERTEXT=1500016,MAX_BATCH=2100000;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const fail=(status,message)=>Object.assign(Error(message),{status});
function decode(value,min,max=min){
 if(typeof value!=='string'||value.length>Math.ceil(max*4/3)||! /^[A-Za-z0-9_-]+$/.test(value))throw fail(400,'Envelope inválido.');
 const raw=Buffer.from(value,'base64url');
 if(raw.length<min||raw.length>max||raw.toString('base64url')!==value)throw fail(400,'Envelope inválido.');
 return raw;
}
function header(e){return JSON.stringify([VERSION,e.conversation,e.id,e.sender,e.recipient,e.sender_fingerprint,e.recipient_fingerprint,e.salt,e.iv]);}
export function createSealedTransport(db,{clock=Date.now,maxRecords=1000,maxBytes=8*1024*1024,repository=createLegacyDeviceRepository(db),asyncAccess=false}={}){
 const records=new Map();
 // Preserve synchronous callers while serializing async operations to protect
 // the RAM queue's limits and idempotency during PostgreSQL calls.
 let tail=Promise.resolve(),waiting=0;
 function execute(program){
  if(!asyncAccess){
   let step=program.next();
   while(!step.done)step=program.next(step.value());
   return step.value;
  }
  if(waiting>=128)return Promise.reject(fail(503,'Fila cifrada temporariamente indisponível.'));
  waiting++;
  const job=tail.then(async()=>{
   let step=program.next();
   while(!step.done)step=program.next(await step.value());
   return step.value;
  });
  tail=job.catch(()=>{});
  return job.finally(()=>{waiting--;});
 }
 function* state(conversation,session){
  const p=yield ()=>repository.pair(conversation,session,clock());
  return {peer_id:p.peer?.id||null,ready:p.ready};
 }
 function* consent(conversation,session,peerId){
  if(typeof peerId!=='string'||!UUID.test(peerId))throw fail(400,'Sessão de destino inválida.');
  // Sweep first, so previously revoked pairs cannot regain old envelopes
  // when the participants subsequently enable the same pair.
  yield* sweep();
  return yield ()=>repository.consent(conversation,session,peerId,clock());
 }
 function* revoke(conversation,session){
  const result=yield ()=>repository.revoke(conversation,session,clock());
  // Drop all local envelopes/receipts involving this session in the room,
  // even if subsequent database access fails.
  for(const [key,r] of records)if(r.conversation===conversation&&(r.sender===session||r.recipient===session))records.delete(key);
  return result;
 }
 const pairKey=r=>r.conversation+':'+r.sender+':'+r.recipient;
 function* sweep(now=clock()){
  const pairs=new Map();
  for(const [key,r] of records){
   if(r.expires_at<=now){records.delete(key);continue;}
   pairs.set(pairKey(r),{conversation:r.conversation,sender:r.sender,recipient:r.recipient});
  }
  if(pairs.size){
   // Database outages fail the operation rather than expose envelopes or
   // irreversibly discard valid messages merely because a query failed.
   const active=new Set((yield ()=>repository.activePairs([...pairs.values()],now)).map(pairKey));
   for(const [key,r] of records)if(!active.has(pairKey(r)))records.delete(key);
  }
 }
 function* requirePair(conversation,session,now){
  const p=yield ()=>repository.pair(conversation,session,now);
  if(!p.ready)throw fail(409,'As duas sessões precisam aceitar o modo cifrado.');
  return p;
 }
 function* send(conversation,session,e){
  yield* sweep();
  const now=clock(),p=yield* requirePair(conversation,session,now);
  const fields=['version','conversation','id','sender','recipient','sender_fingerprint','recipient_fingerprint','salt','iv','ciphertext','signature'];
  if(!e||typeof e!=='object'||Array.isArray(e)||Object.keys(e).length!==fields.length||!fields.every(k=>Object.hasOwn(e,k))||e.version!==VERSION||e.conversation!==conversation||!UUID.test(e.id)||e.sender!==session||e.recipient!==p.peer.id||e.sender_fingerprint!==p.me.fingerprint||e.recipient_fingerprint!==p.peer.fingerprint)throw fail(400,'Envelope ou par de sessões inválido.');
  decode(e.salt,32);decode(e.iv,12);decode(e.ciphertext,17,MAX_CIPHERTEXT);const signature=decode(e.signature,64);
  const key=createPublicKey({key:JSON.parse(p.me.signing_key),format:'jwk'});
  if(!verify('sha256',Buffer.from(JSON.stringify([header(e),e.ciphertext])),{key,dsaEncoding:'ieee-p1363'},signature))throw fail(400,'Assinatura inválida.');
  const canonical=Object.fromEntries(fields.map(k=>[k,e[k]])),encoded=JSON.stringify(canonical),hash=createHash('sha256').update(encoded).digest('hex');
  const id=conversation+':'+session+':'+e.id,old=records.get(id);
  if(old){if(old.hash!==hash)throw fail(409,'Identificador já utilizado.');return {id:e.id,created_at:old.created_at,expires_at:old.expires_at};}
  let bytes=0,pending=0,recent=0;
  for(const r of records.values()){bytes+=r.bytes;if(r.conversation===conversation&&r.envelope)pending++;if(r.sender===session&&r.created_at>now-60000)recent++;}
  if(records.size>=maxRecords||bytes+Buffer.byteLength(encoded)>maxBytes||pending>=50||recent>=20)throw fail(429,'Limite do transporte experimental atingido.');
  const stamp=clock();
  const reserved=yield ()=>repository.reserve(conversation,session,p.peer.id,e.id,stamp);
  const expires_at=Math.min(stamp+DAY,reserved.row.expires_at,reserved.me.expires_at,reserved.peer.expires_at);
  records.set(id,{conversation,sender:session,recipient:p.peer.id,id:e.id,envelope:canonical,hash,bytes:Buffer.byteLength(encoded),created_at:stamp,expires_at});
  return {id:e.id,created_at:stamp,expires_at};
 }
 function* receive(conversation,session){
  yield* sweep();
  const now=clock(),p=yield* requirePair(conversation,session,now);
  const items=[];let bytes=0;
  for(const r of records.values()){
   if(r.conversation!==conversation||r.recipient!==session||r.sender!==p.peer.id||!r.envelope)continue;
   if(items.length>=20||bytes+r.bytes>MAX_BATCH)break;
   bytes+=r.bytes;items.push({envelope:r.envelope,created_at:r.created_at,expires_at:r.expires_at});
  }
  return {items};
 }
 function* ack(conversation,session,ids){
  yield* sweep();
  const now=clock(),p=yield* requirePair(conversation,session,now);
  if(!Array.isArray(ids)||ids.length>20||ids.some(id=>typeof id!=='string'||!UUID.test(id)))throw fail(400,'Confirmação inválida.');
  const set=new Set(ids);let count=0;
  for(const r of records.values())if(r.conversation===conversation&&r.recipient===session&&r.sender===p.peer.id&&r.envelope&&set.has(r.id)){r.envelope=null;r.bytes=0;r.delivered_at=now;count++;}
  return {acknowledged:count};
 }
 function* receipts(conversation,session){
  yield* sweep();
  const now=clock(),p=yield* requirePair(conversation,session,now);
  return {items:[...records.values()].filter(r=>r.conversation===conversation&&r.sender===session&&r.recipient===p.peer.id&&r.delivered_at!==undefined).map(r=>({id:r.id,delivered_at:r.delivered_at}))};
 }
 function* inbox(session){
  const now=clock();
  if(!(yield ()=>repository.device(session,now)))return {total:0,items:[]};
  yield* sweep(now);
  const counts=new Map();
  for(const r of records.values())if(r.recipient===session&&r.envelope)counts.set(r.conversation,(counts.get(r.conversation)||0)+1);
  return {total:[...counts.values()].reduce((a,b)=>a+b,0),items:[...counts].map(([id,pending])=>({id,pending}))};
 }
 return {state:(...a)=>execute(state(...a)),consent:(...a)=>execute(consent(...a)),revoke:(...a)=>execute(revoke(...a)),send:(...a)=>execute(send(...a)),receive:(...a)=>execute(receive(...a)),ack:(...a)=>execute(ack(...a)),receipts:(...a)=>execute(receipts(...a)),inbox:(...a)=>execute(inbox(...a)),sweep:(...a)=>execute(sweep(...a))};
}
export function makeSealedApi(db,queue,{clock,requireAccount,sessionHash,body,json,repository=createLegacyDeviceRepository(db)}){
 let activeUploads=0;
 return async(req,res,path)=>{
  if(path==='/api/conversations/sealed-inbox'){
   if(req.method!=='GET')throw fail(405,'Método não permitido.');
   const now=clock(),user=(await requireAccount(req,now)).id,hash=sessionHash(req);
   const current=await repository.session(hash,user,now);
   if(!current)throw fail(401,'Sessão expirada.');
   return json(res,200,await queue.inbox(current.id));
  }
  const match=path.match(/^\/api\/conversations\/([a-f0-9-]{36})\/sealed(?:\/(consent|messages|ack|receipts))?$/);
  if(!match)throw fail(404,'Rota não encontrada.');
  const user=(await requireAccount(req,clock())).id,hash=sessionHash(req),id=match[1];
  async function current(){
   const now=clock();
   if((await requireAccount(req,now)).id!==user||sessionHash(req)!==hash)throw fail(401,'Sessão alterada.');
   const row=await repository.session(hash,user,now);
   if(!row)throw fail(401,'Sessão expirada.');return row.id;
  }
  const session=await current(),op=match[2];
  if(req.method==='GET'&&!op)return json(res,200,await queue.state(id,session));
  if(req.method==='GET'&&op==='receipts')return json(res,200,await queue.receipts(id,session));
  if(req.method==='GET'&&op==='messages')return json(res,200,await queue.receive(id,session));
  if(req.method==='DELETE'&&op==='consent')return json(res,200,await queue.revoke(id,session));
  if(req.method==='POST'&&op){
   if(op==='messages'){
    if(activeUploads>=4)throw fail(429,'Aguarde e tente novamente.');
    activeUploads++;
    try{const input=await body(req,2100000);if(await current()!==session)throw fail(401,'Sessão alterada.');return json(res,201,await queue.send(id,session,input));}finally{activeUploads--;}
   }
   const input=await body(req,2048);
   if(await current()!==session)throw fail(401,'Sessão alterada.');
   if(op==='consent')return json(res,200,await queue.consent(id,session,input.peer_id));
   if(op==='ack')return json(res,200,await queue.ack(id,session,input.ids));
  }
  throw fail(405,'Método não permitido.');
 };
}
