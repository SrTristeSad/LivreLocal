const fail=(status,message)=>Object.assign(Error(message),{status});
const MiB=1024*1024;
export function requestBudget(method,path){
 if(method!=='POST')return 0;
 if(path==='/api/install'||path==='/api/me/keys')return 4096;
 if(path==='/api/listings'||/^\/api\/conversations\/[a-f0-9-]{36}\/(?:messages|report)$/.test(path))return 3*MiB;
 if(/^\/api\/conversations\/[a-f0-9-]{36}\/sealed\/messages$/.test(path))return 2100000;
 return 16384;
}
export function validateBodyHeaders(req,limit){
 const length=req.headers['content-length'],transfer=req.headers['transfer-encoding'];
 if(length!==undefined&&(!/^[0-9]+$/.test(length)||!Number.isSafeInteger(Number(length))))throw fail(400,'Tamanho inválido.');
 if(length!==undefined&&transfer!==undefined)throw fail(400,'Enquadramento inválido.');
 if((length!==undefined&&Number(length)>limit)||(!limit&&transfer!==undefined))throw fail(413,'Conteúdo muito grande.');
 if(req.headers['content-encoding']&&req.headers['content-encoding'].toLowerCase()!=='identity')throw fail(415,'Compressão de requisição não suportada.');
}
export async function readJson(req,maxBytes=16384){
 validateBodyHeaders(req,maxBytes);
 if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))throw fail(415,'Use JSON.');
 let size=0;const chunks=[];
 // Unlike a normal for-await loop, leaving this iterator early does not
 // destroy the socket before the handler can return an HTTP 413.
 for await(const chunk of req.iterator({destroyOnReturn:false})){
  size+=chunk.length;
  if(size>maxBytes)throw fail(413,'Conteúdo muito grande.');
  chunks.push(chunk);
 }
 try{
  const text=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,size));
  const value=JSON.parse(text);
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error();
  return value;
 }catch{throw fail(400,'JSON inválido.');}
}
// A slot covers both processing and sending the response, including slow
// clients. A disconnect does not release a still-running handler early.
export function createRequestGate({max=48,heavyMax=6}={}){
 let active=0,heavy=0;
 return function acquire(res,isHeavy){
  if(active>=max||(isHeavy&&heavy>=heavyMax))return null;
  active++;if(isHeavy)heavy++;
  let handled=false,sent=false,released=false;
  const release=()=>{
   if(released||!handled||!sent)return;
   released=true;active--;if(isHeavy)heavy--;
   res.off('finish',done);res.off('close',done);
  };
  function done(){sent=true;release();}
  res.once('finish',done);res.once('close',done);
  if(res.destroyed||res.writableFinished)done();
  return ()=>{handled=true;release();};
 };
}
export function closeUnreadRequest(res){
 if(res.req&&!res.req.complete&&!res.headersSent)res.setHeader('Connection','close');
}
