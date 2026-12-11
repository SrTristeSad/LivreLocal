import {randomUUID} from 'node:crypto';
import {sql} from './db-adapter.mjs';
import {get,all,run,legacyExecutor,asyncExecutor} from './repository-program.mjs';
const DAY=86400000;
const fail=(status,message)=>Object.assign(Error(message),{status});
function* participant(id,user,now){
 const row=yield get(sql`SELECT * FROM conversations WHERE id=${id} AND expires_at>${now} AND (sender_id=${user} OR recipient_id=${user})`);
 if(!row)throw fail(404,'Conversa indisponível.');
 return row;
}
function* blocked(a,b){
 return !!(yield get(sql`SELECT 1 FROM blocks WHERE (owner_id=${a} AND target_id=${b}) OR (owner_id=${b} AND target_id=${a})`));
}
function* authorized(id,user,now){
 const row=yield* participant(id,user,now);
 if(yield* blocked(row.sender_id,row.recipient_id))throw fail(404,'Conversa indisponível.');
 return row;
}
function* target(listingId,user,now){
 const listing=yield get(sql`SELECT id,account_id,title FROM listings WHERE id=${listingId} AND expires_at>${now} AND moderation='approved' AND category IN ('amizades','companhia','hobbies')`);
 if(!listing||listing.account_id===user||(yield* blocked(user,listing.account_id)))throw fail(404,'Anúncio indisponível.');
 return listing;
}
function* identity(account,now,open){
 const name=(yield get(sql`SELECT display_name FROM account_names WHERE account_id=${account}`))?.display_name;
 const photo=open?(yield get(sql`SELECT l.id FROM listings l JOIN listing_photos p ON p.listing_id=l.id WHERE l.account_id=${account} AND l.expires_at>${now} AND l.moderation='approved' AND l.category IN ('amizades','companhia','hobbies') ORDER BY l.created_at DESC,l.id LIMIT 1`))?.id:null;
 return {name,photo};
}
function* dto(row,user,now){
 const outgoing=row.sender_id===user,peer=outgoing?row.recipient_id:row.sender_id,open=['pending','accepted'].includes(row.status);
 const other=yield* identity(peer,now,open),self=yield* identity(user,now,open);
 return {id:row.id,direction:outgoing?'outgoing':'incoming',
  label:other.name||(outgoing?row.listing_title:row.sender_label),self_label:self.name||'Você',
  avatar_url:other.photo?'/api/conversations/'+row.id+'/avatar/peer?v='+other.photo:null,
  self_avatar_url:self.photo?'/api/conversations/'+row.id+'/avatar/self?v='+self.photo:null,
  context:row.listing_title,status:row.status,created_at:row.created_at,expires_at:row.expires_at};
}
function* list(user,now){
 const rows=yield all(sql`SELECT c.* FROM conversations c WHERE c.expires_at>${now} AND (c.sender_id=${user} OR c.recipient_id=${user}) AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.owner_id=c.sender_id AND b.target_id=c.recipient_id) OR (b.owner_id=c.recipient_id AND b.target_id=c.sender_id)) ORDER BY c.created_at DESC,c.id LIMIT 100`);
 const result=[];
 for(const row of rows)result.push(yield* dto(row,user,now));
 return result;
}
function* detail(id,user,now){return yield* dto(yield* authorized(id,user,now),user,now);}
function* previous(user,target,now){
 const row=yield get(sql`SELECT * FROM conversations WHERE expires_at>${now} AND ((sender_id=${user} AND recipient_id=${target}) OR (sender_id=${target} AND recipient_id=${user})) ORDER BY created_at DESC,id LIMIT 1`);
 if(!row)return null;
 if(!['pending','accepted'].includes(row.status))throw fail(409,'Não é possível solicitar outra conversa neste momento.');
 return yield* dto(row,user,now);
}
function* inspect(listingId,user,now){
 const listing=yield* target(listingId,user,now);
 return {target:listing.account_id,existing:yield* previous(user,listing.account_id,now)};
}
function* request({listingId,user,targetId,busy,now}){
 // Revalidate after the external presence lookup, inside the transaction.
 const listing=yield* target(listingId,user,now),peer=listing.account_id;
 if(peer!==targetId)throw fail(409,'Anúncio alterado.');
 const existing=yield* previous(user,peer,now);
 if(existing)return {status:200,item:existing};
 if(busy)throw fail(409,'Esta pessoa não deseja receber novas conversas.');
 const sent=yield get(sql`SELECT count(*) AS n FROM conversations WHERE sender_id=${user} AND created_at>${now-DAY}`);
 if(sent.n>=10)throw fail(429,'Limite diário de solicitações atingido.');
 const pending=yield get(sql`SELECT count(*) AS n FROM conversations WHERE recipient_id=${peer} AND status='pending' AND expires_at>${now}`);
 if(pending.n>=30)throw fail(429,'Destinatário temporariamente indisponível.');
 const own=yield get(sql`SELECT title FROM listings WHERE account_id=${user} AND moderation='approved' AND expires_at>${now} AND category IN ('amizades','companhia','hobbies') ORDER BY created_at DESC,id LIMIT 1`);
 const id=randomUUID();
 yield run(sql`INSERT INTO conversations(id,sender_id,recipient_id,listing_id,listing_title,sender_label,created_at,expires_at) VALUES (${id},${user},${peer},${listing.id},${listing.title},${own?.title||'Pessoa interessada'},${now},${now+DAY})`);
 return {status:201,item:yield* detail(id,user,now)};
}
function* transition(id,user,action,now){
 const row=yield* authorized(id,user,now);
 let next,expiry;
 if(action==='accept'&&row.status==='pending'&&row.recipient_id===user){next='accepted';expiry=now+7*DAY;}
 else if(action==='decline'&&row.status==='pending'&&row.recipient_id===user){next='declined';expiry=now+DAY;}
 else if(action==='close'&&['pending','accepted'].includes(row.status)){next='closed';expiry=now+DAY;}
 else throw fail(409,'Ação indisponível.');
 const updated=yield run(sql`UPDATE conversations SET status=${next},expires_at=${expiry} WHERE id=${id} AND status=${row.status} AND expires_at>${now}`);
 if(!updated.changes)throw fail(409,'Conversa alterada.');
 return yield* detail(id,user,now);
}
function* avatar(id,user,which,now){
 const row=yield* authorized(id,user,now);
 if(!['pending','accepted'].includes(row.status))throw fail(404,'Foto indisponível.');
 const peer=row.sender_id===user?row.recipient_id:row.sender_id;
 const who=which==='self'?user:peer;
 const photo=yield get(sql`SELECT p.jpeg FROM listings l JOIN listing_photos p ON p.listing_id=l.id WHERE l.account_id=${who} AND l.expires_at>${now} AND l.moderation='approved' AND l.category IN ('amizades','companhia','hobbies') ORDER BY l.created_at DESC,l.id LIMIT 1`);
 if(!photo)throw fail(404,'Foto indisponível.');
 return photo.jpeg;
}
function* eligible(id,user,now){
 const row=yield* authorized(id,user,now);
 if(row.status!=='accepted')throw fail(404,'Conversa indisponível.');
 return row;
}
function* active(id,now){
 const row=yield get(sql`SELECT sender_id,recipient_id FROM conversations WHERE id=${id} AND status='accepted' AND expires_at>${now}`);
 return !!row&&!(yield* blocked(row.sender_id,row.recipient_id));
}
function* activeMany(ids,now){
 const result=[];
 // Explicit dialect queries, same parameters; only requested conversation IDs
 // are checked, with no dynamic interpolation of SQL identifiers.
 for(let offset=0;offset<ids.length;offset+=1000){
  const values=[JSON.stringify(ids.slice(offset,offset+1000)),now];
  const common=" AND c.status='accepted' AND c.expires_at>";
  const suffix=" AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.owner_id=c.sender_id AND b.target_id=c.recipient_id) OR (b.owner_id=c.recipient_id AND b.target_id=c.sender_id))";
  const rows=yield all({
   sqlite:"SELECT c.id FROM conversations c WHERE c.id IN (SELECT value FROM json_each(?))"+common+"?"+suffix,
   postgres:"SELECT c.id FROM conversations c WHERE c.id IN (SELECT jsonb_array_elements_text($1::jsonb))"+common+"$2"+suffix,
   values
  });
  for(const row of rows)result.push(row.id);
 }
 return result;
}
function repository(execute){return {
 list:(...a)=>execute(list(...a),true),
 detail:(...a)=>execute(detail(...a),true),
 inspect:(...a)=>execute(inspect(...a),true),
 request:data=>execute(request(data),true),
 transition:(...a)=>execute(transition(...a),true),
 avatar:(...a)=>execute(avatar(...a),true),
 participant:(...a)=>execute(participant(...a)),
 eligible:(...a)=>execute(eligible(...a),true),
 active:(...a)=>execute(active(...a),true),
 activeMany:(...a)=>execute(activeMany(...a))
};}
export function createLegacyConversationRepository(db){return repository(legacyExecutor(db));}
export function createAsyncConversationRepository(db){return repository(asyncExecutor(db));}
