import {randomUUID} from 'node:crypto';
import {sql} from './db-adapter.mjs';
import {get,all,run,legacyExecutor,asyncExecutor} from './repository-program.mjs';
export const reportReasons=Object.freeze(['spam','harassment','impersonation','minor','nonconsensual','other']);
const fail=(status,message)=>Object.assign(Error(message),{status});
function* isBlocked(a,b){
 if(!a||!b||a===b)return false;
 return !!(yield get(sql`SELECT 1 FROM blocks WHERE (owner_id=${a} AND target_id=${b}) OR (owner_id=${b} AND target_id=${a})`));
}
function* publicListing(id,now){
 return yield get(sql`SELECT id,account_id,category,title,description,state,city,created_at,expires_at FROM listings WHERE id=${id} AND expires_at>${now} AND moderation='approved' AND category IN ('amizades','companhia','hobbies')`);
}
function* publicList(category,user,now){
 const rows=yield all(sql`SELECT id,account_id,category,title,description,state,city,created_at,expires_at,EXISTS(SELECT 1 FROM listing_photos p WHERE p.listing_id=listings.id) AS has_photo FROM listings WHERE expires_at>${now} AND moderation='approved' AND category IN ('amizades','companhia','hobbies') AND (${category?0:1}=1 OR category=${category||''}) AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.owner_id=${user||''} AND b.target_id=listings.account_id) OR (b.target_id=${user||''} AND b.owner_id=listings.account_id)) ORDER BY created_at DESC,id LIMIT 100`);
 return rows.map(r=>({...r,has_photo:Number(r.has_photo)}));
}
function* ownList(user,now){
 const rows=yield all(sql`SELECT id,category,title,description,state,city,created_at,expires_at,moderation,EXISTS(SELECT 1 FROM listing_photos p WHERE p.listing_id=listings.id) AS has_photo FROM listings WHERE account_id=${user} AND expires_at>${now} ORDER BY created_at DESC,id`);
 return rows.map(r=>({...r,has_photo:Number(r.has_photo)}));
}
function* pendingList(now){
 const rows=yield all(sql`SELECT id,category,title,description,state,city,created_at,expires_at,moderation,EXISTS(SELECT 1 FROM listing_photos p WHERE p.listing_id=listings.id) AS has_photo FROM listings WHERE expires_at>${now} AND moderation='pending' ORDER BY created_at,id LIMIT 100`);
 return rows.map(r=>({...r,has_photo:Number(r.has_photo)}));
}
function* active(user,now){
 return !!(yield get(sql`SELECT id FROM listings WHERE account_id=${user} AND expires_at>${now}`));
}
function* create({id,user,category,title,description,state,city,now,expires,photo}){
 if(!['amizades','companhia','hobbies'].includes(category))throw fail(403,'Categoria indisponível.');
 if(yield* active(user,now))throw fail(409,'Já existe um anúncio ativo nesta conta.');
 yield run(sql`INSERT INTO listings(id,account_id,category,title,description,state,city,created_at,expires_at) VALUES (${id},${user},${category},${title},${description},${state},${city},${now},${expires})`);
 if(photo)yield run(sql`INSERT INTO listing_photos(listing_id,jpeg) VALUES (${id},${Buffer.from(photo)})`);
 return {id,expires_at:expires,moderation:'pending',has_photo:!!photo};
}
function* remove(id,user){
 const result=yield run(sql`DELETE FROM listings WHERE id=${id} AND account_id=${user}`);
 if(!result.changes)throw fail(404,'Anúncio não encontrado.');
}
function* review(id,moderator,decision,now){
 if(!['approved','rejected'].includes(decision))throw fail(400,'Decisão inválida.');
 const result=yield run(sql`UPDATE listings SET moderation=${decision} WHERE id=${id} AND expires_at>${now} AND moderation='pending' AND account_id<>${moderator} AND category IN ('amizades','companhia','hobbies')`);
 if(!result.changes)throw fail(409,'Anúncio indisponível, próprio ou já revisado.');
 yield run(sql`INSERT INTO moderation_events(listing_id,moderator_id,decision,created_at) VALUES (${id},${moderator},${decision},${now})`);
}
function* photo(id,user,now){
 const row=yield get(sql`SELECT p.jpeg,l.account_id,l.moderation FROM listing_photos p JOIN listings l ON l.id=p.listing_id WHERE l.id=${id} AND l.expires_at>${now} AND l.category IN ('amizades','companhia','hobbies')`);
 if(!row||(yield* isBlocked(user?.id,row.account_id))||!(row.moderation==='approved'||user?.id===row.account_id||(user?.moderator&&row.moderation==='pending')))throw fail(404,'Foto não encontrada.');
 return row.jpeg;
}
function* block(user,id,now){
 const listing=yield* publicListing(id,now);
 if(!listing||listing.account_id===user)throw fail(404,'Anúncio não encontrado.');
 const existing=yield get(sql`SELECT id FROM blocks WHERE owner_id=${user} AND target_id=${listing.account_id}`);
 if(existing)return existing.id;
 const count=yield get(sql`SELECT count(*) AS n FROM blocks WHERE owner_id=${user}`);
 if(count.n>=1000)throw fail(429,'Limite de bloqueios atingido.');
 const key=randomUUID();
 yield run(sql`INSERT INTO blocks(id,owner_id,target_id,created_at) VALUES (${key},${user},${listing.account_id},${now})`);
 return key;
}
function* blocks(user){
 return yield all(sql`SELECT id,created_at FROM blocks WHERE owner_id=${user} ORDER BY created_at DESC,id`);
}
function* unblock(id,user){
 const result=yield run(sql`DELETE FROM blocks WHERE id=${id} AND owner_id=${user}`);
 if(!result.changes)throw fail(404,'Bloqueio não encontrado.');
}
function* report(user,id,input,now){
 if(!reportReasons.includes(input.reason)||typeof (input.detail??'')!=='string'||(input.detail??'').length>500)throw fail(400,'Motivo ou descrição inválidos.');
 const listing=yield* publicListing(id,now);
 if(!listing||listing.account_id===user)throw fail(404,'Anúncio não encontrado.');
 const duplicate=yield get(sql`SELECT id FROM listing_reports WHERE listing_id=${id} AND reporter_id=${user}`);
 if(duplicate)return {id:duplicate.id,duplicate:true};
 const count=yield get(sql`SELECT count(*) AS n FROM listing_reports WHERE reporter_id=${user} AND created_at>${now-86400000}`);
 if(count.n>=20)throw fail(429,'Limite diário de denúncias atingido.');
 const key=randomUUID(),{account_id,...snapshot}=listing;
 yield run(sql`INSERT INTO listing_reports(id,listing_id,reporter_id,target_id,reason,detail,snapshot,created_at) VALUES (${key},${id},${user},${account_id},${input.reason},${(input.detail??'').trim()},${JSON.stringify(snapshot)},${now})`);
 yield run(sql`INSERT INTO report_photos(report_id,jpeg) SELECT ${key},jpeg FROM listing_photos WHERE listing_id=${id}`);
 return {id:key,duplicate:false};
}
function* reportQueue(moderator){
 const rows=yield all(sql`SELECT id,reason,detail,snapshot,created_at,EXISTS(SELECT 1 FROM report_photos p WHERE p.report_id=listing_reports.id) AS has_photo FROM listing_reports WHERE status='pending' AND reporter_id<>${moderator} AND target_id<>${moderator} ORDER BY CASE WHEN reason IN ('minor','nonconsensual') THEN 0 ELSE 1 END,created_at,id LIMIT 100`);
 return rows.map(r=>({...r,snapshot:JSON.parse(r.snapshot),has_photo:Number(r.has_photo)}));
}
function* reportPhoto(id,moderator){
 const row=yield get(sql`SELECT p.jpeg FROM report_photos p JOIN listing_reports r ON r.id=p.report_id WHERE r.id=${id} AND r.status='pending' AND r.reporter_id<>${moderator} AND r.target_id<>${moderator}`);
 if(!row)throw fail(404,'Evidência não encontrada.');
 return row.jpeg;
}
function* reviewReport(moderator,id,decision,now){
 if(!['dismissed','removed'].includes(decision))throw fail(400,'Decisão inválida.');
 const report=yield get(sql`SELECT * FROM listing_reports WHERE id=${id} AND status='pending'`);
 if(!report||[report.reporter_id,report.target_id].includes(moderator))throw fail(409,'Denúncia indisponível ou conflito de interesse.');
 if(decision==='removed'){
  yield run(sql`UPDATE listings SET moderation='rejected' WHERE id=${report.listing_id}`);
  yield run(sql`INSERT INTO moderation_events(listing_id,moderator_id,decision,created_at) VALUES (${report.listing_id},${moderator},'report_removed',${now})`);
 }
 yield run(sql`UPDATE listing_reports SET status=${decision},reviewer_id=${moderator},reviewed_at=${now} WHERE id=${id}`);
}
function repository(execute){
 return {
  isBlocked:(...args)=>execute(isBlocked(...args)),
  publicListing:(...args)=>execute(publicListing(...args)),
  publicList:(...args)=>execute(publicList(...args)),
  ownList:(...args)=>execute(ownList(...args)),
  pendingList:(...args)=>execute(pendingList(...args)),
  active:(...args)=>execute(active(...args)),
  create:data=>execute(create(data),true),
  remove:(...args)=>execute(remove(...args),true),
  review:(...args)=>execute(review(...args),true),
  photo:(...args)=>execute(photo(...args),true),
  block:(...args)=>execute(block(...args),true),
  blocks:(...args)=>execute(blocks(...args)),
  unblock:(...args)=>execute(unblock(...args),true),
  report:(...args)=>execute(report(...args),true),
  reportQueue:(...args)=>execute(reportQueue(...args)),
  reportPhoto:(...args)=>execute(reportPhoto(...args)),
  reviewReport:(...args)=>execute(reviewReport(...args),true)
 };
}
export function createLegacyListingRepository(db){return repository(legacyExecutor(db));}
export function createAsyncListingRepository(db){return repository(asyncExecutor(db));}
