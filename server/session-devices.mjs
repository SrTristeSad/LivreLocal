import {randomUUID} from 'node:crypto';
const fail=(status,message)=>Object.assign(Error(message),{status});
const FIVE_MINUTES=300000;
export function deviceLabel(agent=''){
 const ua=String(agent).slice(0,1024);
 const browser=/Edg(?:A|iOS)?\//i.test(ua)?'Edge':/OPR\/|Opera/i.test(ua)?'Opera':/SamsungBrowser\//i.test(ua)?'Samsung Internet':/Firefox\/|FxiOS\//i.test(ua)?'Firefox':/Chrome\/|CriOS\//i.test(ua)?'Chrome':/Safari\//i.test(ua)?'Safari':'Navegador desconhecido';
 const os=/Android/i.test(ua)?'Android':/iPhone|iPad|iPod/i.test(ua)?'iOS':/Windows/i.test(ua)?'Windows':/Macintosh|Mac OS X/i.test(ua)?'macOS':/Linux/i.test(ua)?'Linux':'Sistema desconhecido';
 return browser+' · '+os;
}
export function recordSession(db,hash,agent,now){
 db.prepare('INSERT INTO session_devices(token_hash,id,label,created_at,last_seen) VALUES (?,?,?,?,?)').run(hash,randomUUID(),deviceLabel(agent),now,now);
}
export function touchSession(db,hash,agent,now){
 db.prepare('INSERT OR IGNORE INTO session_devices(token_hash,id,label,created_at,last_seen) VALUES (?,?,?,NULL,?)').run(hash,randomUUID(),deviceLabel(agent),now);
 db.prepare('UPDATE session_devices SET last_seen=? WHERE token_hash=? AND (last_seen IS NULL OR last_seen<=?)').run(now,hash,now-FIVE_MINUTES);
}
export function listSessions(db,account,hash,now){
 // Legacy sessions have no reliable creation time or device description.
 const missing=db.prepare('SELECT s.token_hash FROM sessions s LEFT JOIN session_devices d ON d.token_hash=s.token_hash WHERE s.account_id=? AND s.expires_at>? AND d.id IS NULL').all(account,now);
 for(const row of missing)db.prepare("INSERT OR IGNORE INTO session_devices(token_hash,id,label,created_at,last_seen) VALUES (?,?,'Sessão anterior',NULL,NULL)").run(row.token_hash,randomUUID());
 return db.prepare('SELECT d.id,d.label,d.created_at,d.last_seen,s.expires_at,EXISTS(SELECT 1 FROM session_keys k WHERE k.session_id=d.id) AS key_registered,s.token_hash=? AS current FROM sessions s JOIN session_devices d ON d.token_hash=s.token_hash WHERE s.account_id=? AND s.expires_at>? ORDER BY current DESC,coalesce(d.last_seen,0) DESC,d.id').all(hash,account,now).map(row=>({...row,current:!!row.current,key_registered:!!row.key_registered}));
}
export async function revokeSession(db,account,hash,id,now,presence){
 const row=db.prepare('SELECT s.token_hash FROM sessions s JOIN session_devices d ON d.token_hash=s.token_hash WHERE s.account_id=? AND d.id=? AND s.expires_at>?').get(account,id,now);
 if(!row)throw fail(404,'Sessão não encontrada.');
 if(row.token_hash===hash)throw fail(409,'Use Sair para encerrar a sessão atual.');
 db.prepare('DELETE FROM sessions WHERE token_hash=? AND account_id=?').run(row.token_hash,account);
 try{await presence.remove(row.token_hash,account);}catch{}return {ok:true};
}
export async function revokeOthers(db,account,hash,presence){
 const rows=db.prepare('SELECT token_hash FROM sessions WHERE account_id=? AND token_hash<>?').all(account,hash);
 db.prepare('DELETE FROM sessions WHERE account_id=? AND token_hash<>?').run(account,hash);
 await Promise.allSettled(rows.map(row=>Promise.resolve().then(()=>presence.remove(row.token_hash,account))));
 return {revoked:rows.length};
}
