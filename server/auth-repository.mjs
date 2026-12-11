import {randomUUID} from 'node:crypto';
import {sql} from './db-adapter.mjs';
import {deviceLabel} from './session-devices.mjs';
const DAY=86400000,FIVE_MINUTES=300000;
const fail=(status,message)=>Object.assign(Error(message),{status});
const get=q=>({op:'get',q}),all=q=>({op:'all',q}),run=q=>({op:'run',q});
// Transaction programs use bound SQL and never await external work. SQLite
// executes synchronously on its legacy connection; PostgreSQL uses one client.
function driveSync(db,program){
 let step=program.next();
 while(!step.done){
  const {op,q}=step.value;
  step=program.next(db.prepare(q.sqlite)[op](...q.values));
 }
 return step.value;
}
async function driveAsync(db,program){
 let step=program.next();
 while(!step.done){const {op,q}=step.value;step=program.next(await db[op](q));}
 return step.value;
}
function* lookup(email){
 return yield get(sql`SELECT id,email,password_hash,created_at FROM accounts WHERE email=${email}`);
}
function* identity(id){
 const row=yield get(sql`SELECT a.id,a.email,n.display_name,EXISTS(SELECT 1 FROM moderators m WHERE m.account_id=a.id) AS moderator FROM accounts a LEFT JOIN account_names n ON n.account_id=a.id WHERE a.id=${id}`);
 return row?{...row,moderator:!!row.moderator}:null;
}
function* touch(hash,agent,now){
 yield run(sql`INSERT INTO session_devices(token_hash,id,label,created_at,last_seen) VALUES (${hash},${randomUUID()},${deviceLabel(agent)},NULL,${now}) ON CONFLICT(token_hash) DO NOTHING`);
 yield run(sql`UPDATE session_devices SET last_seen=${now} WHERE token_hash=${hash} AND (last_seen IS NULL OR last_seen<=${now-FIVE_MINUTES})`);
}
function* current(hash,agent,now){
 const row=yield get(sql`SELECT a.id,a.email,EXISTS(SELECT 1 FROM moderators m WHERE m.account_id=a.id) AS moderator FROM accounts a JOIN sessions s ON s.account_id=a.id WHERE s.token_hash=${hash} AND s.expires_at>${now}`);
 if(!row)return null;
 yield* touch(hash,agent,now);
 return {...row,moderator:!!row.moderator};
}
function* createSession({id,hash,old,agent,now,newAccount}){
 if(newAccount){
  // Unique email conflicts are translated without relying on vendor errors.
  const r=yield run(sql`INSERT INTO accounts(id,email,password_hash,created_at) VALUES (${id},${newAccount.email},${newAccount.passwordHash},${now}) ON CONFLICT(email) DO NOTHING`);
  if(!r.changes)throw fail(409,'Não foi possível cadastrar esta conta.');
 }
 const owner=old?(yield get(sql`SELECT account_id FROM sessions WHERE token_hash=${old}`))?.account_id:null;
 // The caller serializes auth writes. A failed replacement preserves the old
 // session because deletion and creation belong to the same transaction.
 if(old)yield run(sql`DELETE FROM sessions WHERE token_hash=${old}`);
 yield run(sql`DELETE FROM sessions WHERE account_id=${id} AND expires_at<=${now}`);
 const count=yield get(sql`SELECT count(*) AS n FROM sessions WHERE account_id=${id} AND expires_at>${now}`);
 if(count.n>=20)throw fail(409,'Limite de sessões atingido. Encerre uma sessão em um dispositivo conectado.');
 yield run(sql`INSERT INTO sessions(token_hash,account_id,expires_at) VALUES (${hash},${id},${now+7*DAY})`);
 yield run(sql`INSERT INTO session_devices(token_hash,id,label,created_at,last_seen) VALUES (${hash},${randomUUID()},${deviceLabel(agent)},${now},${now})`);
 return {oldAccount:owner??null};
}
function* list(account,hash,now){
 const missing=yield all(sql`SELECT s.token_hash FROM sessions s LEFT JOIN session_devices d ON d.token_hash=s.token_hash WHERE s.account_id=${account} AND s.expires_at>${now} AND d.id IS NULL`);
 for(const row of missing)yield run(sql`INSERT INTO session_devices(token_hash,id,label,created_at,last_seen) VALUES (${row.token_hash},${randomUUID()},'Sessão anterior',NULL,NULL) ON CONFLICT(token_hash) DO NOTHING`);
 const rows=yield all(sql`SELECT d.id,d.label,d.created_at,d.last_seen,s.expires_at,EXISTS(SELECT 1 FROM session_keys k WHERE k.session_id=d.id) AS key_registered,s.token_hash=${hash} AS current FROM sessions s JOIN session_devices d ON d.token_hash=s.token_hash WHERE s.account_id=${account} AND s.expires_at>${now} ORDER BY current DESC,coalesce(d.last_seen,0) DESC,d.id`);
 return rows.map(row=>({...row,current:!!row.current,key_registered:!!row.key_registered}));
}
function* logout(hash){
 const row=yield get(sql`SELECT account_id FROM sessions WHERE token_hash=${hash}`);
 yield run(sql`DELETE FROM sessions WHERE token_hash=${hash}`);
 return row?.account_id??null;
}
function* revoke(account,hash,id,now){
 const row=yield get(sql`SELECT s.token_hash FROM sessions s JOIN session_devices d ON d.token_hash=s.token_hash WHERE s.account_id=${account} AND d.id=${id} AND s.expires_at>${now}`);
 if(!row)throw fail(404,'Sessão não encontrada.');
 if(row.token_hash===hash)throw fail(409,'Use Sair para encerrar a sessão atual.');
 yield run(sql`DELETE FROM sessions WHERE token_hash=${row.token_hash} AND account_id=${account}`);
 return row.token_hash;
}
function* revokeOthers(account,hash){
 const rows=yield all(sql`SELECT token_hash FROM sessions WHERE account_id=${account} AND token_hash<>${hash}`);
 yield run(sql`DELETE FROM sessions WHERE account_id=${account} AND token_hash<>${hash}`);
 return rows.map(r=>r.token_hash);
}
function* liveSession(hash,now){
 return yield get(sql`SELECT account_id,expires_at FROM sessions WHERE token_hash=${hash} AND expires_at>${now}`);
}
function repository(execute){
 return {
  lookup:email=>execute(lookup(email),false),
  identity:id=>execute(identity(id),false),
  current:(hash,agent,now)=>execute(current(hash,agent,now),true),
  createSession:params=>execute(createSession(params),true),
  list:(account,hash,now)=>execute(list(account,hash,now),true),
  logout:hash=>execute(logout(hash),true),
  revoke:(account,hash,id,now)=>execute(revoke(account,hash,id,now),true),
  revokeOthers:(account,hash)=>execute(revokeOthers(account,hash),true),
  liveSession:(hash,now)=>execute(liveSession(hash,now),false)
 };
}
export function createLegacyAuthRepository(db){
 return repository((program,write)=>{
  if(!write)return driveSync(db,program);
  db.exec('BEGIN IMMEDIATE');
  try{const result=driveSync(db,program);db.exec('COMMIT');return result;}
  catch(error){db.exec('ROLLBACK');throw error;}
 });
}
export function createAsyncAuthRepository(adapter){
 return repository((program,write)=>write?adapter.transaction(tx=>driveAsync(tx,program),{authLock:true}):driveAsync(adapter,program));
}
