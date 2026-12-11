export function displayName(db,account){
 return db.prepare('SELECT display_name FROM account_names WHERE account_id=?').get(account)?.display_name||null;
}
export function approvedPhoto(db,account,now){
 return db.prepare("SELECT l.id FROM listings l JOIN listing_photos p ON p.listing_id=l.id WHERE l.account_id=? AND l.expires_at>? AND l.moderation='approved' AND l.category IN ('amizades','companhia','hobbies') ORDER BY l.created_at DESC LIMIT 1").get(account,now)?.id||null;
}
export function normalizeDisplayName(value){
 if(typeof value!=='string')throw Object.assign(Error('Nome inválido.'),{status:400});
 const name=value.normalize('NFC').trim().replace(/\s+/g,' ');
 if(name.length>40||/[\p{Cc}\p{Cf}]/u.test(name))throw Object.assign(Error('Use um apelido de até 40 caracteres, sem caracteres de controle.'),{status:400});
 return name||null;
}
export function setDisplayName(db,account,value){
 const name=normalizeDisplayName(value);
 if(!name)db.prepare('DELETE FROM account_names WHERE account_id=?').run(account);
 else db.prepare('INSERT INTO account_names VALUES (?,?) ON CONFLICT(account_id) DO UPDATE SET display_name=excluded.display_name').run(account,name);
 return name||null;
}
