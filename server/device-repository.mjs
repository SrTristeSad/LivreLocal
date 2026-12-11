import {sql} from './db-adapter.mjs';
import {get,all,run,legacyExecutor,asyncExecutor} from './repository-program.mjs';
const fail=(status,message)=>Object.assign(Error(message),{status});
function* session(hash,account,now){
 const row=yield get(sql`SELECT d.id,s.expires_at FROM session_devices d JOIN sessions s ON s.token_hash=d.token_hash WHERE s.token_hash=${hash} AND s.account_id=${account} AND s.expires_at>${now}`);
 if(!row)throw fail(401,'Sessão expirada.');
 return row;
}
function publicKey(row){
 return row?{signing:JSON.parse(row.signing_key),agreement:JSON.parse(row.agreement_key),fingerprint:row.fingerprint,created_at:row.created_at}:null;
}
function* registered(id){
 return publicKey(yield get(sql`SELECT signing_key,agreement_key,fingerprint,created_at FROM session_keys WHERE session_id=${id}`));
}
function* own(hash,user,now){
 const current=yield* session(hash,user,now);
 return {session_id:current.id,expires_at:current.expires_at,account_id:user,key:yield* registered(current.id)};
}
function* challenge(hash,user,nonce,now){
 const current=yield* session(hash,user,now);
 if(yield* registered(current.id))throw fail(409,'Esta sessão já possui chaves registradas.');
 const expires=Math.min(now+120000,current.expires_at);
 yield run(sql`INSERT INTO session_key_challenges(session_id,nonce,expires_at) VALUES (${current.id},${nonce},${expires}) ON CONFLICT(session_id) DO UPDATE SET nonce=excluded.nonce,expires_at=excluded.expires_at`);
 return {session_id:current.id,nonce,expires_at:expires};
}
function* enroll({hash,user,sessionId,nonce,signing,agreement,fingerprint,now}){
 const current=yield* session(hash,user,now);
 if(current.id!==sessionId)throw fail(409,'Sessão alterada.');
 if(yield* registered(current.id))throw fail(409,'Chaves já registradas. Encerre a sessão para substituí-las.');
 const consumed=yield run(sql`DELETE FROM session_key_challenges WHERE session_id=${current.id} AND nonce=${nonce} AND expires_at>${now}`);
 if(!consumed.changes)throw fail(409,'Desafio expirado, inválido ou já utilizado.');
 yield run(sql`INSERT INTO session_keys(session_id,signing_key,agreement_key,fingerprint,created_at) VALUES (${current.id},${JSON.stringify(signing)},${JSON.stringify(agreement)},${fingerprint},${now})`);
 return {session_id:current.id,key:yield* registered(current.id)};
}
function* directory(conversation,user,now){
 const row=yield get(sql`SELECT c.sender_id,c.recipient_id FROM conversations c WHERE c.id=${conversation} AND c.status='accepted' AND c.expires_at>${now} AND (c.sender_id=${user} OR c.recipient_id=${user}) AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.owner_id=c.sender_id AND b.target_id=c.recipient_id) OR (b.owner_id=c.recipient_id AND b.target_id=c.sender_id))`);
 if(!row)throw fail(404,'Conversa indisponível.');
 const peer=row.sender_id===user?row.recipient_id:row.sender_id;
 const items=yield all(sql`SELECT d.id,k.signing_key,k.agreement_key,k.fingerprint,k.created_at FROM session_keys k JOIN session_devices d ON d.id=k.session_id JOIN sessions s ON s.token_hash=d.token_hash WHERE s.account_id=${peer} AND s.expires_at>${now} ORDER BY d.id LIMIT 20`);
 return items.map(r=>({session_id:r.id,...publicKey(r)}));
}
function* device(id,now){
 return yield get(sql`SELECT d.id,s.account_id,s.expires_at,k.signing_key,k.fingerprint FROM session_devices d JOIN sessions s ON s.token_hash=d.token_hash JOIN session_keys k ON k.session_id=d.id WHERE d.id=${id} AND s.expires_at>${now}`);
}
function* context(conversation,sessionId,now){
 const me=yield* device(sessionId,now);
 if(!me)throw fail(409,'Registre as chaves desta sessão.');
 const row=yield get(sql`SELECT c.* FROM conversations c WHERE c.id=${conversation} AND c.status='accepted' AND c.expires_at>${now} AND (c.sender_id=${me.account_id} OR c.recipient_id=${me.account_id}) AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.owner_id=c.sender_id AND b.target_id=c.recipient_id) OR (b.owner_id=c.recipient_id AND b.target_id=c.sender_id))`);
 if(!row)throw fail(404,'Conversa indisponível.');
 return {me,row,peerAccount:row.sender_id===me.account_id?row.recipient_id:row.sender_id};
}
function* pair(conversation,sessionId,now){
 const c=yield* context(conversation,sessionId,now);
 const consent=yield get(sql`SELECT peer_id FROM sealed_consents WHERE conversation_id=${conversation} AND session_id=${sessionId}`);
 const peer=consent?yield* device(consent.peer_id,now):null;
 const reverse=peer?yield get(sql`SELECT peer_id FROM sealed_consents WHERE conversation_id=${conversation} AND session_id=${peer.id}`):null;
 return {...c,peer:peer?.account_id===c.peerAccount?peer:null,ready:!!peer&&peer.account_id===c.peerAccount&&reverse?.peer_id===sessionId};
}
function* consent(conversation,sessionId,peerId,now){
 const c=yield* context(conversation,sessionId,now);
 const peer=yield* device(peerId,now);
 if(!peer||peer.account_id!==c.peerAccount)throw fail(404,'Sessão de destino indisponível.');
 const previous=yield get(sql`SELECT peer_id FROM sealed_consents WHERE conversation_id=${conversation} AND session_id=${sessionId}`);
 if(previous&&previous.peer_id!==peerId)throw fail(409,'Desative o par anterior antes de trocar de dispositivo.');
 yield run(sql`INSERT INTO sealed_consents(conversation_id,session_id,peer_id) VALUES (${conversation},${sessionId},${peerId}) ON CONFLICT(conversation_id,session_id) DO NOTHING`);
 const p=yield* pair(conversation,sessionId,now);
 return {peer_id:p.peer?.id||null,ready:p.ready};
}
function* revoke(conversation,sessionId,now){
 yield* context(conversation,sessionId,now);
 const old=yield get(sql`SELECT peer_id FROM sealed_consents WHERE conversation_id=${conversation} AND session_id=${sessionId}`);
 yield run(sql`DELETE FROM sealed_consents WHERE conversation_id=${conversation} AND session_id=${sessionId}`);
 if(old)yield run(sql`DELETE FROM sealed_consents WHERE conversation_id=${conversation} AND session_id=${old.peer_id} AND peer_id=${sessionId}`);
 return {ok:true};
}
function* reserve(conversation,sessionId,peerId,messageId,now){
 // Revalidate pair, consent and session expiry in the reservation transaction.
 const p=yield* pair(conversation,sessionId,now);
 if(!p.ready||p.peer.id!==peerId)throw fail(409,'As duas sessões precisam aceitar o modo cifrado.');
 if(yield get(sql`SELECT 1 FROM sealed_message_ids WHERE conversation_id=${conversation} AND sender_session=${sessionId} AND message_id=${messageId}`))throw fail(409,'Identificador já utilizado; entrega anterior não pode ser confirmada.');
 const count=yield get(sql`SELECT count(*) AS n FROM sealed_message_ids WHERE conversation_id=${conversation}`);
 if(count.n>=2000)throw fail(429,'Limite do transporte experimental atingido.');
 yield run(sql`INSERT INTO sealed_message_ids(conversation_id,sender_session,message_id) VALUES (${conversation},${sessionId},${messageId})`);
 return p;
}
// Check all queued pairs in bounded batches, including both device sessions,
// reciprocal consent, conversation membership and bilateral blocks.
function* activePairs(pairs,now){
 const result=[];
 for(let offset=0;offset<pairs.length;offset+=250){
  const values=[JSON.stringify(pairs.slice(offset,offset+250)),now,now,now];
  const joins=" JOIN conversations c ON c.id=q.conversation JOIN sealed_consents x ON x.conversation_id=c.id AND x.session_id=q.sender AND x.peer_id=q.recipient JOIN sealed_consents y ON y.conversation_id=c.id AND y.session_id=q.recipient AND y.peer_id=q.sender JOIN session_devices d1 ON d1.id=q.sender JOIN sessions s1 ON s1.token_hash=d1.token_hash JOIN session_keys k1 ON k1.session_id=d1.id JOIN session_devices d2 ON d2.id=q.recipient JOIN sessions s2 ON s2.token_hash=d2.token_hash JOIN session_keys k2 ON k2.session_id=d2.id";
  const conditions=" AND ((c.sender_id=s1.account_id AND c.recipient_id=s2.account_id) OR (c.recipient_id=s1.account_id AND c.sender_id=s2.account_id)) AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.owner_id=s1.account_id AND b.target_id=s2.account_id) OR (b.owner_id=s2.account_id AND b.target_id=s1.account_id))";
  const columns="SELECT q.conversation,q.sender,q.recipient FROM ";
  const rows=yield all({
   sqlite:columns+"(SELECT json_extract(value,'$.conversation') AS conversation,json_extract(value,'$.sender') AS sender,json_extract(value,'$.recipient') AS recipient FROM json_each(?)) q"+joins+" WHERE c.status='accepted' AND c.expires_at>? AND s1.expires_at>? AND s2.expires_at>?"+conditions,
   postgres:columns+"jsonb_to_recordset($1::jsonb) AS q(conversation text,sender text,recipient text)"+joins+" WHERE c.status='accepted' AND c.expires_at>$2 AND s1.expires_at>$3 AND s2.expires_at>$4"+conditions,
   values
  });
  result.push(...rows);
 }
 return result;
}
function repository(execute){return {
 session:(...a)=>execute(session(...a)),
 own:(...a)=>execute(own(...a),true),
 challenge:(...a)=>execute(challenge(...a),true),
 enroll:data=>execute(enroll(data),true),
 directory:(...a)=>execute(directory(...a)),
 device:(...a)=>execute(device(...a)),
 pair:(...a)=>execute(pair(...a),true),
 consent:(...a)=>execute(consent(...a),true),
 revoke:(...a)=>execute(revoke(...a),true),
 reserve:(...a)=>execute(reserve(...a),true),
 activePairs:(...a)=>execute(activePairs(...a))
};}
export function createLegacyDeviceRepository(db){return repository(legacyExecutor(db));}
export function createAsyncDeviceRepository(db){return repository(asyncExecutor(db));}
