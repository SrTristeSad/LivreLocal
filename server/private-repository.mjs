import {randomUUID} from 'node:crypto';
import {sql} from './db-adapter.mjs';
import {get,all,run,legacyExecutor,asyncExecutor} from './repository-program.mjs';
const fail=(status,message)=>Object.assign(Error(message),{status});
function* participant(id,user,now){
 const row=yield get(sql`SELECT * FROM conversations WHERE id=${id} AND expires_at>${now} AND (sender_id=${user} OR recipient_id=${user})`);
 if(!row)throw fail(404,'Conversa indisponível.');
 return {row,peer:row.sender_id===user?row.recipient_id:row.sender_id};
}
function* reportContext(id,user,now){
 const ctx=yield* participant(id,user,now);
 if(!['accepted','closed'].includes(ctx.row.status))throw fail(409,'Conversa indisponível para denúncia.');
 return ctx;
}
function* block(id,user,now){
 const {peer}=yield* participant(id,user,now);
 const existing=yield get(sql`SELECT id FROM blocks WHERE owner_id=${user} AND target_id=${peer}`);
 if(existing)return {id:existing.id};
 const count=yield get(sql`SELECT count(*) AS n FROM blocks WHERE owner_id=${user}`);
 if(count.n>=1000)throw fail(429,'Limite de bloqueios atingido.');
 const key=randomUUID();
 yield run(sql`INSERT INTO blocks(id,owner_id,target_id,created_at) VALUES (${key},${user},${peer},${now})`);
 return {id:key};
}
function* duplicate(id,message,user){
 return yield get(sql`SELECT id FROM private_reports WHERE conversation_id=${id} AND message_id=${message} AND reporter_id=${user}`);
}
function* report(id,user,input,evidence,now){
 const {peer}=yield* reportContext(id,user,now);
 const old=yield* duplicate(id,input.message_id,user);
 if(old)return {id:old.id,duplicate:true};
 const daily=yield get(sql`SELECT count(*) AS n FROM private_reports WHERE reporter_id=${user} AND created_at>${now-86400000}`);
 if(daily.n>=5)throw fail(429,'Limite diário de denúncias privadas atingido.');
 const pending=yield get(sql`SELECT count(*) AS n FROM private_reports WHERE reporter_id=${user} AND status='pending'`);
 if(pending.n>=20)throw fail(429,'Limite de denúncias pendentes atingido.');
 const capacity=yield get({sqlite:'SELECT count(*) AS n,coalesce(sum(length(CAST(evidence AS BLOB))),0) AS bytes FROM private_reports',postgres:'SELECT count(*) AS n,coalesce(sum(octet_length(evidence)),0) AS bytes FROM private_reports',values:[]});
 if(capacity.n>=10000||capacity.bytes+Buffer.byteLength(evidence||'')>128*1024*1024)throw fail(503,'Fila de denúncias temporariamente indisponível.');
 const key=randomUUID();
 yield run(sql`INSERT INTO private_reports(id,conversation_id,message_id,reporter_id,target_id,reason,detail,kind,evidence,created_at) VALUES (${key},${id},${input.message_id},${user},${peer},${input.reason},${(input.detail??'').trim()},${input.kind},${evidence},${now})`);
 return {id:key,duplicate:false};
}
function* queue(user){
 const rows=yield all(sql`SELECT id,reason,detail,kind,created_at,evidence IS NOT NULL AS has_evidence FROM private_reports WHERE status='pending' AND reporter_id<>${user} AND target_id<>${user} ORDER BY CASE WHEN reason IN ('minor','nonconsensual') THEN 0 ELSE 1 END,created_at,id LIMIT 100`);
 return rows.map(r=>({...r,has_evidence:Number(r.has_evidence)}));
}
function* evidence(id,user){
 const r=yield get(sql`SELECT kind,evidence FROM private_reports WHERE id=${id} AND status='pending' AND reporter_id<>${user} AND target_id<>${user}`);
 if(!r||!r.evidence)throw fail(404,'Evidência indisponível.');
 return {kind:r.kind,evidence:JSON.parse(r.evidence),source:'user_submitted_unverified'};
}
function* review(id,user,decision,now){
 if(!['reviewed','dismissed'].includes(decision))throw fail(400,'Decisão inválida.');
 const r=yield run(sql`UPDATE private_reports SET status=${decision},reviewer_id=${user},reviewed_at=${now} WHERE id=${id} AND status='pending' AND reporter_id<>${user} AND target_id<>${user}`);
 if(!r.changes)throw fail(409,'Denúncia indisponível ou conflito de interesse.');
 return {ok:true};
}
function repository(execute){return {
 participant:(...a)=>execute(participant(...a)),reportContext:(...a)=>execute(reportContext(...a)),duplicate:(...a)=>execute(duplicate(...a)),
 block:(...a)=>execute(block(...a),true),report:(...a)=>execute(report(...a),true),queue:(...a)=>execute(queue(...a)),
 evidence:(...a)=>execute(evidence(...a)),review:(...a)=>execute(review(...a),true)
};}
export function createLegacyPrivateRepository(db){return repository(legacyExecutor(db));}
export function createAsyncPrivateRepository(db){return repository(asyncExecutor(db));}
