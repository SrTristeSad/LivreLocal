import {randomBytes,createCipheriv,createDecipheriv,createHash} from 'node:crypto';
import {isBlocked} from './safety.mjs';

const DAY=86400000;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const fail=(status,message)=>Object.assign(new Error(message),{status});
const digest=text=>createHash('sha256').update(text).digest('hex');

// Volatile queue. The server can decrypt it; this is NOT end-to-end encryption.
export function createMessageQueue(db,{clock=Date.now,maxRecords=5000}={}){
 const key=randomBytes(32);
 const records=new Map();
 function eligible(conversation,user,now){
  const row=db.prepare("SELECT * FROM conversations WHERE id=? AND status='accepted' AND expires_at>? AND (sender_id=? OR recipient_id=?)").get(conversation,now,user,user);
  if(!row||isBlocked(db,row.sender_id,row.recipient_id))throw fail(404,'Conversa indisponível.');
  return row;
 }
 function sweep(now=clock()){
  const active=new Map();
  for(const [id,r] of records){
   if(r.expires_at<=now){records.delete(id);continue;}
   if(!active.has(r.conversation)){
    const row=db.prepare("SELECT sender_id,recipient_id FROM conversations WHERE id=? AND status='accepted' AND expires_at>?").get(r.conversation,now);
    active.set(r.conversation,!!row&&!isBlocked(db,row.sender_id,row.recipient_id));
   }
   if(!active.get(r.conversation))records.delete(id);
  }
 }
 function encrypt(text){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
  const data=Buffer.concat([cipher.update(text,'utf8'),cipher.final()]);
  return {iv,data,tag:cipher.getAuthTag()};
 }
 function decrypt(value){
  const decipher=createDecipheriv('aes-256-gcm',key,value.iv);
  decipher.setAuthTag(value.tag);
  return Buffer.concat([decipher.update(value.data),decipher.final()]).toString('utf8');
 }
 function send(conversation,user,input){
  const now=clock(),row=eligible(conversation,user,now);
  const text=typeof input.text==='string'?input.text.trim():'';
  if(typeof input.id!=='string'||!UUID.test(input.id)||!text||text.length>2000)throw fail(400,'Mensagem inválida.');
  sweep(now);
  const id=conversation+':'+user+':'+input.id;
  const existing=records.get(id);
  if(existing){
   if(existing.hash!==digest(text))throw fail(409,'Identificador já utilizado.');
   return {id:existing.message_id,created_at:existing.created_at,expires_at:existing.expires_at};
  }
  const recipient=row.sender_id===user?row.recipient_id:row.sender_id;
  let pending=0,sent=0;
  for(const r of records.values()){
   if(r.sender===user&&r.created_at>now-60000)sent++;
   if(r.conversation===conversation&&r.payload)pending++;
  }
  if(sent>=30||pending>=100||records.size>=maxRecords)throw fail(429,'Fila temporariamente cheia. Tente novamente mais tarde.');
  const r={conversation,sender:user,recipient,message_id:input.id,hash:digest(text),payload:encrypt(text),created_at:now,expires_at:Math.min(now+DAY,row.expires_at)};
  records.set(id,r);
  return {id:r.message_id,created_at:r.created_at,expires_at:r.expires_at};
 }
 function receive(conversation,user){
  const now=clock();eligible(conversation,user,now);sweep(now);
  return [...records.values()].filter(r=>r.conversation===conversation&&r.recipient===user&&r.payload).sort((a,b)=>a.created_at-b.created_at).slice(0,50)
   .map(r=>({id:r.message_id,text:decrypt(r.payload),created_at:r.created_at,expires_at:r.expires_at}));
 }
 function ack(conversation,user,ids){
  const now=clock();eligible(conversation,user,now);sweep(now);
  if(!Array.isArray(ids)||ids.length>50||ids.some(id=>typeof id!=='string'||!UUID.test(id)))throw fail(400,'Confirmação inválida.');
  const set=new Set(ids);let acknowledged=0;
  for(const r of records.values()){
   if(r.conversation===conversation&&r.recipient===user&&set.has(r.message_id)&&r.payload){r.payload=null;acknowledged++;}
  }
  return {acknowledged};
 }
 return {send,receive,ack,sweep};
}
export function makeMessages(queue,{clock,requireAccount,body,json}){
 return async function messages(req,res,path){
  const match=path.match(/^\/api\/conversations\/([a-f0-9-]{36})\/messages(\/ack)?$/);
  if(!match)throw fail(404,'Rota não encontrada.');
  const user=requireAccount(req,clock()).id,conversation=match[1];
  if(req.method==='GET'&&!match[2])return json(res,200,{items:queue.receive(conversation,user)});
  if(req.method==='POST'){
   const input=await body(req);
   if(requireAccount(req,clock()).id!==user)throw fail(401,'Sessão alterada.');
   return json(res,match[2]?200:201,match[2]?queue.ack(conversation,user,input.ids):queue.send(conversation,user,input));
  }
  throw fail(405,'Método não permitido.');
 };
}
