// Trust decisions are scoped to this browser, account, local session and conversation.
import {verifyPeerKey,normalizeFingerprint} from './message-crypto.js';
let opening;
function db(){
 if(!opening)opening=new Promise((resolve,reject)=>{
  const request=indexedDB.open('livrelocal-peer-trust',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('pins',{keyPath:['account','session','conversation','peer']});
  request.onsuccess=()=>resolve(request.result);request.onerror=()=>{opening=null;reject(request.error);};
 });
 return opening;
}
async function transaction(mode,action){
 const database=await db();
 return new Promise((resolve,reject)=>{
  const tx=database.transaction('pins',mode);let result;
  tx.oncomplete=()=>resolve(result);tx.onabort=tx.onerror=()=>reject(tx.error||Error('Falha no armazenamento local.'));
  action(tx.objectStore('pins'),value=>{result=value;});
 });
}
export async function getPin(account,session,conversation,peer){
 const pin=await transaction('readonly',(store,set)=>{const r=store.get([account,session,conversation,peer]);r.onsuccess=()=>set(r.result||null);});
 return pin&&pin.expires_at>Date.now()?pin:null;
}
export async function confirmPin({account,session,conversation,peer,fingerprint,expires_at}){
 if(expires_at<=Date.now())throw Error('Sessão expirada.');
 const expected=normalizeFingerprint(fingerprint);
 await verifyPeerKey(peer,expected);
 const pin={account,session,conversation,peer:peer.session_id,fingerprint:expected,expires_at,confirmed_at:Date.now()};
 // Add, rather than overwrite: changed fingerprints require explicit removal.
 await transaction('readwrite',store=>store.add(pin));return pin;
}
export function forgetPin(account,session,conversation,peer){
 return transaction('readwrite',store=>store.delete([account,session,conversation,peer]));
}
export function prunePins(now=Date.now()){
 return transaction('readwrite',store=>{const r=store.openCursor();r.onsuccess=()=>{const c=r.result;if(c){if(c.value.expires_at<=now)c.delete();c.continue();}};});
}
