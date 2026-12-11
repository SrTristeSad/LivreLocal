import {randomBytes,createPublicKey,createHash,verify} from 'node:crypto';
import {keyTranscript,fingerprintTranscript,publicPart} from '../web/key-protocol.js';
import {createLegacyDeviceRepository} from './device-repository.mjs';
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
export function makeDeviceKeys(db,{clock,requireAccount,sessionHash,body,json,repository=createLegacyDeviceRepository(db)}){
 return async function deviceKeys(req,res,path){
  const now=clock(),user=(await requireAccount(req,now)).id,hash=sessionHash(req);
  const current=await repository.session(hash,user,now);
  if(path==='/api/me/keys'&&req.method==='GET')return json(res,200,await repository.own(hash,user,now));
  if(path==='/api/me/keys/challenge'&&req.method==='POST')return json(res,201,await repository.challenge(hash,user,randomBytes(32).toString('base64url'),clock()));
  if(path==='/api/me/keys'&&req.method==='POST'){
   const input=await body(req,4096),stamp=clock();
   if((await requireAccount(req,stamp)).id!==user||sessionHash(req)!==hash)throw fail(401,'Sessão alterada.');
   const fresh=await repository.session(hash,user,stamp);
   if(input.session_id!==fresh.id||fresh.id!==current.id)throw fail(409,'Sessão alterada.');
   const signing=checkedKey(input.signing),agreement=checkedKey(input.agreement);
   if(signing.jwk.x===agreement.jwk.x&&signing.jwk.y===agreement.jwk.y)throw fail(400,'Use chaves distintas.');
   decode(input.nonce,32);const signature=decode(input.signature,64);
   const fingerprint=createHash('sha256').update(fingerprintTranscript(signing.jwk,agreement.jwk)).digest('hex');
   const transcript=keyTranscript(fresh.id,input.nonce,signing.jwk,agreement.jwk);
   if(!verify('sha256',Buffer.from(transcript),{key:signing.key,dsaEncoding:'ieee-p1363'},signature))throw fail(400,'Assinatura inválida.');
   const result=await repository.enroll({hash,user,sessionId:fresh.id,nonce:input.nonce,signing:signing.jwk,agreement:agreement.jwk,fingerprint,now:clock()});
   return json(res,201,result);
  }
  const match=path.match(/^\/api\/conversations\/([a-f0-9-]{36})\/keys$/);
  if(match&&req.method==='GET')return json(res,200,{items:await repository.directory(match[1],user,now)});
  throw fail(405,'Método não permitido.');
 };
}
