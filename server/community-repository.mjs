import {randomUUID} from 'node:crypto';
import {sql} from './db-adapter.mjs';
import {get,all,run,legacyExecutor,asyncExecutor} from './repository-program.mjs';
import {reportReasons} from './listing-repository.mjs';
const DAY=86400000;
const fail=(status,message)=>Object.assign(Error(message),{status});
const clean=(value,max)=>typeof value==='string'&&value.trim().length<=max?value.trim():'';
function dto(entry,user){
 const {account_id,...data}=entry;
 return {...data,own:account_id===user};
}
function* visible(id,now,user){
 const viewer=user||'';
 const entry=yield get(sql`SELECT e.* FROM community_entries e WHERE e.id=${id} AND e.moderation='approved' AND e.expires_at>${now} AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.owner_id=${viewer} AND b.target_id=e.account_id) OR (b.target_id=${viewer} AND b.owner_id=e.account_id)) AND (e.parent_id IS NULL OR EXISTS(SELECT 1 FROM community_entries p WHERE p.id=e.parent_id AND p.parent_id IS NULL AND p.moderation='approved' AND p.expires_at>${now} AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.owner_id=${viewer} AND b.target_id=p.account_id) OR (b.target_id=${viewer} AND b.owner_id=p.account_id))))`);
 if(!entry)throw fail(404,'Publicação indisponível.');
 return entry;
}
function* posts(user,now){
 const viewer=user||'';
 const rows=yield all(sql`SELECT e.*, (SELECT count(*) FROM community_likes l WHERE l.post_id=e.id AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.owner_id=${viewer} AND b.target_id=l.account_id) OR (b.target_id=${viewer} AND b.owner_id=l.account_id))) AS likes, EXISTS(SELECT 1 FROM community_likes l WHERE l.post_id=e.id AND l.account_id=${viewer}) AS liked FROM community_entries e WHERE e.parent_id IS NULL AND e.moderation='approved' AND e.expires_at>${now} AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.owner_id=${viewer} AND b.target_id=e.account_id) OR (b.target_id=${viewer} AND b.owner_id=e.account_id)) ORDER BY e.created_at DESC,e.id LIMIT 100`);
 return rows.map(e=>({...dto(e,user),likes:Number(e.likes),liked:!!e.liked}));
}
function* comments(parent,user,now){
 const post=yield* visible(parent,now,user);
 if(post.parent_id)throw fail(404,'Publicação indisponível.');
 const viewer=user||'';
 const rows=yield all(sql`SELECT e.* FROM community_entries e WHERE e.parent_id=${parent} AND e.moderation='approved' AND e.expires_at>${now} AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.owner_id=${viewer} AND b.target_id=e.account_id) OR (b.target_id=${viewer} AND b.owner_id=e.account_id)) ORDER BY e.created_at ASC,e.id LIMIT 100`);
 return rows.map(e=>dto(e,user));
}
function* create(user,parent,input,now){
 const nickname=clean(input.nickname,32),content=clean(input.content,parent?500:1500);
 if(!nickname||!content)throw fail(400,'Apelido ou texto inválido.');
 let expires=now+DAY;
 if(parent){
  const post=yield* visible(parent,now,user);
  if(post.parent_id)throw fail(400,'Comentários aninhados não são permitidos.');
  expires=post.expires_at;
 }
 const count=parent
  ?yield get(sql`SELECT count(*) AS n FROM community_entries WHERE account_id=${user} AND created_at>${now-DAY} AND parent_id IS NOT NULL`)
  :yield get(sql`SELECT count(*) AS n FROM community_entries WHERE account_id=${user} AND created_at>${now-DAY} AND parent_id IS NULL`);
 if(count.n>=(parent?30:5))throw fail(429,'Limite de publicações ativas atingido.');
 if(parent){
  const total=yield get(sql`SELECT count(*) AS n FROM community_entries WHERE parent_id=${parent}`);
  if(total.n>=100)throw fail(429,'Limite de comentários atingido.');
 }
 const id=randomUUID();
 yield run(sql`INSERT INTO community_entries(id,account_id,parent_id,nickname,content,created_at,expires_at) VALUES (${id},${user},${parent},${nickname},${content},${now},${expires})`);
 return {id,expires_at:expires,moderation:'pending'};
}
function* mine(user,now){
 const rows=yield all(sql`SELECT * FROM community_entries WHERE account_id=${user} AND expires_at>${now} ORDER BY created_at DESC,id LIMIT 100`);
 return rows.map(e=>dto(e,user));
}
function* queue(user,now){
 const rows=yield all(sql`SELECT * FROM community_entries WHERE moderation='pending' AND expires_at>${now} AND account_id<>${user} AND (parent_id IS NULL OR EXISTS(SELECT 1 FROM community_entries p WHERE p.id=community_entries.parent_id AND p.moderation='approved' AND p.expires_at>${now})) ORDER BY created_at,id LIMIT 100`);
 return rows.map(e=>dto(e,user));
}
function* reports(user){
 const rows=yield all(sql`SELECT id,reason,snapshot,created_at FROM community_reports WHERE status='pending' AND reporter_id<>${user} AND target_id<>${user} ORDER BY CASE WHEN reason IN ('minor','nonconsensual') THEN 0 ELSE 1 END,created_at,id LIMIT 100`);
 return rows.map(r=>({...r,snapshot:JSON.parse(r.snapshot)}));
}
function* review(user,id,type,decision,now){
 if(type==='queue'){
  if(!['approved','rejected'].includes(decision))throw fail(400,'Decisão inválida.');
  const r=yield run(sql`UPDATE community_entries SET moderation=${decision} WHERE id=${id} AND account_id<>${user} AND expires_at>${now} AND moderation='pending' AND (parent_id IS NULL OR EXISTS(SELECT 1 FROM community_entries p WHERE p.id=community_entries.parent_id AND p.moderation='approved' AND p.expires_at>${now}))`);
  if(!r.changes)throw fail(409,'Conteúdo indisponível.');
 }else if(type==='reports'){
  if(!['removed','dismissed'].includes(decision))throw fail(400,'Decisão inválida.');
  const report=yield get(sql`SELECT * FROM community_reports WHERE id=${id} AND status='pending' AND reporter_id<>${user} AND target_id<>${user}`);
  if(!report)throw fail(409,'Denúncia indisponível.');
  if(decision==='removed')yield run(sql`UPDATE community_entries SET moderation='rejected' WHERE id=${report.entry_id}`);
  yield run(sql`UPDATE community_reports SET status=${decision},reviewer_id=${user},reviewed_at=${now} WHERE id=${id}`);
 }else throw fail(400,'Fila inválida.');
 return {ok:true};
}
function* remove(user,id){
 const r=yield run(sql`DELETE FROM community_entries WHERE id=${id} AND account_id=${user}`);
 if(!r.changes)throw fail(404,'Conteúdo não encontrado.');
 return {ok:true};
}
function* interact(user,id,action,method,input,now){
 const entry=yield* visible(id,now,user);
 if(action==='comments'&&method==='POST')return yield* create(user,id,input,now);
 if(action==='like'&&!entry.parent_id){
  if(method==='POST')yield run(sql`INSERT INTO community_likes(post_id,account_id) VALUES (${id},${user}) ON CONFLICT(post_id,account_id) DO NOTHING`);
  else yield run(sql`DELETE FROM community_likes WHERE post_id=${id} AND account_id=${user}`);
  return {liked:method==='POST'};
 }
 if(action==='block'&&method==='POST'){
  if(user===entry.account_id)throw fail(400,'Não é possível bloquear a própria conta.');
  const count=yield get(sql`SELECT count(*) AS n FROM blocks WHERE owner_id=${user}`);
  if(count.n>=1000)throw fail(429,'Limite de bloqueios atingido.');
  yield run(sql`INSERT INTO blocks(id,owner_id,target_id,created_at) VALUES (${randomUUID()},${user},${entry.account_id},${now}) ON CONFLICT(owner_id,target_id) DO NOTHING`);
  return {ok:true};
 }
 if(action==='report'&&method==='POST'){
  if(user===entry.account_id||!reportReasons.includes(input.reason))throw fail(400,'Denúncia inválida.');
  const count=yield get(sql`SELECT count(*) AS n FROM community_reports WHERE reporter_id=${user} AND created_at>${now-DAY}`);
  if(count.n>=20)throw fail(429,'Limite diário atingido.');
  yield run(sql`INSERT INTO community_reports(id,entry_id,reporter_id,target_id,reason,snapshot,created_at) VALUES (${randomUUID()},${id},${user},${entry.account_id},${input.reason},${JSON.stringify(dto(entry,user))},${now}) ON CONFLICT(entry_id,reporter_id) DO NOTHING`);
  return {ok:true};
 }
 throw fail(405,'Método não permitido.');
}
function repository(execute){return {
 posts:(...a)=>execute(posts(...a)),
 comments:(...a)=>execute(comments(...a),true),
 create:(...a)=>execute(create(...a),true),
 mine:(...a)=>execute(mine(...a)),
 queue:(...a)=>execute(queue(...a)),
 reports:(...a)=>execute(reports(...a)),
 review:(...a)=>execute(review(...a),true),
 remove:(...a)=>execute(remove(...a),true),
 interact:(...a)=>execute(interact(...a),true)
};}
export function createLegacyCommunityRepository(db){return repository(legacyExecutor(db));}
export function createAsyncCommunityRepository(db){return repository(asyncExecutor(db));}
