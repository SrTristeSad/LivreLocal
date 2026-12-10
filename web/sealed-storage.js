// Only encrypted incoming envelopes, never decoded text, are stored here.
let opening;
function db(){
 if(!opening)opening=new Promise((resolve,reject)=>{
  const req=indexedDB.open('livrelocal-sealed-inbox',1);
  req.onupgradeneeded=()=>{const s=req.result.createObjectStore('envelopes',{keyPath:['account','session','conversation','sender','id']});s.createIndex('byRoom',['account','session','conversation']);};
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>{opening=null;reject(req.error);};
 });
 return opening;
}
async function tx(mode,action){
 const d=await db();
 return new Promise((resolve,reject)=>{
  const t=d.transaction('envelopes',mode);let result;
  t.oncomplete=()=>resolve(result);t.onerror=t.onabort=()=>reject(t.error||Error('Falha no armazenamento cifrado.'));
  action(t.objectStore('envelopes'),v=>{result=v;});
 });
}
export function saveEnvelope(account,session,item){
 const e=item.envelope,row={account,session,conversation:e.conversation,sender:e.sender,id:e.id,expires_at:item.expires_at,envelope:e};
 return tx('readwrite',(store,set)=>{
  const req=store.get([account,session,e.conversation,e.sender,e.id]);
  req.onsuccess=()=>{if(!req.result){store.add(row);set(true);}else if(JSON.stringify(req.result.envelope)!==JSON.stringify(e)){set(false);}else set(true);};
 });
}
export function readEnvelopes(account,session,conversation){
 return tx('readonly',(store,set)=>{const req=store.index('byRoom').getAll([account,session,conversation]);req.onsuccess=()=>set(req.result.filter(r=>r.expires_at>Date.now()));});
}
export function pruneEnvelopes(){
 return tx('readwrite',store=>{const req=store.openCursor();req.onsuccess=()=>{const c=req.result;if(c){if(c.value.expires_at<=Date.now())c.delete();c.continue();}};});
}
