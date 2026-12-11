import {randomBytes,randomUUID,scrypt,timingSafeEqual,createHash} from 'node:crypto';
import {promisify} from 'node:util';
import {readFileSync,writeFileSync,chmodSync,unlinkSync} from 'node:fs';
import {setDisplayName,normalizeDisplayName} from '../server/chat-identity.mjs';
import {readInstallation,createInitialModerator} from '../server/db-repositories.mjs';
const derive=promisify(scrypt),KEY=/^[a-f0-9]{64}$/;
const sha=value=>createHash('sha256').update(value).digest();
const fail=(status,message)=>Object.assign(Error(message),{status});
export function setupRequired(db){
 return !db.prepare('SELECT 1 FROM installation WHERE id=1').get()&&!db.prepare('SELECT 1 FROM accounts LIMIT 1').get();
}
export function setupKeyPath(dbPath){return dbPath+'.install-key';}
export function readOrCreateKey(path){
 try{writeFileSync(path,randomBytes(32).toString('hex')+'\n',{flag:'wx',mode:0o600});}
 catch(error){if(error.code!=='EEXIST')throw error;}
 chmodSync(path,0o600);
 const key=readFileSync(path,'utf8').trim();
 if(!KEY.test(key))throw Error('Chave de instalação inválida. Revise o arquivo privado de instalação.');
 return key;
}
function json(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));}
async function body(req){
 if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))throw fail(415,'Use JSON.');
 const chunks=[];let size=0;
 for await(const chunk of req){size+=chunk.length;if(size>4096)throw fail(413,'Dados de instalação muito grandes.');chunks.push(chunk);}
 try{const v=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!v||typeof v!=='object'||Array.isArray(v))throw Error();return v;}
 catch{throw fail(400,'Dados inválidos.');}
}
export function makeInstaller(db,{enabled=false,keyPath,key,clock=Date.now,secureCookies=false,adapter,initialRequired=false,redisEnabled=false}={}){
 let digest=null,busy=false,attempts=0,windowUntil=0;
 // Existing accounts always lock bootstrap, including databases created before this feature.
 if(enabled&&(adapter?initialRequired:setupRequired(db))){
  const secret=key??(keyPath?readOrCreateKey(keyPath):null);
  if(typeof secret!=='string'||!KEY.test(secret))throw Error('Chave de instalação indisponível.');
  digest=sha(secret);
 }
 let completed=adapter?!initialRequired:false;
 const required=async()=>{
  if(!enabled)return false;
  if(!adapter)return setupRequired(db);
  if(completed)return false;
  completed=!(await readInstallation(adapter)).required;
  return !completed;
 };
 async function handle(req,res){
  try{
   if(!enabled)throw fail(404,'Instalador desativado.');
   if(req.method==='GET')return json(res,200,{required:await required(),database:adapter?'PostgreSQL':'SQLite',redis:redisEnabled,mode:'private-test'});
   if(req.method!=='POST')throw fail(405,'Método não permitido.');
   if(!(await required())||!digest)throw fail(409,'Instalação já concluída ou indisponível.');
   if(req.headers.origin!==(secureCookies?'https://':'http://')+req.headers.host)throw fail(403,'Origem não permitida.');
   const now=clock();
   if(now>=windowUntil){attempts=0;windowUntil=now+60000;}
   if(busy||attempts>=8)throw fail(429,'Aguarde e tente novamente.');
   attempts++;busy=true;
   try{
    const input=await body(req);
    if(typeof input.key!=='string'||!KEY.test(input.key)||!timingSafeEqual(sha(input.key),digest))throw fail(403,'Chave de instalação incorreta.');
    const email=typeof input.email==='string'?input.email.trim().toLowerCase():'';
    const password=input.password,name=input.name;
    if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||typeof password!=='string'||password.length<12||password.length>128||typeof name!=='string'||!name.trim()||name.length>40)throw fail(400,'Preencha nome, e-mail válido e senha de 12 a 128 caracteres.');
    const salt=randomBytes(16).toString('hex'),hash=salt+':'+(await derive(password,salt,64)).toString('hex'),id=randomUUID();
    const normalized=normalizeDisplayName(name);
    if(!normalized)throw fail(400,'Nome inválido.');
    if(adapter){
     await createInitialModerator(adapter,{id,email,passwordHash:hash,name:normalized,now:clock()});
     completed=true;
    }else{
    db.exec('BEGIN IMMEDIATE');
    try{
     if(!setupRequired(db))throw fail(409,'Instalação já concluída.');
     const stamp=clock();
     db.prepare('INSERT INTO accounts VALUES (?,?,?,?)').run(id,email,hash,stamp);
     setDisplayName(db,id,name);
     db.prepare('INSERT INTO moderators VALUES (?)').run(id);
     db.prepare('INSERT INTO installation(id,completed_at) VALUES (1,?)').run(stamp);
     db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
    }
    digest=null;
    if(keyPath){try{unlinkSync(keyPath);}catch{/* Database marker still prevents reuse. */}}
    return json(res,201,{ok:true});
   }finally{busy=false;}
  }catch(error){if(!res.headersSent&&!res.destroyed)json(res,error.status||500,{error:error.status?error.message:'Não foi possível concluir a instalação.'});}
 }
 return {required,handle};
}
