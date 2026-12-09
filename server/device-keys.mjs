import {randomBytes,createPublicKey,createHash,verify} from 'node:crypto';
import {keyTranscript,fingerprintTranscript,publicPart} from '../web/key-protocol.js';
import {isBlocked} from './safety.mjs';
const fail=(status,message)=>Object.assign(Error(message),{status});
function decode(value,size){
 if(typeof value!=='string'||! /^[A-Za-z0-9_-]+$/.test(value)||value.length!==Math.ceil(size*4/3))throw fail(400,'Codificação inválida.');
 const raw=Buffer.from(value,'base64url');
 if(raw.length!==size||raw.toString('base64url')!==value)throw fail(400,'Codificação inválida.');
 return raw;
}
function checkedKey(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==4||
 value.kty!=='EC'||value.crv!=='P-256'||!Object.keys(value).every(k=>['kty','crv','x','y'].includes(k)))throw fail(400,'Chave pública inválida.');
 decode(value.x,32);decode(value.y,32);
 const jwk=publicPart(value);
 try{return {jwk,key:createPublicKey({key:jwk,format:'jwk'})};}catch{throw fail(400,'Ponto de curva inválido.');}
}
function session(db,hash,account,now){
 const row=db.prepare('SELECT d.id,s.expires_at FROM session_devices d JOIN sessions s ON s.token_hash=d.token_hash WHERE s.token_hash=? AND s.account_id=? AND s.expires_at>?').get(hash,account,now);
 if(!row)throw fail(401,'Sessão expirada.');
 return row;
}
function registered(db,id){
 const key=db.prepare('SELECT signing_key,agreement_key,fingerprint,created_at FROM session_keys WHERE session_id=?').get(id);
 return key?{signing:JSON.parse(key.signing_key),agreement:JSON.parse(key.agreement_key),fingerprint:key.fingerprint,created_at:key.created_at}:null;
}
export function makeDeviceKeys(db,{clock,requireAccount,sessionHash,body,json}){
 return async function deviceKeys(req,res,path){
  const now=clock(),user=requireAccount(req,now).id,hash=sessionHash(req),current=session(db,hash,user,now);
  if(path==='/api/me/keys'&&req.method==='GET')return json(res,200,{session_id:current.id,expires_at:current.expires_at,account_id:user,key:registered(db,current.id)});
  if(path==='/api/me/keys/challenge'&&req.method==='POST'){
   if(registered(db,current.id))throw fail(409,'Esta sessão já possui chaves registradas.');
   const nonce=randomBytes(32).toString('base64url'),expires=Math.min(now+120000,current.expires_at);
   db.prepare('INSERT INTO session_key_challenges VALUES (?,?,?) ON CONFLICT(session_id) DO UPDATE SET nonce=excluded.nonce,expires_at=excluded.expires_at').run(current.id,nonce,expires);
   return json(res,201,{session_id:current.id,nonce,expires_at:expires});
  }
  if(path==='/api/me/keys'&&req.method==='POST'){
   const input=await body(req,4096),stamp=clock();
   if(requireAccount(req,stamp).id!==user||sessionHash(req)!==hash)throw fail(401,'Sessão alterada.');
   const fresh=session(db,hash,user,stamp);
   if(input.session_id!==fresh.id)throw fail(409,'Sessão alterada.');
   const signing=checkedKey(input.signing),agreement=checkedKey(input.agreement);
   if(signing.jwk.x===agreement.jwk.x&&signing.jwk.y===agreement.jwk.y)throw fail(400,'Use chaves distintas.');
   decode(input.nonce,32);const signature=decode(input.signature,64);
   const fingerprint=createHash('sha256').update(fingerprintTranscript(signing.jwk,agreement.jwk)).digest('hex');
   const existing=registered(db,fresh.id);
   if(existing)throw fail(409,'Chaves já registradas. Encerre a sessão para substituí-las.');
   const challenge=db.prepare('SELECT nonce,expires_at FROM session_key_challenges WHERE session_id=?').get(fresh.id);
   if(!challenge||challenge.nonce!==input.nonce||challenge.expires_at<=stamp)throw fail(409,'Desafio expirado ou inválido.');
   const transcript=keyTranscript(fresh.id,input.nonce,signing.jwk,agreement.jwk);
   if(!verify('sha256',Buffer.from(transcript),{key:signing.key,dsaEncoding:'ieee-p1363'},signature))throw fail(400,'Assinatura inválida.');
   db.exec('BEGIN IMMEDIATE');
   try{
    const removed=db.prepare('DELETE FROM session_key_challenges WHERE session_id=? AND nonce=? AND expires_at>?').run(fresh.id,input.nonce,stamp);
    if(!removed.changes)throw fail(409,'Desafio já utilizado.');
    db.prepare('INSERT INTO session_keys VALUES (?,?,?,?,?)').run(fresh.id,JSON.stringify(signing.jwk),JSON.stringify(agreement.jwk),fingerprint,stamp);
    db.exec('COMMIT');
   }catch(error){db.exec('ROLLBACK');throw error;}
   return json(res,201,{session_id:fresh.id,key:registered(db,fresh.id)});
  }
  const match=path.match(/^\/api\/conversations\/([a-f0-9-]{36})\/keys$/);
  if(match&&req.method==='GET'){
   const row=db.prepare("SELECT sender_id,recipient_id FROM conversations WHERE id=? AND status='accepted' AND expires_at>? AND (sender_id=? OR recipient_id=?)").get(match[1],now,user,user);
   if(!row||isBlocked(db,row.sender_id,row.recipient_id))throw fail(404,'Conversa indisponível.');
   const peer=row.sender_id===user?row.recipient_id:row.sender_id;
   const items=db.prepare('SELECT d.id,k.signing_key,k.agreement_key,k.fingerprint,k.created_at FROM session_keys k JOIN session_devices d ON d.id=k.session_id JOIN sessions s ON s.token_hash=d.token_hash WHERE s.account_id=? AND s.expires_at>? ORDER BY d.id LIMIT 20').all(peer,now);
   return json(res,200,{items:items.map(r=>({session_id:r.id,signing:JSON.parse(r.signing_key),agreement:JSON.parse(r.agreement_key),fingerprint:r.fingerprint,created_at:r.created_at}))});
  }
  throw fail(405,'Método não permitido.');
 };
}
