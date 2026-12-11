import {randomBytes,createCipheriv,createDecipheriv,createHash} from 'node:crypto';
import {createLegacyConversationRepository} from './conversation-repository.mjs';
import {normalizePhoto} from './photos.mjs';
import {validateVoice} from './voice.mjs';
import {stickers} from '../web/stickers.js';

const DAY=86400000;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const fail=(status,message)=>Object.assign(new Error(message),{status});
const digest=text=>createHash('sha256').update(text).digest('hex');

// Volatile queue. The server can decrypt it; this is NOT end-to-end encryption.
export function createMessageQueue(db,{clock=Date.now,maxRecords=5000,maxBytes=24*1024*1024,repository=createLegacyConversationRepository(db),asyncAccess=false}={}){
 // Queue contents stay process-local. The async driver serializes state changes
 // while permission queries run; it does not persist content in PostgreSQL.
 let tail=Promise.resolve(),waiting=0;
 function sync(program){
  let step=program.next();
  while(!step.done)step=program.next(step.value());
  return step.value;
 }
 function execute(program){
  if(!asyncAccess)return sync(program);
  if(waiting>=256)return Promise.reject(fail(503,'Fila temporariamente indisponível.'));
  waiting++;
  const job=tail.then(async()=>{
   let step=program.next();
   while(!step.done)step=program.next(await step.value());
   return step.value;
  });
  tail=job.catch(()=>{});
  return job.finally(()=>{waiting--;});
 }
 const key=randomBytes(32);
 const records=new Map();
 const activity=new Map();
 function* eligible(conversation,user,now){
  return yield ()=>repository.eligible(conversation,user,now);
 }
 function* sweep(now=clock()){
  for(const [id,a] of activity)if(a.until<=now)activity.delete(id);
  const candidates=new Set();
  for(const [id,r] of records){
   if(r.expires_at<=now){records.delete(id);continue;}
   candidates.add(r.conversation);
  }
  if(candidates.size){
   const active=new Set(yield ()=>repository.activeMany([...candidates],now));
   for(const [id,r] of records)if(!active.has(r.conversation))records.delete(id);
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
 function* send(conversation,user,input,preparedPhoto){
  const kind=input.kind??'text';let content;
  if(kind==='text'){
   const text=typeof input.text==='string'?input.text.trim():'';
   if(!text||text.length>2000)throw fail(400,'Mensagem inválida.');
   content={kind,text};
  }else if(kind==='sticker'){
   if(typeof input.sticker!=='string'||!Object.hasOwn(stickers,input.sticker))throw fail(400,'Figurinha inválida.');
   content={kind,sticker:input.sticker};
  }else if(kind==='voice'){
   content={kind,...validateVoice(input.audio)};
  }else if(kind==='photo'){
   if(!Buffer.isBuffer(preparedPhoto)||preparedPhoto.length>1024*1024||!preparedPhoto.length)throw fail(400,'Foto inválida ou maior que 1 MB após compressão.');
   content={kind,photo:preparedPhoto.toString('base64')};
  }else throw fail(400,'Tipo de mensagem inválido.');
  if(input.reply_to!==undefined&&input.reply_to!==null){
   const reply=input.reply_to;
   if(typeof reply!=='object'||Array.isArray(reply)||typeof reply.id!=='string'||!UUID.test(reply.id)||!['incoming','outgoing'].includes(reply.direction))throw fail(400,'Referência de resposta inválida.');
   content.reply_to={id:reply.id,direction:reply.direction};
  }
  if(input.forwarded!==undefined&&typeof input.forwarded!=='boolean')throw fail(400,'Indicador de encaminhamento inválido.');
  if(input.forwarded){
   if(!['text','sticker'].includes(kind)||content.reply_to)throw fail(400,'Encaminhamento indisponível para este conteúdo.');
   content.forwarded=true;
  }
  const encoded=JSON.stringify(content),hash=digest(encoded);
  const now=clock();
  yield* sweep(now);
  const row=yield* eligible(conversation,user,now);
  if(typeof input.id!=='string'||!UUID.test(input.id))throw fail(400,'Mensagem inválida.');
  const id=conversation+':'+user+':'+input.id;
  const existing=records.get(id);
  if(existing){
   if(existing.hash!==hash)throw fail(409,'Identificador já utilizado.');
   return {id:existing.message_id,created_at:existing.created_at,expires_at:existing.expires_at};
  }
  const recipient=row.sender_id===user?row.recipient_id:row.sender_id;
  let pending=0,sent=0,bytes=0,conversationBytes=0;
  for(const r of records.values()){
   if(r.sender===user&&r.created_at>now-60000)sent++;
   if(r.payload){bytes+=r.payload.data.length;if(r.conversation===conversation){pending++;conversationBytes+=r.payload.data.length;}}
  }
  if(sent>=30||pending>=100||records.size>=maxRecords||bytes+Buffer.byteLength(encoded)>maxBytes||conversationBytes+Buffer.byteLength(encoded)>4*1024*1024)throw fail(429,'Fila temporariamente cheia. Tente novamente mais tarde.');
  const r={conversation,sender:user,recipient,message_id:input.id,hash,payload:encrypt(encoded),created_at:now,expires_at:Math.min(now+DAY,row.expires_at)};
  records.set(id,r);
  return {id:r.message_id,created_at:r.created_at,expires_at:r.expires_at};
 }
 function* receive(conversation,user){
  const now=clock();yield* sweep(now);yield* eligible(conversation,user,now);
  const result=[];let bytes=0;
  const pending=[...records.values()].filter(r=>r.conversation===conversation&&r.recipient===user&&r.payload).sort((a,b)=>a.created_at-b.created_at);
  for(const r of pending){
   if(result.length>=50||bytes+r.payload.data.length>2*1024*1024)break;
   bytes+=r.payload.data.length;
   result.push({id:r.message_id,...JSON.parse(decrypt(r.payload)),created_at:r.created_at,expires_at:r.expires_at});
  }
  return result;
 }
 function* ack(conversation,user,ids){
  const now=clock();yield* sweep(now);yield* eligible(conversation,user,now);
  if(!Array.isArray(ids)||ids.length>50||ids.some(id=>typeof id!=='string'||!UUID.test(id)))throw fail(400,'Confirmação inválida.');
  const set=new Set(ids);let acknowledged=0;
  for(const r of records.values()){
   if(r.conversation===conversation&&r.recipient===user&&set.has(r.message_id)&&r.payload){r.payload=null;r.delivered_at=now;acknowledged++;}
  }
  return {acknowledged};
 }
 function* receipts(conversation,user){
  const now=clock();yield* sweep(now);yield* eligible(conversation,user,now);
  return [...records.values()].filter(r=>r.conversation===conversation&&r.sender===user&&r.delivered_at!==undefined).map(r=>({id:r.message_id,delivered_at:r.delivered_at}));
 }
 function* inbox(user){
  yield* sweep(clock());const counts=new Map();
  for(const r of records.values())if(r.recipient===user&&r.payload)counts.set(r.conversation,(counts.get(r.conversation)||0)+1);
  return {total:[...counts.values()].reduce((a,b)=>a+b,0),items:[...counts].map(([id,pending])=>({id,pending}))};
 }
 function* setActivity(conversation,user,state){
  const now=clock();yield* eligible(conversation,user,now);
  if(!['idle','typing','recording'].includes(state))throw fail(400,'Atividade inválida.');
  for(const [id,a] of activity)if(a.until<=now)activity.delete(id);
  const key=conversation+':'+user;
  if(state==='idle'){activity.delete(key);return;}
  if(!activity.has(key)&&activity.size>=5000)throw fail(429,'Atividade temporariamente indisponível.');
  activity.set(key,{state,until:now+6000});
 }
 function* peerActivity(conversation,user){
  const now=clock(),row=yield* eligible(conversation,user,now);
  const peer=row.sender_id===user?row.recipient_id:row.sender_id;
  const key=conversation+':'+peer,a=activity.get(key);
  if(!a||a.until<=now){activity.delete(key);return {state:'idle'};}
  return {state:a.state};
 }
 return {
  send:(...a)=>execute(send(...a)),receive:(...a)=>execute(receive(...a)),ack:(...a)=>execute(ack(...a)),
  sweep:(...a)=>execute(sweep(...a)),receipts:(...a)=>execute(receipts(...a)),inbox:(...a)=>execute(inbox(...a)),
  setActivity:(...a)=>execute(setActivity(...a)),peerActivity:(...a)=>execute(peerActivity(...a)),
  authorize:(conversation,user)=>execute(eligible(conversation,user,clock()))
 };
}
export function makeMessages(queue,{clock,requireAccount,body,json}){
 let activeUploads=0;
 return async function messages(req,res,path){
  if(path==='/api/conversations/inbox'&&req.method==='GET')return json(res,200,await queue.inbox((await requireAccount(req,clock())).id));
  const activityRoute=path.match(/^\/api\/conversations\/([a-f0-9-]{36})\/activity$/);
  if(activityRoute){
   const user=(await requireAccount(req,clock())).id,id=activityRoute[1];
   if(req.method==='GET')return json(res,200,await queue.peerActivity(id,user));
   if(req.method==='POST'){
    await queue.authorize(id,user);const input=await body(req,1024);
    if((await requireAccount(req,clock())).id!==user)throw fail(401,'Sessão alterada.');
    await queue.setActivity(id,user,input.state);return json(res,200,{ok:true});
   }
   throw fail(405,'Método não permitido.');
  }
  const match=path.match(/^\/api\/conversations\/([a-f0-9-]{36})\/messages(\/(?:ack|receipts))?$/);
  if(!match)throw fail(404,'Rota não encontrada.');
  const user=(await requireAccount(req,clock())).id,conversation=match[1];
  if(req.method==='GET'&&match[2]==='/receipts')return json(res,200,{items:await queue.receipts(conversation,user)});
  if(req.method==='GET'&&!match[2])return json(res,200,{items:await queue.receive(conversation,user)});
  if(req.method==='POST'&&match[2]!=='/receipts'){
   await queue.authorize(conversation,user);
   if(match[2]){
    const input=await body(req);
    if((await requireAccount(req,clock())).id!==user)throw fail(401,'Sessão alterada.');
    return json(res,200,await queue.ack(conversation,user,input.ids));
   }
   if(activeUploads>=4)throw fail(429,'Aguarde e tente novamente.');
   activeUploads++;
   try{
    const input=await body(req,3*1024*1024);
    if((await requireAccount(req,clock())).id!==user)throw fail(401,'Sessão alterada.');
    await queue.authorize(conversation,user);
    const photo=input.kind==='photo'?await normalizePhoto(input.photo):undefined;
    if((await requireAccount(req,clock())).id!==user)throw fail(401,'Sessão alterada.');
    const receipt=await queue.send(conversation,user,input,photo);
    return json(res,201,photo?{...receipt,photo:photo.toString('base64')}:receipt);
   }finally{activeUploads--;}
  }
  throw fail(405,'Método não permitido.');
 };
}
