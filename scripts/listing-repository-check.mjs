import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {sql} from '../server/db-adapter.mjs';
export async function exerciseListingRepository(repo,db){
 const now=Date.now(),author=randomUUID(),reader=randomUUID(),moderator=randomUUID(),id=randomUUID(),photo=Buffer.from([255,216,255,217]);
 for(const account of [author,reader,moderator]){
  await db.run(sql`INSERT INTO accounts(id,email,password_hash,created_at) VALUES (${account},${account+'@example.test'},'fixture',${now})`);
 }
 await db.run(sql`INSERT INTO moderators(account_id) VALUES (${moderator})`);
 const params={id,user:author,category:'amizades',title:'Teste',description:'Descricao',state:'BA',city:'Salvador',now,expires:now+3600000,photo};
 const attempts=await Promise.allSettled([Promise.resolve().then(()=>repo.create(params)),Promise.resolve().then(()=>repo.create({...params,id:randomUUID()}))]);
 assert.equal(attempts.filter(r=>r.status==='fulfilled').length,1);
 const listing=attempts.find(r=>r.status==='fulfilled').value.id;
 assert.equal((await repo.ownList(author,now)).length,1);
 assert.ok((await repo.pendingList(now)).some(r=>r.id===listing));
 assert.ok(!(await repo.publicList('amizades',reader,now)).some(r=>r.id===listing));
 await assert.rejects(async()=>repo.photo(listing,{id:reader},now),e=>e.status===404);
 assert.deepEqual(Buffer.from(await repo.photo(listing,{id:author},now)),photo);
 assert.deepEqual(Buffer.from(await repo.photo(listing,{id:moderator,moderator:true},now)),photo);
 await assert.rejects(async()=>repo.review(listing,author,'approved',now),e=>e.status===409);
 await repo.review(listing,moderator,'approved',now);
 await assert.rejects(async()=>repo.review(listing,moderator,'approved',now),e=>e.status===409);
 assert.ok((await repo.publicList('amizades',reader,now)).some(r=>r.id===listing&&r.has_photo));
 assert.ok(!(await repo.publicList('hobbies',reader,now)).some(r=>r.id===listing));
 const report=await repo.report(reader,listing,{reason:'spam',detail:'Teste'},now);
 assert.equal((await repo.report(reader,listing,{reason:'spam'},now)).id,report.id);
 assert.ok((await repo.reportQueue(moderator)).some(r=>r.id===report.id&&r.snapshot.title==='Teste'));
 assert.ok(!(await repo.reportQueue(reader)).some(r=>r.id===report.id));
 assert.deepEqual(Buffer.from(await repo.reportPhoto(report.id,moderator)),photo);
 await assert.rejects(async()=>repo.reviewReport(reader,report.id,'removed',now),e=>e.status===409);
 const block=await repo.block(reader,listing,now);
 assert.equal(await repo.block(reader,listing,now),block);
 assert.equal(await repo.isBlocked(author,reader),true);
 assert.ok(!(await repo.publicList(null,reader,now)).some(r=>r.id===listing));
 await assert.rejects(async()=>repo.photo(listing,{id:reader},now),e=>e.status===404);
 await repo.unblock(block,reader);
 assert.equal(await repo.isBlocked(author,reader),false);
 await repo.reviewReport(moderator,report.id,'removed',now);
 assert.ok(!(await repo.publicList(null,reader,now)).some(r=>r.id===listing));
 await assert.rejects(async()=>repo.remove(listing,reader),e=>e.status===404);
 await repo.remove(listing,author);
 assert.equal((await repo.ownList(author,now)).length,0);
 assert.equal((await db.get(sql`SELECT count(*) AS n FROM report_photos WHERE report_id=${report.id}`)).n,1);
}
