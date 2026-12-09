import {randomUUID} from 'node:crypto';
import {reportReasons} from './safety.mjs';
import {normalizePhoto} from './photos.mjs';
import {validateVoice} from './voice.mjs';
import {stickers} from '../web/stickers.js';
const DAY=86400000,UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const fail=(status,message)=>Object.assign(Error(message),{status});
function participant(db,id,user,now){
 const row=db.prepare('SELECT * FROM conversations WHERE id=? AND expires_at>? AND (sender_id=? OR recipient_id=?)').get(id,now,user,user);
 if(!row)throw fail(404,'Conversa indisponível.');
 return {row,peer:row.sender_id===user?row.recipient_id:row.sender_id};
}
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
export function makePrivateSafety(db,{clock,requireAccount,requireModerator,body,json,queue}){
 let uploads=0;
 return async function privateSafety(req,res,path){
  const admin=path.match(/^\/api\/admin\/private-reports(?:\/([a-f0-9-]{36})(\/evidence)?)?$/);
  if(admin){
   const user=requireModerator(req,clock()).id;
   if(req.method==='GET'&&!admin[1]){
    const items=db.prepare("SELECT id,reason,detail,kind,created_at,evidence IS NOT NULL AS has_evidence FROM private_reports WHERE status='pending' AND reporter_id<>? AND target_id<>? ORDER BY CASE WHEN reason IN ('minor','nonconsensual') THEN 0 ELSE 1 END,created_at LIMIT 100").all(user,user);
    return json(res,200,{items});
   }
   if(req.method==='GET'&&admin[2]){
    const r=db.prepare("SELECT kind,evidence FROM private_reports WHERE id=? AND status='pending' AND reporter_id<>? AND target_id<>?").get(admin[1],user,user);
    if(!r||!r.evidence)throw fail(404,'Evidência indisponível.');
    return json(res,200,{kind:r.kind,evidence:JSON.parse(r.evidence),source:'user_submitted_unverified'});
   }
   if(req.method==='POST'&&admin[1]&&!admin[2]){
    const input=await body(req,1024),now=clock();
    if(requireModerator(req,now).id!==user)throw fail(401,'Sessão alterada.');
    if(!['reviewed','dismissed'].includes(input.decision))throw fail(400,'Decisão inválida.');
    const result=db.prepare("UPDATE private_reports SET status=?,reviewer_id=?,reviewed_at=? WHERE id=? AND status='pending' AND reporter_id<>? AND target_id<>?").run(input.decision,user,now,admin[1],user,user);
    if(!result.changes)throw fail(409,'Denúncia indisponível ou conflito de interesse.');
    return json(res,200,{ok:true});
   }
   throw fail(405,'Método não permitido.');
  }
  const match=path.match(/^\/api\/conversations\/([a-f0-9-]{36})\/(block|report)$/);
  if(!match)throw fail(404,'Rota não encontrada.');
  if(req.method!=='POST')throw fail(405,'Método não permitido.');
  const user=requireAccount(req,clock()).id,id=match[1];
  const initial=participant(db,id,user,clock());
  if(match[2]==='block'){
   const old=db.prepare('SELECT id FROM blocks WHERE owner_id=? AND target_id=?').get(user,initial.peer);
   if(old)return json(res,200,{id:old.id});
   if(db.prepare('SELECT count(*) AS n FROM blocks WHERE owner_id=?').get(user).n>=1000)throw fail(429,'Limite de bloqueios atingido.');
   const key=randomUUID();db.prepare('INSERT INTO blocks VALUES (?,?,?,?)').run(key,user,initial.peer,clock());queue?.sweep();
   return json(res,200,{id:key});
  }
  if(!['accepted','closed'].includes(initial.row.status))throw fail(409,'Conversa indisponível para denúncia.');
  if(uploads>=3)throw fail(429,'Tente novamente mais tarde.');
  uploads++;
  try{
   const input=await body(req,3*1024*1024);
   if(requireAccount(req,clock()).id!==user)throw fail(401,'Sessão alterada.');
   if(typeof input.message_id!=='string'||!UUID.test(input.message_id)||!reportReasons.includes(input.reason)||!['text','photo','sticker','voice'].includes(input.kind)||typeof (input.detail??'')!=='string'||(input.detail??'').length>500)throw fail(400,'Denúncia inválida.');
   if(input.evidence!=null&&input.share_evidence!==true)throw fail(400,'Confirme o compartilhamento da evidência.');
   const old=db.prepare('SELECT id FROM private_reports WHERE conversation_id=? AND message_id=? AND reporter_id=?').get(id,input.message_id,user);
   if(old)return json(res,200,{id:old.id,duplicate:true});
   const evidence=await evidenceFor(input.kind,input.evidence),now=clock();
   if(requireAccount(req,now).id!==user)throw fail(401,'Sessão alterada.');
   const {row,peer}=participant(db,id,user,now);
   if(!['accepted','closed'].includes(row.status))throw fail(409,'Conversa indisponível para denúncia.');
   db.exec('BEGIN IMMEDIATE');
   try{
    const duplicate=db.prepare('SELECT id FROM private_reports WHERE conversation_id=? AND message_id=? AND reporter_id=?').get(id,input.message_id,user);
    if(duplicate){db.exec('COMMIT');return json(res,200,{id:duplicate.id,duplicate:true});}
    if(db.prepare('SELECT count(*) AS n FROM private_reports WHERE reporter_id=? AND created_at>?').get(user,now-DAY).n>=5)throw fail(429,'Limite diário de denúncias privadas atingido.');
    if(db.prepare("SELECT count(*) AS n FROM private_reports WHERE reporter_id=? AND status='pending'").get(user).n>=20)throw fail(429,'Limite de denúncias pendentes atingido.');
    const capacity=db.prepare('SELECT count(*) AS n,coalesce(sum(length(evidence)),0) AS bytes FROM private_reports').get();
    if(capacity.n>=10000||capacity.bytes+(evidence?.length||0)>128*1024*1024)throw fail(503,'Fila de denúncias temporariamente indisponível.');
    const key=randomUUID();
    db.prepare('INSERT INTO private_reports(id,conversation_id,message_id,reporter_id,target_id,reason,detail,kind,evidence,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(key,id,input.message_id,user,peer,input.reason,(input.detail??'').trim(),input.kind,evidence,now);
    db.exec('COMMIT');return json(res,201,{id:key,duplicate:false});
   }catch(error){db.exec('ROLLBACK');throw error;}
  }finally{uploads--;}
 };
}
