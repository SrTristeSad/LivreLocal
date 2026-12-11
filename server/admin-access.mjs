import {sql} from './db-adapter.mjs';
const fail=(status,message)=>Object.assign(Error(message),{status});
// Every privileged operation is authorized after acquiring the same database
// lock used by session revocation and the moderator CLI. No network I/O inside.
export async function withModeratorAccess(adapter,{id,hash,clock=Date.now},action){
 return adapter.transaction(async tx=>{
  const row=await tx.get(sql`SELECT s.account_id,EXISTS(SELECT 1 FROM moderators m WHERE m.account_id=s.account_id) AS moderator FROM sessions s WHERE s.token_hash=${hash} AND s.expires_at>${clock()}`);
  if(!row||row.account_id!==id)throw fail(401,'Sessão expirada.');
  if(!row.moderator)throw fail(403,'Acesso administrativo negado.');
  // The nested repository runs on this exact transaction rather than opening
  // another connection and waiting for its own advisory lock.
  const scope={...tx,transaction:async fn=>fn(tx)};
  return action(scope);
 },{authLock:true});
}
