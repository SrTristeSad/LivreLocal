// This database is local to the browser profile, not an encrypted vault.
let opening;
function database(){
 if(!opening)opening=new Promise((resolve,reject)=>{
  const request=indexedDB.open('livrelocal-chat',1);
  request.onupgradeneeded=()=>{
   const store=request.result.createObjectStore('messages',{keyPath:['account','conversation','direction','id']});
   store.createIndex('byConversation',['account','conversation']);
   store.createIndex('byAccount','account');
  };
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>{opening=null;reject(request.error);};
 });
 return opening;
}
async function write(action){
 const db=await database();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('messages','readwrite');
  tx.oncomplete=()=>resolve();
  tx.onabort=tx.onerror=()=>reject(tx.error||Error('Falha no armazenamento local.'));
  action(tx.objectStore('messages'));
 });
}
export function saveLocal(messages){return write(store=>{
 for(const row of messages){
  const req=store.get([row.account,row.conversation,row.direction,row.id]);
  req.onsuccess=()=>{if(!req.result?.deleted)store.put(row);};
 }
});}
export function deleteLocalMessage(account,conversation,direction,id){
 return write(store=>store.put({account,conversation,direction,id,deleted:true}));
}
async function read(index,key){
 const db=await database();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('messages','readonly');
  const request=tx.objectStore('messages').index(index).getAll(key);
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error);
 });
}
export async function localMessages(account,conversation){
 return (await read('byConversation',[account,conversation])).filter(row=>!row.deleted).sort((a,b)=>a.created_at-b.created_at||a.id.localeCompare(b.id));
}
export async function localThreads(account){
 const db=await database();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('messages','readonly'),groups=new Map();
  const req=tx.objectStore('messages').index('byAccount').openCursor(IDBKeyRange.only(account));
  req.onsuccess=()=>{
   const cursor=req.result;if(!cursor)return;
   const item=cursor.value,old=groups.get(item.conversation);
   if(item.deleted){cursor.continue();return;}
   if(!old||old.created_at<item.created_at)groups.set(item.conversation,{id:item.conversation,label:item.label,created_at:item.created_at,direction:item.direction,kind:item.kind||'text',text:(item.text||'').slice(0,120),sticker:item.sticker,status:item.status});
   cursor.continue();
  };
  tx.oncomplete=()=>resolve([...groups.values()].sort((a,b)=>b.created_at-a.created_at));
  tx.onabort=tx.onerror=()=>reject(tx.error||Error('Falha ao consultar histórico.'));
 });
}
export function applyReceipts(account,conversation,receipts){
 return write(store=>{
  for(const receipt of receipts){
   const req=store.get([account,conversation,'outgoing',receipt.id]);
   req.onsuccess=()=>{const row=req.result;if(row&&!row.deleted&&row.status!=='delivered')store.put({...row,status:'delivered',delivered_at:receipt.delivered_at});};
  }
 });
}
export function clearLocal(account,conversation){
 return write(store=>{
  const cursor=store.index('byConversation').openCursor(IDBKeyRange.only([account,conversation]));
  cursor.onsuccess=()=>{const row=cursor.result;if(row){row.delete();row.continue();}};
 });
}
