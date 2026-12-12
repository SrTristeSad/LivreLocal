import {randomUUID} from 'node:crypto';
import {sql} from './db-adapter.mjs';
import {withModeratorAccess} from './admin-access.mjs';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const reasons=['unauthorized','impersonation','intimate','minor','copyright','other'];
const fail=(status,message)=>Object.assign(Error(message),{status});
export function validateImageNotice(input){
 const email=typeof input.email==='string'?input.email.trim().toLowerCase():'';
 const detail=typeof input.detail==='string'?input.detail.trim():'';
 const reference=typeof input.reference==='string'?input.reference.trim():'';
 if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||detail.length<10||detail.length>1500||reference.length<1||reference.length>200||!reasons.includes(input.reason)||!['self','representative','other'].includes(input.role)||input.confirm!==true)throw fail(400,'Informe contato, referência, motivo e descrição, e confirme a boa-fé do pedido.');
 // Accept an explicit listing ID or another reference (e.g. private message ID).
 // No URL is fetched and no evidence upload is accepted.
 const listingId=UUID.test(reference)?reference:null;
 return {email,detail,reference,listingId,reason:input.reason,role:input.role};
}
export async function submitImageNotice(db,input,now){
 const n=validateImageNotice(input);
 return db.transaction(async tx=>{
  const count=await tx.get(sql`SELECT count(*) AS n FROM image_notices WHERE status='pending'`);
  if(count.n>=10000)throw fail(503,'Canal temporariamente ocupado. Tente novamente.');
  const daily=await tx.get(sql`SELECT count(*) AS n FROM image_notices WHERE email=${n.email} AND created_at>${now-86400000}`);
  if(daily.n>=10)throw fail(429,'Limite temporário de solicitações atingido.');
  const listing=n.listingId?await tx.get(sql`SELECT account_id FROM listings WHERE id=${n.listingId}`):null;
  const id=randomUUID();
  await tx.run(sql`INSERT INTO image_notices(id,email,reference,listing_id,target_id,reason,claimant_role,detail,created_at) VALUES (${id},${n.email},${n.reference},${n.listingId},${listing?.account_id??null},${n.reason},${n.role},${n.detail},${now})`);
  return {id};
 },{authLock:true});
}
export async function reviewImageNotice(db,access,id,decision,now){
 if(!['removed','dismissed','reviewed'].includes(decision))throw fail(400,'Decisão inválida.');
 return withModeratorAccess(db,access,async tx=>{
  const r=await tx.get(sql`SELECT * FROM image_notices WHERE id=${id} AND status='pending'`);
  if(!r||r.target_id===access.id)throw fail(409,'Pedido indisponível ou conflito de interesse.');
  if(decision==='removed'){
   if(!r.listing_id||!r.target_id)throw fail(409,'Sem anúncio identificado. Analise a referência e conclua pelo procedimento manual.');
   // Reject the listing and remove the publicly served photo in one transaction.
   // Existing report evidence is separately restricted to authorized reviewers.
   await tx.run(sql`UPDATE listings SET moderation='rejected' WHERE id=${r.listing_id} AND account_id=${r.target_id}`);
   await tx.run(sql`DELETE FROM listing_photos WHERE listing_id IN (SELECT id FROM listings WHERE id=${r.listing_id} AND account_id=${r.target_id})`);
   await tx.run(sql`INSERT INTO moderation_events(listing_id,moderator_id,decision,created_at) VALUES (${r.listing_id},${access.id},'image_notice_removed',${now})`);
  }
  await tx.run(sql`UPDATE image_notices SET status=${decision},reviewer_id=${access.id},reviewed_at=${now} WHERE id=${id}`);
  return {ok:true};
 });
}
export function listImageNotices(db,access){
 return withModeratorAccess(db,access,tx=>tx.all(sql`SELECT id,email,reference,CASE WHEN target_id IS NOT NULL THEN listing_id ELSE NULL END AS listing_id,reason,claimant_role,detail,created_at FROM image_notices WHERE status='pending' AND target_id IS DISTINCT FROM ${access.id} ORDER BY CASE WHEN reason IN ('intimate','minor') THEN 0 ELSE 1 END,created_at,id LIMIT 100`));
}
