import {keyTranscript,fingerprintTranscript,publicPart} from './key-protocol.js';
const encode=value=>btoa(String.fromCharCode(...new Uint8Array(value))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const bytes=value=>new TextEncoder().encode(value);
let opening;
function database(){
 if(!opening)opening=new Promise((resolve,reject)=>{
  const req=indexedDB.open('livrelocal-device-keys',1);
  req.onupgradeneeded=()=>{req.result.createObjectStore('keys',{keyPath:['account','session']});};
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>{opening=null;reject(req.error);};
 });
 return opening;
}
async function transact(mode,action){
 const db=await database();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('keys',mode),store=tx.objectStore('keys');let result;
  tx.oncomplete=()=>resolve(result);tx.onabort=tx.onerror=()=>reject(tx.error||Error('Falha ao armazenar chaves.'));
  action(store,value=>{result=value;});
 });
}
export function localDeviceKey(account,session){
 return transact('readonly',(store,set)=>{const req=store.get([account,session]);req.onsuccess=()=>set(req.result||null);});
}
export function clearExpiredKeys(now=Date.now()){
 return transact('readwrite',store=>{
  const req=store.openCursor();req.onsuccess=()=>{const cursor=req.result;if(cursor){if(cursor.value.expires_at<=now)cursor.delete();cursor.continue();}};
 });
}
export async function generateIdentity(subtle=crypto.subtle){
 const signing=await subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
 const agreement=await subtle.generateKey({name:'ECDH',namedCurve:'P-256'},false,['deriveBits']);
 return {signingPrivate:signing.privateKey,agreementPrivate:agreement.privateKey,
  signing:publicPart(await subtle.exportKey('jwk',signing.publicKey)),
  agreement:publicPart(await subtle.exportKey('jwk',agreement.publicKey))};
}
export async function identityFingerprint(identity,subtle=crypto.subtle){
 const digest=await subtle.digest('SHA-256',bytes(fingerprintTranscript(identity.signing,identity.agreement)));
 return [...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,'0')).join('');
}
export async function signEnrollment(identity,session,nonce,subtle=crypto.subtle){
 return encode(await subtle.sign({name:'ECDSA',hash:'SHA-256'},identity.signingPrivate,bytes(keyTranscript(session,nonce,identity.signing,identity.agreement))));
}
export async function prepareIdentity(account,session,expires_at){
 if(!globalThis.crypto?.subtle||!globalThis.indexedDB)throw Error('Identidade criptográfica exige navegador compatível e HTTPS ou localhost.');
 await clearExpiredKeys();
 const existing=await localDeviceKey(account,session);if(existing)return existing;
 const identity={account,session,expires_at,...await generateIdentity()};
 try{await transact('readwrite',store=>store.add(identity));return identity;}
 catch(error){const winner=await localDeviceKey(account,session);if(winner)return winner;throw error;}
}
