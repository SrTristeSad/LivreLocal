import {randomUUID} from 'node:crypto';
import {isBlocked,reportReasons} from './safety.mjs';
const DAY=86400000;
const fail=(status,message)=>Object.assign(new Error(message),{status});
const visible=(db,id,now,user)=>{
 const entry=db.prepare("SELECT * FROM community_entries WHERE id=? AND moderation='approved' AND expires_at>?").get(id,now);
 if(!entry||isBlocked(db,user,entry.account_id))throw fail(404,'Publicação indisponível.');
 if(entry.parent_id){
  const parent=db.prepare("SELECT * FROM community_entries WHERE id=? AND parent_id IS NULL AND moderation='approved' AND expires_at>?").get(entry.parent_id,now);
  if(!parent||isBlocked(db,user,parent.account_id))throw fail(404,'Publicação indisponível.');
 }
 return entry;
};
function dto(entry,user){
 const {account_id,...data}=entry;
 return {...data,own:account_id===user};
}
const clean=(value,max)=>typeof value==='string'&&value.trim().length<=max?value.trim():'';
export function makeCommunity(db,{clock,account,requireAccount,requireModerator,body,json}){
 function list(parent,user,now){
  const filter=user?" AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.owner_id=? AND b.target_id=e.account_id) OR (b.target_id=? AND b.owner_id=e.account_id))":"";
  const args=parent?[parent,now]:[now];
  if(user)args.push(user,user);
  const entries=db.prepare("SELECT e.* FROM community_entries e WHERE "+(parent?"e.parent_id=?":"e.parent_id IS NULL")+" AND e.moderation='approved' AND e.expires_at>?"+filter+" ORDER BY e.created_at "+(parent?"ASC":"DESC")+",e.id LIMIT 100").all(...args);
  return entries.map(e=>{
   const item=dto(e,user);
   if(!parent){
    item.likes=db.prepare("SELECT count(*) AS n FROM community_likes l WHERE post_id=?"+(user?" AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.owner_id=? AND b.target_id=l.account_id) OR (b.target_id=? AND b.owner_id=l.account_id))":"")).get(...(user?[e.id,user,user]:[e.id])).n;
    item.liked=!!user&&!!db.prepare("SELECT 1 FROM community_likes WHERE post_id=? AND account_id=?").get(e.id,user);
   }
   return item;
  });
 }
 function create(user,parent,input,now){
  const nickname=clean(input.nickname,32),content=clean(input.content,parent?500:1500);
  if(!nickname||!content)throw fail(400,'Apelido ou texto inválido.');
  let expires=now+DAY;
  if(parent){const post=visible(db,parent,now,user);if(post.parent_id)throw fail(400,'Comentários aninhados não são permitidos.');expires=post.expires_at;}
  if(db.prepare("SELECT count(*) AS n FROM community_entries WHERE account_id=? AND created_at>? AND "+(parent?"parent_id IS NOT NULL":"parent_id IS NULL")).get(user,now-DAY).n>=(parent?30:5))throw fail(429,'Limite de publicações ativas atingido.');
  if(parent&&db.prepare("SELECT count(*) AS n FROM community_entries WHERE parent_id=?").get(parent).n>=100)throw fail(429,'Limite de comentários atingido.');
  const id=randomUUID();db.prepare('INSERT INTO community_entries(id,account_id,parent_id,nickname,content,created_at,expires_at) VALUES (?,?,?,?,?,?,?)').run(id,user,parent,nickname,content,now,expires);
  return {id,expires_at:expires,moderation:'pending'};
 }
 return async function community(req,res,path){
  const method=req.method,now=clock();
  if(path==='/api/community/posts'){
   if(method==='GET')return json(res,200,{items:list(null,account(req,now)?.id,now)});
   if(method==='POST'){requireAccount(req,now);const input=await body(req);const user=requireAccount(req,clock());return json(res,201,create(user.id,null,input,clock()));}
  }
  if(path==='/api/community/mine'&&method==='GET'){
   const user=requireAccount(req,now);
   return json(res,200,{items:db.prepare('SELECT * FROM community_entries WHERE account_id=? AND expires_at>? ORDER BY created_at DESC LIMIT 100').all(user.id,now).map(e=>dto(e,user.id))});
  }
  if(path==='/api/community/admin/queue'&&method==='GET'){
   const user=requireModerator(req,now);
   return json(res,200,{items:db.prepare("SELECT * FROM community_entries WHERE moderation='pending' AND expires_at>? AND account_id<>? AND (parent_id IS NULL OR EXISTS(SELECT 1 FROM community_entries p WHERE p.id=community_entries.parent_id AND p.moderation='approved' AND p.expires_at>?)) ORDER BY created_at LIMIT 100").all(now,user.id,now).map(e=>dto(e,user.id))});
  }
  if(path==='/api/community/admin/reports'&&method==='GET'){
   const user=requireModerator(req,now);
   return json(res,200,{items:db.prepare("SELECT id,reason,snapshot,created_at FROM community_reports WHERE status='pending' AND reporter_id<>? AND target_id<>? ORDER BY CASE WHEN reason IN ('minor','nonconsensual') THEN 0 ELSE 1 END,created_at LIMIT 100").all(user.id,user.id).map(r=>({...r,snapshot:JSON.parse(r.snapshot)}))});
  }
  const review=path.match(/^\/api\/community\/admin\/(queue|reports)\/([a-f0-9-]{36})$/);
  if(review&&method==='POST'){
   requireModerator(req,now);const input=await body(req);const user=requireModerator(req,clock());const stamp=clock();
   db.exec('BEGIN IMMEDIATE');
   try{
    if(review[1]==='queue'){
     if(!['approved','rejected'].includes(input.decision))throw fail(400,'Decisão inválida.');
     if(!db.prepare("UPDATE community_entries SET moderation=? WHERE id=? AND account_id<>? AND expires_at>? AND moderation='pending' AND (parent_id IS NULL OR EXISTS(SELECT 1 FROM community_entries p WHERE p.id=community_entries.parent_id AND p.moderation='approved' AND p.expires_at>?))").run(input.decision,review[2],user.id,stamp,stamp).changes)throw fail(409,'Conteúdo indisponível.');
    }else{
     if(!['removed','dismissed'].includes(input.decision))throw fail(400,'Decisão inválida.');
     const report=db.prepare("SELECT * FROM community_reports WHERE id=? AND status='pending' AND reporter_id<>? AND target_id<>?").get(review[2],user.id,user.id);
     if(!report)throw fail(409,'Denúncia indisponível.');
     if(input.decision==='removed')db.prepare("UPDATE community_entries SET moderation='rejected' WHERE id=?").run(report.entry_id);
     db.prepare('UPDATE community_reports SET status=?,reviewer_id=?,reviewed_at=? WHERE id=?').run(input.decision,user.id,stamp,review[2]);
    }
    db.exec('COMMIT');
   }catch(error){db.exec('ROLLBACK');throw error;}
   return json(res,200,{ok:true});
  }
  const match=path.match(/^\/api\/community\/entries\/([a-f0-9-]{36})(?:\/(comments|like|report|block))?$/);
  if(!match)throw fail(404,'Rota não encontrada.');
  const [,id,action]=match;
  if(method==='DELETE'&&!action){
   const user=requireAccount(req,now);
   if(!db.prepare('DELETE FROM community_entries WHERE id=? AND account_id=?').run(id,user.id).changes)throw fail(404,'Conteúdo não encontrado.');
   return json(res,200,{ok:true});
  }
  if(action==='comments'&&method==='GET'){
   const user=account(req,now)?.id;const post=visible(db,id,now,user);if(post.parent_id)throw fail(404,'Publicação indisponível.');
   return json(res,200,{items:list(id,user,now)});
  }
  if(method==='POST'||method==='DELETE'){
   requireAccount(req,now);
   const input=method==='POST'&&['comments','report'].includes(action)?await body(req):{};
   const user=requireAccount(req,clock()).id,stamp=clock();
   const entry=visible(db,id,stamp,user);
   if(action==='comments'&&method==='POST')return json(res,201,create(user,id,input,stamp));
   if(action==='like'&&!entry.parent_id){
    if(method==='POST')db.prepare('INSERT OR IGNORE INTO community_likes VALUES (?,?)').run(id,user);
    else db.prepare('DELETE FROM community_likes WHERE post_id=? AND account_id=?').run(id,user);
    return json(res,200,{liked:method==='POST'});
   }
   if(action==='block'&&method==='POST'){
    if(user===entry.account_id)throw fail(400,'Não é possível bloquear a própria conta.');
    if(db.prepare('SELECT count(*) AS n FROM blocks WHERE owner_id=?').get(user).n>=1000)throw fail(429,'Limite de bloqueios atingido.');
    db.prepare('INSERT OR IGNORE INTO blocks VALUES (?,?,?,?)').run(randomUUID(),user,entry.account_id,stamp);
    return json(res,200,{ok:true});
   }
   if(action==='report'&&method==='POST'){
    if(user===entry.account_id||!reportReasons.includes(input.reason))throw fail(400,'Denúncia inválida.');
    if(db.prepare('SELECT count(*) AS n FROM community_reports WHERE reporter_id=? AND created_at>?').get(user,stamp-DAY).n>=20)throw fail(429,'Limite diário atingido.');
    db.prepare('INSERT OR IGNORE INTO community_reports(id,entry_id,reporter_id,target_id,reason,snapshot,created_at) VALUES (?,?,?,?,?,?,?)').run(randomUUID(),id,user,entry.account_id,input.reason,JSON.stringify(dto(entry,user)),stamp);
    return json(res,200,{ok:true});
   }
  }
  throw fail(405,'Método não permitido.');
 };
}
