import {sql} from './db-adapter.mjs';
import {normalizeDisplayName} from './chat-identity.mjs';
export const expiryQueries=now=>[
 ['challenges',sql`DELETE FROM session_key_challenges WHERE expires_at<=${now}`],
 ['sessions',sql`DELETE FROM sessions WHERE expires_at<=${now}`],
 ['listings',sql`DELETE FROM listings WHERE expires_at<=${now}`],
 ['community',sql`DELETE FROM community_entries WHERE expires_at<=${now}`],
 ['conversations',sql`DELETE FROM conversations WHERE expires_at<=${now}`]
];
// No deletion of reports or their evidence in this routine.
export async function sweepExpiredAsync(adapter,now=Date.now()){
 return adapter.transaction(async tx=>{
  const counts={};
  for(const [name,q] of expiryQueries(now)){const r=await tx.run(q);if(name!=='challenges')counts[name]=r.changes;}
  return counts;
 },{authLock:true});
}
export async function findAccountByEmail(adapter,email){
 return adapter.get(sql`SELECT id,email,password_hash,created_at FROM accounts WHERE email=${email}`);
}
export async function findAccountIdentity(adapter,id){
 return adapter.get(sql`SELECT a.id,a.email,n.display_name,EXISTS(SELECT 1 FROM moderators m WHERE m.account_id=a.id) AS moderator FROM accounts a LEFT JOIN account_names n ON n.account_id=a.id WHERE a.id=${id}`);
}
export async function readInstallation(adapter){
 const marker=await adapter.get(sql`SELECT completed_at FROM installation WHERE id=1`);
 const account=await adapter.get(sql`SELECT 1 AS present FROM accounts LIMIT 1`);
 return {required:!marker&&!account,completed_at:marker?.completed_at??null};
}
// Called after operator key and password hash validation. Dedicated transaction
// and unique singleton marker prevent simultaneous bootstrap from succeeding.
export async function createInitialModerator(adapter,{id,email,passwordHash,name,now}){
 return adapter.transaction(async tx=>{
  // Claim the singleton first. Existing databases must never be claimed.
  if(!(await readInstallation(tx)).required)throw Object.assign(Error('Instalação já concluída.'),{status:409});
  const claim=await tx.run(sql`INSERT INTO installation(id,completed_at) VALUES (1,${now}) ON CONFLICT(id) DO NOTHING`);
  if(!claim.changes)throw Object.assign(Error('Instalação já concluída.'),{status:409});
  await tx.run(sql`INSERT INTO accounts(id,email,password_hash,created_at) VALUES (${id},${email},${passwordHash},${now})`);
  await tx.run(sql`INSERT INTO account_names(account_id,display_name) VALUES (${id},${normalizeDisplayName(name)})`);
  await tx.run(sql`INSERT INTO moderators(account_id) VALUES (${id})`);
  return {id};
 },{authLock:true});
}
