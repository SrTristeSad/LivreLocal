import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {categories} from '../shared/categories.mjs';
import {openStore} from './store.mjs';
import {makeInstaller,setupKeyPath} from './setup.mjs';
import {makeApi} from './api.mjs';
import {sweepExpired} from './maintenance.mjs';
import {createPresence} from './presence.mjs';
import {connectRedis,createRedisPresence} from './redis-presence.mjs';
import {createMessageQueue} from './messages.mjs';
import {createSealedTransport} from './sealed-transport.mjs';
const assets = {'/':'index.html','/install':'install.html','/install.js':'install.js','/app.js':'app.js','/chat-storage.js':'chat-storage.js','/stickers.js':'stickers.js','/voice.js':'voice.js','/device-keys.js':'device-keys.js','/key-protocol.js':'key-protocol.js','/message-crypto.js':'message-crypto.js','/peer-trust.js':'peer-trust.js','/sealed-storage.js':'sealed-storage.js','/sealed-content.js':'sealed-content.js','/voice-worklet.js':'voice-worklet.js','/style.css':'style.css'};
const types = {'/':'text/html; charset=utf-8','/install':'text/html; charset=utf-8','/install.js':'text/javascript; charset=utf-8','/app.js':'text/javascript; charset=utf-8','/chat-storage.js':'text/javascript; charset=utf-8','/stickers.js':'text/javascript; charset=utf-8','/voice.js':'text/javascript; charset=utf-8','/device-keys.js':'text/javascript; charset=utf-8','/key-protocol.js':'text/javascript; charset=utf-8','/message-crypto.js':'text/javascript; charset=utf-8','/peer-trust.js':'text/javascript; charset=utf-8','/sealed-storage.js':'text/javascript; charset=utf-8','/sealed-content.js':'text/javascript; charset=utf-8','/voice-worklet.js':'text/javascript; charset=utf-8','/style.css':'text/css; charset=utf-8'};
export function makeServer({dbPath=':memory:',clock=Date.now,secureCookies=false,webSetup=false,installKey,presence:createPresenceOverride}={}){
 const db=openStore(dbPath);sweepExpired(db,clock());const presence=createPresenceOverride||createPresence({clock});const messageQueue=createMessageQueue(db,{clock});const sealedQueue=createSealedTransport(db,{clock});const api=makeApi(db,{clock,secureCookies,presence,messageQueue,sealedQueue});
 const installer=makeInstaller(db,{enabled:webSetup,clock,secureCookies,key:installKey,keyPath:webSetup&&dbPath!==':memory:'?setupKeyPath(dbPath):undefined});
 const server=createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data: blob:; media-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'");
  res.setHeader('Cache-Control','no-store');
  const path=(req.url||'/').split('?')[0];
  if(path==='/api/install')return installer.handle(req,res);
  if(installer.required()){
   if(path==='/api/health'){} // Health checks indicate process readiness, not completed setup.
   else if(path.startsWith('/api/')){res.writeHead(503,{'Content-Type':'application/json; charset=utf-8'});return res.end(JSON.stringify({error:'Conclua a instalação primeiro.'}));}
   else if(path==='/'){res.writeHead(302,{Location:'/install'});return res.end();}
   else if(!['/install','/install.js','/style.css'].includes(path)){res.writeHead(404);return res.end('Não encontrado');}
  }
  if(path.startsWith('/api/')&&!['/api/health','/api/categories'].includes(path))return api(req,res,path);
  if(req.method!=='GET'){res.writeHead(405,{Allow:'GET'});return res.end();}
  if(path==='/api/health'||path==='/api/categories'){
   res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'});
   return res.end(JSON.stringify(path==='/api/health'?{status:'ok',mode:'prototype'}:categories));
  }
  if(!Object.hasOwn(assets,path)){res.writeHead(404);return res.end('Não encontrado');}
  try{
   const body=await readFile(new URL('../web/'+assets[path],import.meta.url));
   res.writeHead(200,{'Content-Type':types[path]});res.end(body);
  }catch{res.writeHead(500);res.end('Erro interno');}
 });
 server.requestTimeout=15000;
 const timer=setInterval(()=>{try{sweepExpired(db,clock());presence.sweep();messageQueue.sweep();sealedQueue.sweep();}catch{console.error('Falha na manutenção do banco.');}},60000);
 timer.unref();server.once('close',()=>{clearInterval(timer);presence.close?.();db.close();});
 return server;
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const host=process.env.HOST||'127.0.0.1',port=Number(process.env.PORT||3000);
 if(!Number.isInteger(port)||port<1||port>65535)throw Error('PORT inválida.');
 if(!['127.0.0.1','0.0.0.0','::1'].includes(host))throw Error('HOST inválido.');
 const presence=process.env.REDIS_URL?createRedisPresence(await connectRedis(process.env.REDIS_URL),{prefix:process.env.LL_REDIS_PREFIX||'livrelocal:presence:v1'}):undefined;
 const server=makeServer({dbPath:process.env.DB_PATH||'data/livrelocal.sqlite',webSetup:true,presence});
 server.listen(port,host,()=>console.log('LivreLocal: porta '+port+' (escuta '+host+')'));
 for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{server.close();server.closeIdleConnections();});
}
