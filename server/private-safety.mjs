import {createLegacyPrivateRepository} from './private-repository.mjs';
import {reportReasons} from './safety.mjs';
import {normalizePhoto} from './photos.mjs';
import {validateVoice} from './voice.mjs';
import {stickers} from '../web/stickers.js';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const fail=(status,message)=>Object.assign(Error(message),{status});
async function evidenceFor(kind,provided){
 if(provided==null)return null;
 if(typeof provided!=='object'||Array.isArray(provided))throw fail(400,'Evidência inválida.');
 if(kind==='text'){
  if(typeof provided.text!=='string'||!provided.text.trim()||provided.text.length>2000)throw fail(400,'Texto inválido.');
  return JSON.stringify({text:provided.text});
 }
 if(kind==='sticker'){
  if(typeof provided.sticker!=='string'||!Object.hasOwn(stickers,provided.sticker))throw fail(400,'Figurinha inválida.');
  return JSON.stringify({sticker:provided.sticker});
 }
 if(kind==='voice')return JSON.stringify(validateVoice(provided.audio));
 if(kind==='photo'){
  const jpeg=await normalizePhoto(provided.photo);
  if(jpeg.length>1024*1024)throw fail(400,'Foto maior que o limite.');
  return JSON.stringify({photo:jpeg.toString('base64')});
 }
 throw fail(400,'Tipo inválido.');
}
export function makePrivateSafety(db,{clock,requireAccount,requireModerator,body,json,queue,repository=createLegacyPrivateRepository(db)}){
 let uploads=0;
 return async function privateSafety(req,res,path){
  const admin=path.match(/^\/api\/admin\/private-reports(?:\/([a-f0-9-]{36})(\/evidence)?)?$/);
  if(admin){
   const user=(await requireModerator(req,clock())).id;
   if(req.method==='GET'&&!admin[1])return json(res,200,{items:await repository.queue(user)});
   if(req.method==='GET'&&admin[2])return json(res,200,await repository.evidence(admin[1],user));
   if(req.method==='POST'&&admin[1]&&!admin[2]){
    const input=await body(req,1024),now=clock();
    if((await requireModerator(req,now)).id!==user)throw fail(401,'Sessão alterada.');
    return json(res,200,await repository.review(admin[1],user,input.decision,now));
   }
   throw fail(405,'Método não permitido.');
  }
  const match=path.match(/^\/api\/conversations\/([a-f0-9-]{36})\/(block|report)$/);
  if(!match)throw fail(404,'Rota não encontrada.');
  if(req.method!=='POST')throw fail(405,'Método não permitido.');
  const user=(await requireAccount(req,clock())).id,id=match[1];
  if(match[2]==='block'){
   const result=await repository.block(id,user,clock());
   try{await queue?.sweep();}catch{/* Committed block still denies delivery. */}
   return json(res,200,result);
  }
  await repository.reportContext(id,user,clock());
  if(uploads>=3)throw fail(429,'Tente novamente mais tarde.');
  uploads++;
  try{
   const input=await body(req,3*1024*1024);
   if((await requireAccount(req,clock())).id!==user)throw fail(401,'Sessão alterada.');
   if(typeof input.message_id!=='string'||!UUID.test(input.message_id)||!reportReasons.includes(input.reason)||!['text','photo','sticker','voice'].includes(input.kind)||typeof (input.detail??'')!=='string'||(input.detail??'').length>500)throw fail(400,'Denúncia inválida.');
   if(input.evidence!=null&&input.share_evidence!==true)throw fail(400,'Confirme o compartilhamento da evidência.');
   await repository.reportContext(id,user,clock());
   const old=await repository.duplicate(id,input.message_id,user);
   if(old)return json(res,200,{id:old.id,duplicate:true});
   const evidence=await evidenceFor(input.kind,input.evidence),now=clock();
   if((await requireAccount(req,now)).id!==user)throw fail(401,'Sessão alterada.');
   const result=await repository.report(id,user,input,evidence,now);
   return json(res,result.duplicate?200:201,result);
  }finally{uploads--;}
 };
}
