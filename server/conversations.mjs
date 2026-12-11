import {createLegacyConversationRepository} from './conversation-repository.mjs';
const fail=(status,message)=>Object.assign(Error(message),{status});
export function makeConversations(db,{clock,presence,requireAccount,body,json,repository=createLegacyConversationRepository(db)}){
 return async function conversations(req,res,path){
  const now=clock(),method=req.method,user=(await requireAccount(req,now)).id;
  if(path==='/api/conversations'&&method==='GET')return json(res,200,{items:await repository.list(user,now)});
  if(path==='/api/conversations'&&method==='POST'){
   const input=await body(req);
   if(typeof input.listing_id!=='string'||! /^[a-f0-9-]{36}$/.test(input.listing_id))throw fail(400,'Anúncio inválido.');
   if((await requireAccount(req,clock())).id!==user)throw fail(401,'Sessão alterada.');
   const info=await repository.inspect(input.listing_id,user,clock());
   // Existing invitations are idempotent. If the previous invitation expires
   // before the write, require a new request with a fresh presence check.
   const busy=info.existing?true:(await presence.get(info.target))==='busy';
   const stamp=clock();
   if((await requireAccount(req,stamp)).id!==user)throw fail(401,'Sessão alterada.');
   const result=await repository.request({listingId:input.listing_id,user,targetId:info.target,busy,now:stamp});
   return json(res,result.status,result.item);
  }
  const avatar=path.match(/^\/api\/conversations\/([a-f0-9-]{36})\/avatar\/(peer|self)$/);
  if(avatar&&method==='GET'){
   const photo=await repository.avatar(avatar[1],user,avatar[2],now);
   res.writeHead(200,{'Content-Type':'image/jpeg','Content-Length':photo.length,'Cross-Origin-Resource-Policy':'same-origin'});
   return res.end(photo);
  }
  const match=path.match(/^\/api\/conversations\/([a-f0-9-]{36})$/);
  if(!match)throw fail(404,'Rota não encontrada.');
  if(method==='GET')return json(res,200,await repository.detail(match[1],user,now));
  if(method==='POST'){
   const input=await body(req),stamp=clock();
   if((await requireAccount(req,stamp)).id!==user)throw fail(401,'Sessão alterada.');
   return json(res,200,await repository.transition(match[1],user,input.action,stamp));
  }
  throw fail(405,'Método não permitido.');
 };
}
