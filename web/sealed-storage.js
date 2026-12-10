// Both directions retain envelopes, not plaintext. Status/time are local metadata.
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
 const e=item.envelope,row={account,session,conversation:e.conversation,sender:e.sender,id:e.id,created_at:item.created_at??Date.now(),expires_at:item.expires_at,envelope:e,status:e.sender===session?'pending':'received'};
 return tx('readwrite',(store,set)=>{
  const req=store.get([account,session,e.conversation,e.sender,e.id]);
  req.onsuccess=()=>{if(!req.result){store.add(row);set(true);}else if(req.result.deleted){set(true);}else if(JSON.stringify(req.result.envelope)!==JSON.stringify(e)){set(false);}else set(true);};
 });
}
export function markAccepted(account,session,conversation,receipt){
 return tx('readwrite',store=>{
  const req=store.get([account,session,conversation,session,receipt.id]);
  req.onsuccess=()=>{const row=req.result;if(row&&!row.deleted&&row.status!=='delivered')store.put({...row,status:'accepted',created_at:receipt.created_at,expires_at:receipt.expires_at});};
 });
}
export function applySealedReceipts(account,session,conversation,receipts){
 return tx('readwrite',store=>{
  for(const receipt of receipts){
   const req=store.get([account,session,conversation,session,receipt.id]);
   req.onsuccess=()=>{const row=req.result;if(row&&!row.deleted)store.put({...row,status:'delivered',delivered_at:receipt.delivered_at});};
  }
 });
}
export function readEnvelopes(account,session,conversation){
 return tx('readonly',(store,set)=>{const req=store.index('byRoom').getAll([account,session,conversation]);req.onsuccess=()=>set(req.result.filter(r=>!r.deleted&&r.expires_at>Date.now()).sort((a,b)=>(a.created_at??0)-(b.created_at??0)||a.id.localeCompare(b.id)));});
}
export function pruneEnvelopes(){
 return tx('readwrite',store=>{const req=store.openCursor();req.onsuccess=()=>{const c=req.result;if(c){if(c.value.expires_at<=Date.now())c.delete();c.continue();}};});
}
export function clearSealedRoom(account,session,conversation){
 return tx('readwrite',store=>{const req=store.index('byRoom').openCursor(IDBKeyRange.only([account,session,conversation]));req.onsuccess=()=>{const c=req.result;if(c){c.delete();c.continue();}};});
}

export function deleteSealedMessage(account,session,conversation,sender,id){
 return tx('readwrite',store=>{
  const req=store.get([account,session,conversation,sender,id]);
  req.onsuccess=()=>{
   const row=req.result;
   if(row&&!row.deleted)store.put({account,session,conversation,sender,id,expires_at:row.expires_at,deleted:true});
  };
 });
}
