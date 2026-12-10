// Experimental single-recipient envelope, used only by the separate test channel.
import {identityFingerprint} from './device-keys.js';
import {publicPart} from './key-protocol.js';
export const ENVELOPE_VERSION='livrelocal-envelope-experimental-v1';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const FP=/^[a-f0-9]{64}$/;
const MAX=1500000;
const utf8=value=>new TextEncoder().encode(value);
function assert(ok,message){if(!ok)throw Error(message);}
function encode(value){
 const bytes=new Uint8Array(value);let result='';
 for(let i=0;i<bytes.length;i+=8192)result+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return btoa(result).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
function decode(value,min,max=min){
 assert(typeof value==='string'&&value.length<=Math.ceil(max*4/3)&&/^[A-Za-z0-9_-]+$/.test(value),'Codificação inválida.');
 const raw=Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
 assert(raw.length>=min&&raw.length<=max&&encode(raw)===value,'Codificação inválida.');return raw;
}
export function normalizeFingerprint(value){
 return String(value??'').replace(/\s+/g,'').toLowerCase();
}
export async function verifyPeerKey(peer,expected,subtle=crypto.subtle){
 assert(peer&&UUID.test(peer.session_id)&&FP.test(expected),'Identidade de contato inválida.');
 for(const key of [peer.signing,peer.agreement]){
  assert(key&&Object.keys(key).length===4&&key.kty==='EC'&&key.crv==='P-256'&&Object.keys(key).every(k=>['kty','crv','x','y'].includes(k)),'Chave pública inválida.');
  decode(key.x,32);decode(key.y,32);
 }
 const fingerprint=await identityFingerprint(peer,subtle);
 assert(fingerprint===expected&&fingerprint===peer.fingerprint,'Código de segurança diferente.');
 const signing=await subtle.importKey('jwk',publicPart(peer.signing),{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
 const agreement=await subtle.importKey('jwk',publicPart(peer.agreement),{name:'ECDH',namedCurve:'P-256'},false,[]);
 return {session_id:peer.session_id,fingerprint,signing,agreement};
}
function header(e){
 return JSON.stringify([ENVELOPE_VERSION,e.conversation,e.id,e.sender,e.recipient,e.sender_fingerprint,e.recipient_fingerprint,e.salt,e.iv]);
}
async function derive(identity,peer,e,subtle){
 const bits=await subtle.deriveBits({name:'ECDH',public:peer.agreement},identity.agreementPrivate,256);
 try{
  const material=await subtle.importKey('raw',bits,'HKDF',false,['deriveKey']);
  return await subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:decode(e.salt,32),info:utf8(header(e))},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 }finally{new Uint8Array(bits).fill(0);}
}
function signatureBytes(e){return utf8(JSON.stringify([header(e),e.ciphertext]));}
function validLocal(identity){
 assert(identity&&UUID.test(identity.session)&&identity.signingPrivate?.type==='private'&&identity.agreementPrivate?.type==='private','Identidade local indisponível.');
 assert(identity.expires_at>Date.now(),'Identidade local expirada.');
}
export async function sealMessage({identity,peer,expectedFingerprint,conversation,id,plaintext},crypt=crypto){
 const subtle=crypt.subtle;validLocal(identity);
 assert(UUID.test(conversation)&&UUID.test(id)&&typeof plaintext==='string','Mensagem inválida.');
 const content=utf8(plaintext);assert(content.length>0&&content.length<=MAX,'Mensagem fora do limite.');
 const remote=await verifyPeerKey(peer,expectedFingerprint,subtle);
 assert(remote.session_id!==identity.session,'Dispositivos devem ser distintos.');
 const e={version:ENVELOPE_VERSION,conversation,id,sender:identity.session,recipient:remote.session_id,sender_fingerprint:await identityFingerprint(identity,subtle),recipient_fingerprint:remote.fingerprint,salt:encode(crypt.getRandomValues(new Uint8Array(32))),iv:encode(crypt.getRandomValues(new Uint8Array(12)))};
 const key=await derive(identity,remote,e,subtle);
 e.ciphertext=encode(await subtle.encrypt({name:'AES-GCM',iv:decode(e.iv,12),additionalData:utf8(header(e)),tagLength:128},key,content));
 e.signature=encode(await subtle.sign({name:'ECDSA',hash:'SHA-256'},identity.signingPrivate,signatureBytes(e)));
 return e;
}
async function openEnvelope({identity,peer,expectedFingerprint,conversation,envelope:e},crypt,ownCopy){
 const subtle=crypt.subtle;validLocal(identity);
 const fields=['version','conversation','id','sender','recipient','sender_fingerprint','recipient_fingerprint','salt','iv','ciphertext','signature'];
 assert(e&&Object.keys(e).length===fields.length&&fields.every(k=>Object.hasOwn(e,k))&&e.version===ENVELOPE_VERSION&&UUID.test(conversation)&&e.conversation===conversation&&UUID.test(e.id),'Envelope inválido.');
 const remote=await verifyPeerKey(peer,expectedFingerprint,subtle);
 const ownFingerprint=await identityFingerprint(identity,subtle);
 assert(ownCopy
  ?e.sender===identity.session&&e.recipient===remote.session_id&&e.sender_fingerprint===ownFingerprint&&e.recipient_fingerprint===remote.fingerprint
  :e.sender===remote.session_id&&e.recipient===identity.session&&e.sender_fingerprint===remote.fingerprint&&e.recipient_fingerprint===ownFingerprint,'Destinatário ou remetente divergente.');
 assert(e.sender!==e.recipient,'Dispositivos devem ser distintos.');
 decode(e.salt,32);const iv=decode(e.iv,12),ciphertext=decode(e.ciphertext,17,MAX+16),signature=decode(e.signature,64);
 const signer=ownCopy?await subtle.importKey('jwk',publicPart(identity.signing),{name:'ECDSA',namedCurve:'P-256'},false,['verify']):remote.signing;
 assert(await subtle.verify({name:'ECDSA',hash:'SHA-256'},signer,signature,signatureBytes(e)),'Assinatura da mensagem inválida.');
 const key=await derive(identity,remote,e,subtle);
 const plain=await subtle.decrypt({name:'AES-GCM',iv,additionalData:utf8(header(e)),tagLength:128},key,ciphertext);
 return new TextDecoder('utf-8',{fatal:true}).decode(plain);
}

export function openMessage(options,crypt=crypto){return openEnvelope(options,crypt,false);}
export function openSentMessage(options,crypt=crypto){return openEnvelope(options,crypt,true);}
