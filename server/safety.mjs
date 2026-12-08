import {randomUUID} from 'node:crypto';
export const reportReasons=Object.freeze(['spam','harassment','impersonation','minor','nonconsensual','other']);
const fail=(status,message)=>Object.assign(new Error(message),{status});
export function isBlocked(db,a,b){
 if(!a||!b||a===b)return false;
 return !!db.prepare('SELECT 1 FROM blocks WHERE (owner_id=? AND target_id=?) OR (owner_id=? AND target_id=?)').get(a,b,b,a);
}
export function publicListing(db,id,now){
 return db.prepare("SELECT id,account_id,category,title,description,state,city,created_at,expires_at FROM listings WHERE id=? AND expires_at>? AND moderation='approved' AND category IN ('amizades','companhia','hobbies')").get(id,now);
}
export function blockListing(db,user,id,now){
 const listing=publicListing(db,id,now);
 if(!listing||listing.account_id===user)throw fail(404,'Anúncio não encontrado.');
 const existing=db.prepare('SELECT id FROM blocks WHERE owner_id=? AND target_id=?').get(user,listing.account_id);
 if(existing)return existing.id;
 if(db.prepare('SELECT count(*) AS n FROM blocks WHERE owner_id=?').get(user).n>=1000)throw fail(429,'Limite de bloqueios atingido.');
 const key=randomUUID();db.prepare('INSERT INTO blocks VALUES (?,?,?,?)').run(key,user,listing.account_id,now);
 return key;
}
export function reportListing(db,user,id,input,now){
 if(!reportReasons.includes(input.reason)||typeof (input.detail??'')!=='string'||(input.detail??'').length>500)throw fail(400,'Motivo ou descrição inválidos.');
 const listing=publicListing(db,id,now);
 if(!listing||listing.account_id===user)throw fail(404,'Anúncio não encontrado.');
 const duplicate=db.prepare('SELECT id FROM listing_reports WHERE listing_id=? AND reporter_id=?').get(id,user);
 if(duplicate)return {id:duplicate.id,duplicate:true};
 if(db.prepare('SELECT count(*) AS n FROM listing_reports WHERE reporter_id=? AND created_at>?').get(user,now-86400000).n>=20)throw fail(429,'Limite diário de denúncias atingido.');
 const key=randomUUID();
 const {account_id,...snapshot}=listing;
 db.exec('BEGIN IMMEDIATE');
 try{
  db.prepare('INSERT INTO listing_reports(id,listing_id,reporter_id,target_id,reason,detail,snapshot,created_at) VALUES (?,?,?,?,?,?,?,?)').run(key,id,user,account_id,input.reason,(input.detail??'').trim(),JSON.stringify(snapshot),now);
  db.prepare('INSERT INTO report_photos(report_id,jpeg) SELECT ?,jpeg FROM listing_photos WHERE listing_id=?').run(key,id);
  db.exec('COMMIT');
 }catch(error){db.exec('ROLLBACK');throw error;}
 return {id:key,duplicate:false};
}
export function reviewReport(db,moderator,id,decision,now){
 if(!['dismissed','removed'].includes(decision))throw fail(400,'Decisão inválida.');
 db.exec('BEGIN IMMEDIATE');
 try{
  const report=db.prepare("SELECT * FROM listing_reports WHERE id=? AND status='pending'").get(id);
  if(!report||[report.reporter_id,report.target_id].includes(moderator))throw fail(409,'Denúncia indisponível ou conflito de interesse.');
  if(decision==='removed'){
   db.prepare("UPDATE listings SET moderation='rejected' WHERE id=?").run(report.listing_id);
   db.prepare('INSERT INTO moderation_events(listing_id,moderator_id,decision,created_at) VALUES (?,?,?,?)').run(report.listing_id,moderator,'report_removed',now);
  }
  db.prepare('UPDATE listing_reports SET status=?,reviewer_id=?,reviewed_at=? WHERE id=?').run(decision,moderator,now,id);
  db.exec('COMMIT');
 }catch(error){db.exec('ROLLBACK');throw error;}
}
