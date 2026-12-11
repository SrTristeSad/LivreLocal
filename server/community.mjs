import {createLegacyCommunityRepository} from './community-repository.mjs';
const fail=(status,message)=>Object.assign(Error(message),{status});
export function makeCommunity(db,{clock,account,requireAccount,requireModerator,body,json,repository=createLegacyCommunityRepository(db)}){
 return async function community(req,res,path){
  const method=req.method,now=clock();
  if(path==='/api/community/posts'){
   if(method==='GET')return json(res,200,{items:await repository.posts((await account(req,now))?.id,now)});
   if(method==='POST'){
    const first=await requireAccount(req,now),input=await body(req),user=await requireAccount(req,clock());
    if(first.id!==user.id)throw fail(401,'Sessão alterada.');
    return json(res,201,await repository.create(user.id,null,input,clock()));
   }
  }
  if(path==='/api/community/mine'&&method==='GET'){
   const user=await requireAccount(req,now);
   return json(res,200,{items:await repository.mine(user.id,now)});
  }
  if(path==='/api/community/admin/queue'&&method==='GET'){
   const user=await requireModerator(req,now);
   return json(res,200,{items:await repository.queue(user.id,now)});
  }
  if(path==='/api/community/admin/reports'&&method==='GET'){
   const user=await requireModerator(req,now);
   return json(res,200,{items:await repository.reports(user.id)});
  }
  const review=path.match(/^\/api\/community\/admin\/(queue|reports)\/([a-f0-9-]{36})$/);
  if(review&&method==='POST'){
   const first=await requireModerator(req,now),input=await body(req),user=await requireModerator(req,clock());
   if(first.id!==user.id)throw fail(401,'Sessão alterada.');
   return json(res,200,await repository.review(user.id,review[2],review[1],input.decision,clock()));
  }
  const match=path.match(/^\/api\/community\/entries\/([a-f0-9-]{36})(?:\/(comments|like|report|block))?$/);
  if(!match)throw fail(404,'Rota não encontrada.');
  const [,id,action]=match;
  if(method==='DELETE'&&!action){
   const user=await requireAccount(req,now);
   return json(res,200,await repository.remove(user.id,id));
  }
  if(action==='comments'&&method==='GET'){
   const user=(await account(req,now))?.id;
   return json(res,200,{items:await repository.comments(id,user,now)});
  }
  if(method==='POST'||method==='DELETE'){
   const first=await requireAccount(req,now);
   const input=method==='POST'&&['comments','report'].includes(action)?await body(req):{};
   const user=await requireAccount(req,clock());
   if(first.id!==user.id)throw fail(401,'Sessão alterada.');
   const result=await repository.interact(user.id,id,action,method,input,clock());
   return json(res,action==='comments'&&method==='POST'?201:200,result);
  }
  throw fail(405,'Método não permitido.');
 };
}
