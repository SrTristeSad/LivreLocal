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
export function saveLocal(messages){return write(store=>{for(const row of messages)store.put(row);});}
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
 return (await read('byConversation',[account,conversation])).sort((a,b)=>a.created_at-b.created_at||a.id.localeCompare(b.id));
}
export async function localThreads(account){
 const items=await read('byAccount',account),groups=new Map();
 for(const item of items){
  if(!groups.has(item.conversation)||groups.get(item.conversation).created_at<item.created_at)groups.set(item.conversation,{id:item.conversation,label:item.label,created_at:item.created_at});
 }
 return [...groups.values()].sort((a,b)=>b.created_at-a.created_at);
}
export function clearLocal(account,conversation){
 return write(store=>{
  const cursor=store.index('byConversation').openCursor(IDBKeyRange.only([account,conversation]));
  cursor.onsuccess=()=>{const row=cursor.result;if(row){row.delete();row.continue();}};
 });
}
