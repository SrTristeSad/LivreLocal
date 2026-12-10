import {createPublicKey,verify,createHash} from 'node:crypto';
import {isBlocked} from './safety.mjs';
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
export function createSealedTransport(db,{clock=Date.now,maxRecords=1000,maxBytes=8*1024*1024}={}){
 const records=new Map();
 function device(id,now){
  return db.prepare('SELECT d.id,s.account_id,s.expires_at,k.signing_key,k.fingerprint FROM session_devices d JOIN sessions s ON s.token_hash=d.token_hash JOIN session_keys k ON k.session_id=d.id WHERE d.id=? AND s.expires_at>?').get(id,now);
 }
 function context(conversation,session,now){
  const me=device(session,now);
  if(!me)throw fail(409,'Registre as chaves desta sessão.');
  const row=db.prepare("SELECT * FROM conversations WHERE id=? AND status='accepted' AND expires_at>? AND (sender_id=? OR recipient_id=?)").get(conversation,now,me.account_id,me.account_id);
  if(!row||isBlocked(db,row.sender_id,row.recipient_id))throw fail(404,'Conversa indisponível.');
  return {me,row,peerAccount:row.sender_id===me.account_id?row.recipient_id:row.sender_id};
 }
 function pair(conversation,session,now){
  const c=context(conversation,session,now);
  const consent=db.prepare('SELECT peer_id FROM sealed_consents WHERE conversation_id=? AND session_id=?').get(conversation,session);
  const peer=consent&&device(consent.peer_id,now);
  const reverse=peer&&db.prepare('SELECT peer_id FROM sealed_consents WHERE conversation_id=? AND session_id=?').get(conversation,peer.id);
  return {...c,peer:peer?.account_id===c.peerAccount?peer:null,ready:!!peer&&peer.account_id===c.peerAccount&&reverse?.peer_id===session};
 }
 function state(conversation,session){
  const p=pair(conversation,session,clock());
  return {peer_id:p.peer?.id||null,ready:p.ready};
 }
 function consent(conversation,session,peerId){
  const now=clock(),c=context(conversation,session,now);
  if(!UUID.test(peerId))throw fail(400,'Sessão de destino inválida.');
  const peer=device(peerId,now);
  if(!peer||peer.account_id!==c.peerAccount)throw fail(404,'Sessão de destino indisponível.');
  const previous=db.prepare('SELECT peer_id FROM sealed_consents WHERE conversation_id=? AND session_id=?').get(conversation,session);
  if(previous&&previous.peer_id!==peerId)throw fail(409,'Desative o par anterior antes de trocar de dispositivo.');
  db.prepare('INSERT OR IGNORE INTO sealed_consents VALUES (?,?,?)').run(conversation,session,peerId);
  return state(conversation,session);
 }
 function revoke(conversation,session){
  context(conversation,session,clock());
  const old=db.prepare('SELECT peer_id FROM sealed_consents WHERE conversation_id=? AND session_id=?').get(conversation,session);
  db.prepare('DELETE FROM sealed_consents WHERE conversation_id=? AND session_id=?').run(conversation,session);
  if(old)db.prepare('DELETE FROM sealed_consents WHERE conversation_id=? AND session_id=? AND peer_id=?').run(conversation,old.peer_id,session);
  sweep();return {ok:true};
 }
 function sweep(now=clock()){
  for(const [key,r] of records){
   if(r.expires_at<=now){records.delete(key);continue;}
   try{const p=pair(r.conversation,r.sender,now);if(!p.ready||p.peer.id!==r.recipient)records.delete(key);}
   catch{records.delete(key);}
  }
 }
 function requirePair(conversation,session,now){
  const p=pair(conversation,session,now);
  if(!p.ready)throw fail(409,'As duas sessões precisam aceitar o modo cifrado.');
  return p;
 }
 function send(conversation,session,e){
  const now=clock(),p=requirePair(conversation,session,now);
  const fields=['version','conversation','id','sender','recipient','sender_fingerprint','recipient_fingerprint','salt','iv','ciphertext','signature'];
  if(!e||typeof e!=='object'||Array.isArray(e)||Object.keys(e).length!==fields.length||!fields.every(k=>Object.hasOwn(e,k))||e.version!==VERSION||e.conversation!==conversation||!UUID.test(e.id)||e.sender!==session||e.recipient!==p.peer.id||e.sender_fingerprint!==p.me.fingerprint||e.recipient_fingerprint!==p.peer.fingerprint)throw fail(400,'Envelope ou par de sessões inválido.');
  decode(e.salt,32);decode(e.iv,12);decode(e.ciphertext,17,MAX_CIPHERTEXT);const signature=decode(e.signature,64);
  const key=createPublicKey({key:JSON.parse(p.me.signing_key),format:'jwk'});
  if(!verify('sha256',Buffer.from(JSON.stringify([header(e),e.ciphertext])),{key,dsaEncoding:'ieee-p1363'},signature))throw fail(400,'Assinatura inválida.');
  const canonical=Object.fromEntries(fields.map(k=>[k,e[k]])),encoded=JSON.stringify(canonical),hash=createHash('sha256').update(encoded).digest('hex');
  sweep(now);
  const id=conversation+':'+session+':'+e.id,old=records.get(id);
  if(old){if(old.hash!==hash)throw fail(409,'Identificador já utilizado.');return {id:e.id,created_at:old.created_at,expires_at:old.expires_at};}
  if(db.prepare('SELECT 1 FROM sealed_message_ids WHERE conversation_id=? AND sender_session=? AND message_id=?').get(conversation,session,e.id))throw fail(409,'Identificador já utilizado; entrega anterior não pode ser confirmada.');
  let bytes=0,pending=0,recent=0;
  for(const r of records.values()){bytes+=r.bytes;if(r.conversation===conversation&&r.envelope)pending++;if(r.sender===session&&r.created_at>now-60000)recent++;}
  if(records.size>=maxRecords||bytes+Buffer.byteLength(encoded)>maxBytes||pending>=50||recent>=20||db.prepare('SELECT count(*) AS n FROM sealed_message_ids WHERE conversation_id=?').get(conversation).n>=2000)throw fail(429,'Limite do transporte experimental atingido.');
  const expires_at=Math.min(now+DAY,p.row.expires_at,p.me.expires_at,p.peer.expires_at);
  db.prepare('INSERT INTO sealed_message_ids VALUES (?,?,?)').run(conversation,session,e.id);
  records.set(id,{conversation,sender:session,recipient:p.peer.id,id:e.id,envelope:canonical,hash,bytes:Buffer.byteLength(encoded),created_at:now,expires_at});
  return {id:e.id,created_at:now,expires_at};
 }
 function receive(conversation,session){
  const now=clock();requirePair(conversation,session,now);sweep(now);
  const items=[];let bytes=0;
  for(const r of records.values()){
   if(r.conversation!==conversation||r.recipient!==session||!r.envelope)continue;
   if(items.length>=20||bytes+r.bytes>MAX_BATCH)break;
   bytes+=r.bytes;items.push({envelope:r.envelope,created_at:r.created_at,expires_at:r.expires_at});
  }
  return {items};
 }
 function ack(conversation,session,ids){
  const now=clock();requirePair(conversation,session,now);sweep(now);
  if(!Array.isArray(ids)||ids.length>20||ids.some(id=>typeof id!=='string'||!UUID.test(id)))throw fail(400,'Confirmação inválida.');
  const set=new Set(ids);let count=0;
  for(const r of records.values())if(r.conversation===conversation&&r.recipient===session&&r.envelope&&set.has(r.id)){r.envelope=null;r.bytes=0;r.delivered_at=now;count++;}
  return {acknowledged:count};
 }
 function receipts(conversation,session){
  const now=clock(),p=requirePair(conversation,session,now);sweep(now);
  return {items:[...records.values()].filter(r=>r.conversation===conversation&&r.sender===session&&r.recipient===p.peer.id&&r.delivered_at!==undefined).map(r=>({id:r.id,delivered_at:r.delivered_at}))};
 }
 function inbox(session){
  const now=clock();
  if(!device(session,now))return {total:0,items:[]};
  sweep(now);
  const counts=new Map();
  for(const r of records.values())if(r.recipient===session&&r.envelope)counts.set(r.conversation,(counts.get(r.conversation)||0)+1);
  return {total:[...counts.values()].reduce((a,b)=>a+b,0),items:[...counts].map(([id,pending])=>({id,pending}))};
 }
 return {state,consent,revoke,send,receive,ack,receipts,inbox,sweep};
}
export function makeSealedApi(db,queue,{clock,requireAccount,sessionHash,body,json}){
 let activeUploads=0;
 return async(req,res,path)=>{
  if(path==='/api/conversations/sealed-inbox'){
   if(req.method!=='GET')throw fail(405,'Método não permitido.');
   const now=clock(),user=requireAccount(req,now).id,hash=sessionHash(req);
   const current=db.prepare('SELECT d.id FROM session_devices d JOIN sessions s ON s.token_hash=d.token_hash WHERE s.token_hash=? AND s.account_id=? AND s.expires_at>?').get(hash,user,now);
   if(!current)throw fail(401,'Sessão expirada.');
   return json(res,200,queue.inbox(current.id));
  }
  const match=path.match(/^\/api\/conversations\/([a-f0-9-]{36})\/sealed(?:\/(consent|messages|ack|receipts))?$/);
  if(!match)throw fail(404,'Rota não encontrada.');
  const user=requireAccount(req,clock()).id,hash=sessionHash(req),id=match[1];
  function current(){
   const now=clock();
   if(requireAccount(req,now).id!==user||sessionHash(req)!==hash)throw fail(401,'Sessão alterada.');
   const row=db.prepare('SELECT d.id FROM session_devices d JOIN sessions s ON s.token_hash=d.token_hash WHERE s.token_hash=? AND s.account_id=? AND s.expires_at>?').get(hash,user,now);
   if(!row)throw fail(401,'Sessão expirada.');return row.id;
  }
  const session=current(),op=match[2];
  if(req.method==='GET'&&!op)return json(res,200,queue.state(id,session));
  if(req.method==='GET'&&op==='receipts')return json(res,200,queue.receipts(id,session));
  if(req.method==='GET'&&op==='messages')return json(res,200,queue.receive(id,session));
  if(req.method==='DELETE'&&op==='consent')return json(res,200,queue.revoke(id,session));
  if(req.method==='POST'&&op){
   if(op==='messages'){
    if(activeUploads>=4)throw fail(429,'Aguarde e tente novamente.');
    activeUploads++;
    try{const input=await body(req,2100000);if(current()!==session)throw fail(401,'Sessão alterada.');return json(res,201,queue.send(id,session,input));}finally{activeUploads--;}
   }
   const input=await body(req,2048);
   if(current()!==session)throw fail(401,'Sessão alterada.');
   if(op==='consent')return json(res,200,queue.consent(id,session,input.peer_id));
   if(op==='ack')return json(res,200,queue.ack(id,session,input.ids));
  }
  throw fail(405,'Método não permitido.');
 };
}
