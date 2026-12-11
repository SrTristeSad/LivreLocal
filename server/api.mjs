import {createAsyncCommunityRepository} from './community-repository.mjs';
import {createAsyncConversationRepository} from './conversation-repository.mjs';
import {createAsyncDeviceRepository} from './device-repository.mjs';
import {createAsyncPrivateRepository} from './private-repository.mjs';
import { randomBytes, randomUUID, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import {createPresence} from './presence.mjs';
import {makeDeviceKeys} from './device-keys.mjs';
import {createSealedTransport,makeSealedApi} from './sealed-transport.mjs';
import {createLegacyAuthRepository,createAsyncAuthRepository} from './auth-repository.mjs';
import {normalizePhoto} from './photos.mjs';
import {makeCommunity} from './community.mjs';
import {makeConversations} from './conversations.mjs';
import {makePrivateSafety} from './private-safety.mjs';

import {createMessageQueue,makeMessages} from './messages.mjs';
import {createLegacyListingRepository,createAsyncListingRepository} from './listing-repository.mjs';
const derive = promisify(scrypt);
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
export function makeApi(db, {clock=Date.now, secureCookies=false,presence=createPresence({clock}),messageQueue=createMessageQueue(db,{clock}),sealedQueue=createSealedTransport(db,{clock}),adapter}={}) {
  const authRepository=adapter?createAsyncAuthRepository(adapter):createLegacyAuthRepository(db);
  const listings=adapter?createAsyncListingRepository(adapter):createLegacyListingRepository(db);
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
  async function account(req, now) {
    const token = cookieToken(req);
    if (!token) return null;
    return authRepository.current(sha(token),req.headers['user-agent'],now);
  }
  async function requireAccount(req, now) {
    const user = await account(req,now);
    if (!user) throw fail(401,'Entre na sua conta.');
    return user;
  }
  async function requireModerator(req, now) {
    const user=await requireAccount(req,now);
    if(!user.moderator) throw fail(403,'Acesso administrativo negado.');
    return user;
  }
  function setCookie(res, token, age) {
    res.setHeader('Set-Cookie','ll_session='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+age+(secureCookies?'; Secure':''));
  }
  async function session(req,res,id,now,newAccount) {
    const token=randomBytes(32).toString('hex'),hash=sha(token);
    const previous=cookieToken(req),old=previous?sha(previous):null;
    const {oldAccount}=await authRepository.createSession({id,hash,old,agent:req.headers['user-agent'],now,newAccount});
    if(old)try{await presence.remove(old,oldAccount);}catch{/* TTL bounds stale presence. */}
    setCookie(res,token,7*86400);
  }
  const community=makeCommunity(db,{clock,account,requireAccount,requireModerator,body,json,repository:adapter?createAsyncCommunityRepository(adapter):undefined});
  const conversations=makeConversations(db,{clock,presence,requireAccount,body,json,repository:adapter?createAsyncConversationRepository(adapter):undefined});
  const messages=makeMessages(messageQueue,{clock,requireAccount,body,json});
  const sealed=makeSealedApi(db,sealedQueue,{clock,requireAccount,sessionHash:req=>sha(cookieToken(req)),body,json,repository:adapter?createAsyncDeviceRepository(adapter):undefined});
  const deviceKeys=makeDeviceKeys(db,{clock,requireAccount,sessionHash:req=>sha(cookieToken(req)),body,json,repository:adapter?createAsyncDeviceRepository(adapter):undefined});
  const privateSafety=makePrivateSafety(db,{clock,requireAccount,requireModerator,body,json,queue:messageQueue,repository:adapter?createAsyncPrivateRepository(adapter):undefined});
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
            await session(req,res,id,clock(),{email,passwordHash:hash});return json(res,201,{id,email,moderator:false,display_name:null});
          }
          const user=await authRepository.lookup(email);
          const ok=await checkPassword(input.password,user?.password_hash || ('0'.repeat(32)+':'+ '0'.repeat(128)));
          if(!user || !ok) throw fail(401,'Credenciais inválidas.');
          await session(req,res,user.id,clock());return json(res,200,await authRepository.identity(user.id));
        } finally {activeAuth--;}
      }
      if(path==='/api/auth/logout' && method==='POST'){
        const token=cookieToken(req);if(token){const key=sha(token),owner=await authRepository.logout(key);try{await presence.remove(key,owner);}catch{/* TTL expires stale presence. */}}
        setCookie(res,'',0);return json(res,200,{ok:true});
      }
      if(path==='/api/me/sessions'&&method==='GET'){
        const user=await requireAccount(req,now);
        return json(res,200,{items:await authRepository.list(user.id,sha(cookieToken(req)),now)});
      }
      if(path==='/api/me/sessions/others'&&method==='DELETE'){
        const user=await requireAccount(req,now);
        const removed=await authRepository.revokeOthers(user.id,sha(cookieToken(req)));
        await Promise.allSettled(removed.map(hash=>Promise.resolve().then(()=>presence.remove(hash,user.id))));
        return json(res,200,{revoked:removed.length});
      }
      const deviceRoute=path.match(/^\/api\/me\/sessions\/([a-f0-9-]{36})$/);
      if(deviceRoute&&method==='DELETE'){
        const user=await requireAccount(req,now);
        const removed=await authRepository.revoke(user.id,sha(cookieToken(req)),deviceRoute[1],now);
        try{await presence.remove(removed,user.id);}catch{}
        return json(res,200,{ok:true});
      }
      if(path==='/api/me/presence' && method==='POST'){
        await requireAccount(req,now);
        const input=await body(req);
        if(!['available','busy','offline'].includes(input.state))throw fail(400,'Disponibilidade inválida.');
        const key=sha(cookieToken(req));
        const session=await authRepository.liveSession(key,clock());
        if(!session)throw fail(401,'Sessão expirada.');
        if(!await presence.update(key,session.account_id,input.state,session.expires_at))throw fail(503,'Presença temporariamente indisponível.');
        if(!(await authRepository.liveSession(key,clock()))){try{await presence.remove(key,session.account_id);}catch{}throw fail(401,'Sessão expirada.');}
        return json(res,200,{state:await presence.get(session.account_id)});
      }
      if(path==='/api/me' && method==='GET'){
        const user=await requireAccount(req,now);
        return json(res,200,{account:await authRepository.identity(user.id)});
      }
      if(path==='/api/me/name'&&method==='POST'){
        await requireAccount(req,now);const input=await body(req);const user=await requireAccount(req,clock());
        return json(res,200,{display_name:await authRepository.name(user.id,input.display_name)});
      }
      const safetyRoute=path.match(/^\/api\/listings\/([a-f0-9-]{36})\/(report|block)$/);
      if(safetyRoute&&method==='POST'){
        const user=await requireAccount(req,now);
        if(safetyRoute[2]==='block')return json(res,200,{id:await listings.block(user.id,safetyRoute[1],now)});
        const input=await body(req);
        const current=await requireAccount(req,clock());
        if(current.id!==user.id)throw fail(401,'Sessão alterada.');
        const result=await listings.report(user.id,safetyRoute[1],input,clock());
        return json(res,result.duplicate?200:201,result);
      }
      if(path==='/api/me/blocks'&&method==='GET'){
        const user=await requireAccount(req,now);
        return json(res,200,{items:await listings.blocks(user.id)});
      }
      const unblock=path.match(/^\/api\/me\/blocks\/([a-f0-9-]{36})$/);
      if(unblock&&method==='DELETE'){
        const user=await requireAccount(req,now);
        await listings.unblock(unblock[1],user.id);
        return json(res,200,{ok:true});
      }
      if(path==='/api/admin/reports'&&method==='GET'){
        const user=await requireModerator(req,now);
        return json(res,200,{items:await listings.reportQueue(user.id)});
      }
      const reportRoute=path.match(/^\/api\/admin\/reports\/([a-f0-9-]{36})(\/photo)?$/);
      if(reportRoute&&method==='GET'&&reportRoute[2]){
        const user=await requireModerator(req,now);
        const photo=await listings.reportPhoto(reportRoute[1],user.id);
        res.writeHead(200,{'Content-Type':'image/jpeg','Content-Length':photo.length,'Cross-Origin-Resource-Policy':'same-origin'});
        return res.end(photo);
      }
      if(reportRoute&&method==='POST'&&!reportRoute[2]){
        await requireModerator(req,now);const input=await body(req);
        const user=await requireModerator(req,clock());
        await listings.reviewReport(user.id,reportRoute[1],input.decision,clock());
        return json(res,200,{ok:true});
      }
      const photoRoute=path.match(/^\/api\/listings\/([a-f0-9-]{36})\/photo$/);
      if(photoRoute&&method==='GET'){
        const user=await account(req,now);
        const photo=await listings.photo(photoRoute[1],user,now);
        res.writeHead(200,{'Content-Type':'image/jpeg','Content-Length':photo.length,'Cross-Origin-Resource-Policy':'same-origin'});
        return res.end(photo);
      }
      if(path==='/api/admin/listings' && method==='GET'){
        await requireModerator(req,now);
        return json(res,200,{items:await listings.pendingList(now)});
      }
      const review=path.match(/^\/api\/admin\/listings\/([a-f0-9-]{36})$/);
      if(review&&method==='POST'){
        await requireModerator(req,now);const input=await body(req);const user=await requireModerator(req,clock());
        await listings.review(review[1],user.id,input.decision,clock());
        return json(res,200,{ok:true});
      }
      if(path==='/api/listings' && method==='GET'){
        const category=new URL(req.url,'http://localhost').searchParams.get('category');
        if(category&&!categories.has(category))throw fail(403,'Categoria indisponível.');
        const user=await account(req,now);
        const items=await listings.publicList(category,user?.id,now);
        return json(res,200,{items:await Promise.all(items.map(async({account_id,...item})=>({...item,presence:await presence.get(account_id),own:account_id===user?.id})))});
      }
      if(path==='/api/me/listings' && method==='GET'){
        const user=await requireAccount(req,now);
        return json(res,200,{items:await listings.ownList(user.id,now)});
      }
      if(path==='/api/listings' && method==='POST'){
        const user=await requireAccount(req,now);
        if(activeUploads>=3)throw fail(429,'Aguarde e tente novamente.');
        activeUploads++;
        try {
        const input=await body(req,3*1024*1024);
        if(!categories.has(input.category)) throw fail(403,'Categoria indisponível até a integração de segurança.');
        const title=clean(input.title,100),description=clean(input.description,1000),state=clean(input.state,2).toUpperCase(),city=clean(input.city,100);
        const hours=input.hours;
        if(!title||!description||!city||!new Set('AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ')).has(state)||![6,24,72,168].includes(hours)) throw fail(400,'Dados do anúncio inválidos.');
        const exists=await listings.active(user.id,now);
        if(exists)throw fail(409,'Já existe um anúncio ativo nesta conta.');
        const photo=input.photo===undefined||input.photo===null?null:await normalizePhoto(input.photo);
        const createdAt=clock();const currentUser=await requireAccount(req,createdAt);
        if(currentUser.id!==user.id)throw fail(401,'Sessão alterada.');
        const id=randomUUID();const expires=createdAt+hours*3600000;
        const result=await listings.create({id,user:user.id,category:input.category,title,description,state,city,now:createdAt,expires,photo});
        return json(res,201,result);
        }finally{activeUploads--;}
      }
      const match=path.match(/^\/api\/listings\/([a-f0-9-]{36})$/);
      if(match&&method==='DELETE'){
        const user=await requireAccount(req,now);
        await listings.remove(match[1],user.id);
        return json(res,200,{ok:true});
      }
      return json(res,404,{error:'Rota não encontrada.'});
    } catch(error) {
      if(!res.headersSent&&!res.destroyed)json(res,error.status||500,{error:error.status?error.message:'Erro interno.'});
    }
  };
}
