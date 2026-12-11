import {randomUUID} from 'node:crypto';
import {isBlocked,publicListing} from './safety.mjs';
import {displayName,approvedPhoto} from './chat-identity.mjs';
const DAY=86400000;
const fail=(status,message)=>Object.assign(new Error(message),{status});
function participant(db,id,user,now){
 const row=db.prepare('SELECT * FROM conversations WHERE id=? AND expires_at>? AND (sender_id=? OR recipient_id=?)').get(id,now,user,user);
 if(!row)throw fail(404,'Conversa indisponível.');
 return row;
}
function dto(db,row,user,now){
 const outgoing=row.sender_id===user,peer=outgoing?row.recipient_id:row.sender_id;
 const open=['pending','accepted'].includes(row.status);
 const photo=open?approvedPhoto(db,peer,now):null,selfPhoto=open?approvedPhoto(db,user,now):null;
 return {id:row.id,direction:outgoing?'outgoing':'incoming',
  label:displayName(db,peer)||(outgoing?row.listing_title:row.sender_label),
  self_label:displayName(db,user)||'Você',
  avatar_url:photo?'/api/conversations/'+row.id+'/avatar/peer?v='+photo:null,
  self_avatar_url:selfPhoto?'/api/conversations/'+row.id+'/avatar/self?v='+selfPhoto:null,
  context:row.listing_title,status:row.status,created_at:row.created_at,expires_at:row.expires_at};
}
export function makeConversations(db,{clock,presence,requireAccount,body,json}){
 return async function conversations(req,res,path){
  const now=clock(),method=req.method,user=requireAccount(req,now).id;
  if(path==='/api/conversations'&&method==='GET'){
   const rows=db.prepare('SELECT * FROM conversations WHERE expires_at>? AND (sender_id=? OR recipient_id=?) ORDER BY created_at DESC LIMIT 100').all(now,user,user);
   return json(res,200,{items:rows.filter(row=>!isBlocked(db,row.sender_id,row.recipient_id)).map(row=>dto(db,row,user,now))});
  }
  if(path==='/api/conversations'&&method==='POST'){
   const input=await body(req),stamp=clock();
   const current=requireAccount(req,stamp).id;
   if(current!==user)throw fail(401,'Sessão alterada.');
   if(typeof input.listing_id!=='string'||! /^[a-f0-9-]{36}$/.test(input.listing_id))throw fail(400,'Anúncio inválido.');
   const listing=publicListing(db,input.listing_id,stamp);
   if(!listing||listing.account_id===user||isBlocked(db,user,listing.account_id))throw fail(404,'Anúncio indisponível.');
   const target=listing.account_id;
   const previous=db.prepare("SELECT * FROM conversations WHERE expires_at>? AND ((sender_id=? AND recipient_id=?) OR (sender_id=? AND recipient_id=?)) ORDER BY created_at DESC LIMIT 1").get(stamp,user,target,target,user);
   if(previous){
    if(['pending','accepted'].includes(previous.status))return json(res,200,dto(db,previous,user,stamp));
    throw fail(409,'Não é possível solicitar outra conversa neste momento.');
   }
   if(await presence.get(target)==='busy')throw fail(409,'Esta pessoa não deseja receber novas conversas.');
   if(db.prepare('SELECT count(*) AS n FROM conversations WHERE sender_id=? AND created_at>?').get(user,stamp-DAY).n>=10)throw fail(429,'Limite diário de solicitações atingido.');
   if(db.prepare("SELECT count(*) AS n FROM conversations WHERE recipient_id=? AND status='pending' AND expires_at>?").get(target,stamp).n>=30)throw fail(429,'Destinatário temporariamente indisponível.');
   const own=db.prepare("SELECT title FROM listings WHERE account_id=? AND moderation='approved' AND expires_at>? AND category IN ('amizades','companhia','hobbies') ORDER BY created_at DESC LIMIT 1").get(user,stamp);
   const id=randomUUID(),label=own?.title||'Pessoa interessada';
   db.prepare('INSERT INTO conversations(id,sender_id,recipient_id,listing_id,listing_title,sender_label,created_at,expires_at) VALUES (?,?,?,?,?,?,?,?)').run(id,user,target,listing.id,listing.title,label,stamp,stamp+DAY);
   return json(res,201,dto(db,participant(db,id,user,stamp),user,stamp));
  }
  const avatar=path.match(/^\/api\/conversations\/([a-f0-9-]{36})\/avatar\/(peer|self)$/);
  if(avatar&&method==='GET'){
   const row=participant(db,avatar[1],user,now);
   if(!['pending','accepted'].includes(row.status)||isBlocked(db,row.sender_id,row.recipient_id))throw fail(404,'Foto indisponível.');
   const peer=row.sender_id===user?row.recipient_id:row.sender_id;
   const listing=approvedPhoto(db,avatar[2]==='self'?user:peer,now);
   const photo=listing&&db.prepare('SELECT jpeg FROM listing_photos WHERE listing_id=?').get(listing);
   if(!photo)throw fail(404,'Foto indisponível.');
   res.writeHead(200,{'Content-Type':'image/jpeg','Content-Length':photo.jpeg.length,'Cross-Origin-Resource-Policy':'same-origin'});
   return res.end(photo.jpeg);
  }
  const match=path.match(/^\/api\/conversations\/([a-f0-9-]{36})$/);
  if(!match)throw fail(404,'Rota não encontrada.');
  if(method==='GET'){
   const row=participant(db,match[1],user,now);
   if(isBlocked(db,row.sender_id,row.recipient_id))throw fail(404,'Conversa indisponível.');
   return json(res,200,dto(db,row,user,now));
  }
  if(method==='POST'){
   const input=await body(req),stamp=clock();
   if(requireAccount(req,stamp).id!==user)throw fail(401,'Sessão alterada.');
   const row=participant(db,match[1],user,stamp);
   if(isBlocked(db,row.sender_id,row.recipient_id))throw fail(404,'Conversa indisponível.');
   let next,expiry=row.expires_at;
   if(input.action==='accept'&&row.status==='pending'&&row.recipient_id===user){next='accepted';expiry=stamp+7*DAY;}
   else if(input.action==='decline'&&row.status==='pending'&&row.recipient_id===user){next='declined';expiry=stamp+DAY;}
   else if(input.action==='close'&&['pending','accepted'].includes(row.status)){next='closed';expiry=stamp+DAY;}
   else throw fail(409,'Ação indisponível.');
   db.prepare('UPDATE conversations SET status=?,expires_at=? WHERE id=?').run(next,expiry,row.id);
   return json(res,200,dto(db,participant(db,row.id,user,stamp),user,stamp));
  }
  throw fail(405,'Método não permitido.');
 };
}
