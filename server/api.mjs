import { randomBytes, randomUUID, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import {createPresence} from './presence.mjs';
import {makeDeviceKeys} from './device-keys.mjs';
import {createSealedTransport,makeSealedApi} from './sealed-transport.mjs';
import {recordSession,touchSession,listSessions,revokeSession,revokeOthers} from './session-devices.mjs';
import {normalizePhoto} from './photos.mjs';
import {makeCommunity} from './community.mjs';
import {makeConversations} from './conversations.mjs';
import {makePrivateSafety} from './private-safety.mjs';
import {displayName,setDisplayName} from './chat-identity.mjs';
import {createMessageQueue,makeMessages} from './messages.mjs';
import {isBlocked,blockListing,reportListing,reviewReport} from './safety.mjs';
const derive = promisify(scrypt);
const DAY = 86400000;
const categories = new Set(['amizades', 'companhia', 'hobbies']);
const sha = value => createHash('sha256').update(value).digest('hex');
const clean = (value, max) => typeof value === 'string' && value.trim().length <= max ? value.trim() : '';
const emailOf = value => clean(value, 254).toLowerCase();
const validEmail = value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const validPassword = value => typeof value === 'string' && value.length >= 12 && value.length <= 128;
const fail = (status, message) => Object.assign(new Error(message), {status});
function json(res, status, data) {
  res.writeHead(status, {'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(data));
}
async function body(req, maxBytes=16384) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) throw fail(415, 'Use JSON.');
  let size = 0; const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw fail(413, 'Conteúdo muito grande.');
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error();
    return value;
  } catch { throw fail(400, 'JSON inválido.'); }
}
async function passwordHash(password) {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + (await derive(password, salt, 64)).toString('hex');
}
async function checkPassword(password, hash) {
  const [salt, expected] = hash.split(':');
  return timingSafeEqual(await derive(password, salt, 64), Buffer.from(expected, 'hex'));
}
function cookieToken(req) {
  return (req.headers.cookie || '').match(/(?:^|;\s*)ll_session=([a-f0-9]{64})(?:;|$)/)?.[1];
}
export function makeApi(db, {clock=Date.now, secureCookies=false,presence=createPresence({clock}),messageQueue=createMessageQueue(db,{clock}),sealedQueue=createSealedTransport(db,{clock})}={}) {
  const buckets = new Map();
  let activeAuth = 0;
  let activeUploads = 0;
  function limit(req, now) {
    const key = req.socket.remoteAddress || 'unknown';
    for (const [k,v] of buckets) if (v.until <= now) buckets.delete(k);
    if (!buckets.has(key) && buckets.size >= 10000) throw fail(429, 'Tente novamente mais tarde.');
    const bucket = buckets.get(key) || {count:0,until:now+60000};
    buckets.set(key,bucket);
    if (++bucket.count > 10) throw fail(429, 'Muitas tentativas.');
  }
  function account(req, now) {
    const token = cookieToken(req);
    if (!token) return null;
    const user=db.prepare('SELECT a.id,a.email,EXISTS(SELECT 1 FROM moderators m WHERE m.account_id=a.id) AS moderator FROM accounts a JOIN sessions s ON s.account_id=a.id WHERE s.token_hash=? AND s.expires_at>?').get(sha(token),now) || null;
    if(user)touchSession(db,sha(token),req.headers['user-agent'],now);
    return user;
  }
  function requireAccount(req, now) {
    const user = account(req,now);
    if (!user) throw fail(401,'Entre na sua conta.');
    return user;
  }
  function requireModerator(req, now) {
    const user=requireAccount(req,now);
    if(!user.moderator) throw fail(403,'Acesso administrativo negado.');
    return user;
  }
  function setCookie(res, token, age) {
    res.setHeader('Set-Cookie','ll_session='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+age+(secureCookies?'; Secure':''));
  }
  async function session(req,res,id,now) {
    const token=randomBytes(32).toString('hex'),hash=sha(token);
    const previous=cookieToken(req),old=previous?sha(previous):null;
    const oldAccount=old?db.prepare('SELECT account_id FROM sessions WHERE token_hash=?').get(old)?.account_id:null;
    db.exec('BEGIN IMMEDIATE');
    try{
      if(old)db.prepare('DELETE FROM sessions WHERE token_hash=?').run(old);
      db.prepare('DELETE FROM sessions WHERE account_id=? AND expires_at<=?').run(id,now);
      if(db.prepare('SELECT count(*) AS n FROM sessions WHERE account_id=? AND expires_at>?').get(id,now).n>=20)throw fail(409,'Limite de sessões atingido. Encerre uma sessão em um dispositivo conectado.');
      db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(hash,id,now+7*DAY);
      recordSession(db,hash,req.headers['user-agent'],now);
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
    if(old)try{await presence.remove(old,oldAccount);}catch{/* Expiry bounds stale presence; authentication is already committed. */}
    setCookie(res,token,7*86400);
  }
  const community=makeCommunity(db,{clock,account,requireAccount,requireModerator,body,json});
  const conversations=makeConversations(db,{clock,presence,requireAccount,body,json});
  const messages=makeMessages(messageQueue,{clock,requireAccount,body,json});
  const sealed=makeSealedApi(db,sealedQueue,{clock,requireAccount,sessionHash:req=>sha(cookieToken(req)),body,json});
  const deviceKeys=makeDeviceKeys(db,{clock,requireAccount,sessionHash:req=>sha(cookieToken(req)),body,json});
  const privateSafety=makePrivateSafety(db,{clock,requireAccount,requireModerator,body,json,queue:messageQueue});
  return async function api(req,res,path) {
    const method=req.method; const now=clock();
    if (!['GET','POST','DELETE'].includes(method)) return json(res,405,{error:'Método não permitido.'});
    try {
      if (method !== 'GET') {
        const origin = req.headers.origin;
        const expected = (secureCookies?'https://':'http://')+req.headers.host;
        if (origin !== expected) throw fail(403,'Origem não permitida.');
      }
      if(path==='/api/admin/private-reports'||path.startsWith('/api/admin/private-reports/')||/^\/api\/conversations\/[a-f0-9-]{36}\/(?:block|report)$/.test(path))return await privateSafety(req,res,path);
      if(path==='/api/conversations/sealed-inbox'||/^\/api\/conversations\/[a-f0-9-]{36}\/sealed(?:\/(?:consent|messages|ack|receipts))?$/.test(path))return await sealed(req,res,path);
      if(path==='/api/me/keys'||path==='/api/me/keys/challenge'||/^\/api\/conversations\/[a-f0-9-]{36}\/keys$/.test(path))return await deviceKeys(req,res,path);
      if(path==='/api/conversations/inbox'||/^\/api\/conversations\/[a-f0-9-]{36}\/activity$/.test(path)||/^\/api\/conversations\/[a-f0-9-]{36}\/messages(?:\/(?:ack|receipts))?$/.test(path))return await messages(req,res,path);
      if(path==='/api/conversations'||path.startsWith('/api/conversations/'))return await conversations(req,res,path);
      if(path.startsWith('/api/community/'))return await community(req,res,path);
      if (method==='POST' && ['/api/auth/register','/api/auth/login'].includes(path)) {
        limit(req,now);
        if (activeAuth >= 4) throw fail(429,'Tente novamente mais tarde.');
        activeAuth++;
        try {
          const input=await body(req);const email=emailOf(input.email);
          if (!validEmail(email) || !validPassword(input.password)) throw fail(400,'E-mail inválido ou senha fora do limite de 12 a 128 caracteres.');
          if (path.endsWith('/register')) {
            const hash=await passwordHash(input.password);
            const id=randomUUID();
            try {db.prepare('INSERT INTO accounts VALUES (?,?,?,?)').run(id,email,hash,now);}
            catch (error) {if(String(error.code).startsWith('ERR_SQLITE') && String(error.message).includes('UNIQUE')) throw fail(409,'Não foi possível cadastrar esta conta.');throw error;}
            await session(req,res,id,clock());return json(res,201,{id,email,moderator:false,display_name:null});
          }
          const user=db.prepare('SELECT * FROM accounts WHERE email=?').get(email);
          const ok=await checkPassword(input.password,user?.password_hash || ('0'.repeat(32)+':'+ '0'.repeat(128)));
          if(!user || !ok) throw fail(401,'Credenciais inválidas.');
          await session(req,res,user.id,clock());return json(res,200,{id:user.id,email:user.email,display_name:displayName(db,user.id),moderator:!!db.prepare('SELECT 1 FROM moderators WHERE account_id=?').get(user.id)});
        } finally {activeAuth--;}
      }
      if(path==='/api/auth/logout' && method==='POST'){
        const token=cookieToken(req);if(token){const key=sha(token),owner=db.prepare('SELECT account_id FROM sessions WHERE token_hash=?').get(key)?.account_id;db.prepare('DELETE FROM sessions WHERE token_hash=?').run(key);try{await presence.remove(key,owner);}catch{/* TTL expires stale presence. */}}
        setCookie(res,'',0);return json(res,200,{ok:true});
      }
      if(path==='/api/me/sessions'&&method==='GET'){
        const user=requireAccount(req,now);
        return json(res,200,{items:listSessions(db,user.id,sha(cookieToken(req)),now)});
      }
      if(path==='/api/me/sessions/others'&&method==='DELETE'){
        const user=requireAccount(req,now);
        return json(res,200,await revokeOthers(db,user.id,sha(cookieToken(req)),presence));
      }
      const deviceRoute=path.match(/^\/api\/me\/sessions\/([a-f0-9-]{36})$/);
      if(deviceRoute&&method==='DELETE'){
        const user=requireAccount(req,now);
        return json(res,200,await revokeSession(db,user.id,sha(cookieToken(req)),deviceRoute[1],now,presence));
      }
      if(path==='/api/me/presence' && method==='POST'){
        requireAccount(req,now);
        const input=await body(req);
        if(!['available','busy','offline'].includes(input.state))throw fail(400,'Disponibilidade inválida.');
        const key=sha(cookieToken(req));
        const session=db.prepare('SELECT account_id,expires_at FROM sessions WHERE token_hash=? AND expires_at>?').get(key,clock());
        if(!session)throw fail(401,'Sessão expirada.');
        if(!await presence.update(key,session.account_id,input.state,session.expires_at))throw fail(503,'Presença temporariamente indisponível.');
        if(!db.prepare('SELECT 1 FROM sessions WHERE token_hash=? AND expires_at>?').get(key,clock())){try{await presence.remove(key,session.account_id);}catch{}throw fail(401,'Sessão expirada.');}
        return json(res,200,{state:await presence.get(session.account_id)});
      }
      if(path==='/api/me' && method==='GET'){
        const user=requireAccount(req,now);
        return json(res,200,{account:{...user,display_name:displayName(db,user.id)}});
      }
      if(path==='/api/me/name'&&method==='POST'){
        requireAccount(req,now);const input=await body(req);const user=requireAccount(req,clock());
        return json(res,200,{display_name:setDisplayName(db,user.id,input.display_name)});
      }
      const safetyRoute=path.match(/^\/api\/listings\/([a-f0-9-]{36})\/(report|block)$/);
      if(safetyRoute&&method==='POST'){
        const user=requireAccount(req,now);
        if(safetyRoute[2]==='block')return json(res,200,{id:blockListing(db,user.id,safetyRoute[1],now)});
        const input=await body(req);
        requireAccount(req,clock());
        const result=reportListing(db,user.id,safetyRoute[1],input,clock());
        return json(res,result.duplicate?200:201,result);
      }
      if(path==='/api/me/blocks'&&method==='GET'){
        const user=requireAccount(req,now);
        return json(res,200,{items:db.prepare('SELECT id,created_at FROM blocks WHERE owner_id=? ORDER BY created_at DESC').all(user.id)});
      }
      const unblock=path.match(/^\/api\/me\/blocks\/([a-f0-9-]{36})$/);
      if(unblock&&method==='DELETE'){
        const user=requireAccount(req,now);
        if(!db.prepare('DELETE FROM blocks WHERE id=? AND owner_id=?').run(unblock[1],user.id).changes)throw fail(404,'Bloqueio não encontrado.');
        return json(res,200,{ok:true});
      }
      if(path==='/api/admin/reports'&&method==='GET'){
        const user=requireModerator(req,now);
        const items=db.prepare("SELECT id,reason,detail,snapshot,created_at,EXISTS(SELECT 1 FROM report_photos p WHERE p.report_id=listing_reports.id) AS has_photo FROM listing_reports WHERE status='pending' AND reporter_id<>? AND target_id<>? ORDER BY CASE WHEN reason IN ('minor','nonconsensual') THEN 0 ELSE 1 END,created_at LIMIT 100").all(user.id,user.id);
        return json(res,200,{items:items.map(item=>({...item,snapshot:JSON.parse(item.snapshot)}))});
      }
      const reportRoute=path.match(/^\/api\/admin\/reports\/([a-f0-9-]{36})(\/photo)?$/);
      if(reportRoute&&method==='GET'&&reportRoute[2]){
        const user=requireModerator(req,now);
        const photo=db.prepare("SELECT p.jpeg FROM report_photos p JOIN listing_reports r ON r.id=p.report_id WHERE r.id=? AND r.status='pending' AND r.reporter_id<>? AND r.target_id<>?").get(reportRoute[1],user.id,user.id);
        if(!photo)throw fail(404,'Evidência não encontrada.');
        res.writeHead(200,{'Content-Type':'image/jpeg','Content-Length':photo.jpeg.length,'Cross-Origin-Resource-Policy':'same-origin'});
        return res.end(photo.jpeg);
      }
      if(reportRoute&&method==='POST'&&!reportRoute[2]){
        requireModerator(req,now);const input=await body(req);
        const user=requireModerator(req,clock());
        reviewReport(db,user.id,reportRoute[1],input.decision,clock());
        return json(res,200,{ok:true});
      }
      const photoRoute=path.match(/^\/api\/listings\/([a-f0-9-]{36})\/photo$/);
      if(photoRoute&&method==='GET'){
        const user=account(req,now);
        const photo=db.prepare("SELECT p.jpeg,l.account_id,l.moderation,l.category FROM listing_photos p JOIN listings l ON l.id=p.listing_id WHERE l.id=? AND l.expires_at>? AND l.category IN ('amizades','companhia','hobbies')").get(photoRoute[1],now);
        if(!photo||isBlocked(db,user?.id,photo.account_id)||!(photo.moderation==='approved'||user?.id===photo.account_id||(user?.moderator&&photo.moderation==='pending')))throw fail(404,'Foto não encontrada.');
        res.writeHead(200,{'Content-Type':'image/jpeg','Content-Length':photo.jpeg.length,'Cross-Origin-Resource-Policy':'same-origin'});
        return res.end(photo.jpeg);
      }
      if(path==='/api/admin/listings' && method==='GET'){
        requireModerator(req,now);
        const items=db.prepare("SELECT id,category,title,description,state,city,created_at,expires_at,moderation,EXISTS(SELECT 1 FROM listing_photos p WHERE p.listing_id=listings.id) AS has_photo FROM listings WHERE expires_at>? AND moderation='pending' ORDER BY created_at,id LIMIT 100").all(now);
        return json(res,200,{items});
      }
      const review=path.match(/^\/api\/admin\/listings\/([a-f0-9-]{36})$/);
      if(review&&method==='POST'){
        requireModerator(req,now);const input=await body(req);const user=requireModerator(req,clock());
        if(!['approved','rejected'].includes(input.decision))throw fail(400,'Decisão inválida.');
        db.exec('BEGIN IMMEDIATE');
        try {
          const result=db.prepare("UPDATE listings SET moderation=? WHERE id=? AND expires_at>? AND moderation='pending' AND account_id<>? AND category IN ('amizades','companhia','hobbies')").run(input.decision,review[1],clock(),user.id);
          if(!result.changes)throw fail(409,'Anúncio indisponível, próprio ou já revisado.');
          db.prepare('INSERT INTO moderation_events(listing_id,moderator_id,decision,created_at) VALUES (?,?,?,?)').run(review[1],user.id,input.decision,clock());
          db.exec('COMMIT');
        }catch(error){db.exec('ROLLBACK');throw error;}
        return json(res,200,{ok:true});
      }
      if(path==='/api/listings' && method==='GET'){
        const category=new URL(req.url,'http://localhost').searchParams.get('category');
        if(category&&!categories.has(category))throw fail(403,'Categoria indisponível.');
        const sql="SELECT id,account_id,category,title,description,state,city,created_at,expires_at,EXISTS(SELECT 1 FROM listing_photos p WHERE p.listing_id=listings.id) AS has_photo FROM listings WHERE expires_at>? AND moderation='approved' AND category IN ('amizades','companhia','hobbies')";
        const user=account(req,now);
        const filters=[];const args=[now];
        if(category){filters.push('category=?');args.push(category);}
        if(user){filters.push('NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.owner_id=? AND b.target_id=listings.account_id) OR (b.target_id=? AND b.owner_id=listings.account_id))');args.push(user.id,user.id);}
        const items=db.prepare(sql+(filters.length?' AND '+filters.join(' AND '):'')+" ORDER BY created_at DESC LIMIT 100").all(...args);
        return json(res,200,{items:await Promise.all(items.map(async({account_id,...item})=>({...item,presence:await presence.get(account_id),own:account_id===user?.id})))});
      }
      if(path==='/api/me/listings' && method==='GET'){
        const user=requireAccount(req,now);
        return json(res,200,{items:db.prepare('SELECT id,category,title,description,state,city,created_at,expires_at,moderation,EXISTS(SELECT 1 FROM listing_photos p WHERE p.listing_id=listings.id) AS has_photo FROM listings WHERE account_id=? AND expires_at>? ORDER BY created_at DESC').all(user.id,now)});
      }
      if(path==='/api/listings' && method==='POST'){
        const user=requireAccount(req,now);
        if(activeUploads>=3)throw fail(429,'Aguarde e tente novamente.');
        activeUploads++;
        try {
        const input=await body(req,3*1024*1024);
        if(!categories.has(input.category)) throw fail(403,'Categoria indisponível até a integração de segurança.');
        const title=clean(input.title,100),description=clean(input.description,1000),state=clean(input.state,2).toUpperCase(),city=clean(input.city,100);
        const hours=input.hours;
        if(!title||!description||!city||!new Set('AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ')).has(state)||![6,24,72,168].includes(hours)) throw fail(400,'Dados do anúncio inválidos.');
        const exists=db.prepare('SELECT id FROM listings WHERE account_id=? AND expires_at>?').get(user.id,now);
        if(exists)throw fail(409,'Já existe um anúncio ativo nesta conta.');
        const photo=input.photo===undefined||input.photo===null?null:await normalizePhoto(input.photo);
        const createdAt=clock();const currentUser=requireAccount(req,createdAt);
        if(currentUser.id!==user.id)throw fail(401,'Sessão alterada.');
        const id=randomUUID();const expires=createdAt+hours*3600000;
        db.exec('BEGIN IMMEDIATE');
        try{
          if(db.prepare('SELECT id FROM listings WHERE account_id=? AND expires_at>?').get(user.id,createdAt))throw fail(409,'Já existe um anúncio ativo nesta conta.');
          db.prepare('INSERT INTO listings(id,account_id,category,title,description,state,city,created_at,expires_at) VALUES (?,?,?,?,?,?,?,?,?)').run(id,user.id,input.category,title,description,state,city,createdAt,expires);
          if(photo)db.prepare('INSERT INTO listing_photos VALUES (?,?)').run(id,photo);
          db.exec('COMMIT');
        }catch(error){db.exec('ROLLBACK');throw error;}
        return json(res,201,{id,expires_at:expires,moderation:'pending',has_photo:!!photo});
        }finally{activeUploads--;}
      }
      const match=path.match(/^\/api\/listings\/([a-f0-9-]{36})$/);
      if(match&&method==='DELETE'){
        const user=requireAccount(req,now);
        const result=db.prepare('DELETE FROM listings WHERE id=? AND account_id=?').run(match[1],user.id);
        if(!result.changes)throw fail(404,'Anúncio não encontrado.');
        return json(res,200,{ok:true});
      }
      return json(res,404,{error:'Rota não encontrada.'});
    } catch(error) {
      if(!res.headersSent&&!res.destroyed)json(res,error.status||500,{error:error.status?error.message:'Erro interno.'});
    }
  };
}
