import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {sql} from '../server/db-adapter.mjs';
import {withModeratorAccess} from '../server/admin-access.mjs';
import {createAsyncListingRepository} from '../server/listing-repository.mjs';
export async function exerciseAdminAccess(db){
 const now=Date.now(),id=randomUUID(),author=randomUUID(),hash=randomUUID(),listing=randomUUID();
 for(const user of [id,author])await db.run(sql`INSERT INTO accounts VALUES (${user},${user+'@example.test'},'fixture',${now})`);
 await db.run(sql`INSERT INTO sessions VALUES (${hash},${id},${now+60000})`);
 await db.run(sql`INSERT INTO moderators VALUES (${id})`);
 await db.run(sql`INSERT INTO listings VALUES (${listing},${author},'amizades','Teste','Descricao','BA','Salvador',${now},${now+60000},'pending')`);
 const access={id,hash,clock:()=>now},review=scope=>createAsyncListingRepository(scope).review(listing,id,'approved',now);
 await assert.rejects(withModeratorAccess(db,{...access,id:author},review),{status:401});
 await assert.rejects(withModeratorAccess(db,{...access,clock:()=>now+60001},review),{status:401});
 // The revocation holds the same lock. The pending moderation must wait,
 // then see the committed revocation rather than the old role.
 let unlock,locked;
 const gate=new Promise(r=>unlock=r),entered=new Promise(r=>locked=r);
 const revoke=db.transaction(async tx=>{
  await tx.run(sql`DELETE FROM moderators WHERE account_id=${id}`);
  locked();await gate;
 },{authLock:true});
 await entered;
 const pending=withModeratorAccess(db,access,review);
 unlock();await revoke;await assert.rejects(pending,{status:403});
 assert.equal((await db.get(sql`SELECT moderation FROM listings WHERE id=${listing}`)).moderation,'pending');
 await db.run(sql`INSERT INTO moderators VALUES (${id})`);
 await withModeratorAccess(db,access,review);
 assert.equal((await db.get(sql`SELECT moderation FROM listings WHERE id=${listing}`)).moderation,'approved');
 await db.run(sql`DELETE FROM sessions WHERE token_hash=${hash}`);
 await assert.rejects(withModeratorAccess(db,access,()=>{throw Error('must not run');}),{status:401});
}
