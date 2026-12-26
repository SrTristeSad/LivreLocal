import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {createPostgresAdapter,sql} from './db-adapter.mjs';
import {requestAccess,privateOnly,requestPath,securityHeaders} from './http-security.mjs';
import {createReadiness} from './readiness.mjs';
import {createAuthLimit} from './auth-limit.mjs';
import {requestBudget,validateBodyHeaders,createRequestGate,closeUnreadRequest} from './request-budget.mjs';
import {connectPostgres,preparePostgres} from './postgres.mjs';
import {readInstallation,sweepExpiredAsync} from './db-repositories.mjs';
import {createAsyncConversationRepository} from './conversation-repository.mjs';
import {createAsyncDeviceRepository} from './device-repository.mjs';
import {requireServices,postgresKeyPath,publicAccess} from './runtime-config.mjs';
import {categories} from '../shared/categories.mjs';
import {makeInstaller} from './setup.mjs';
import {makeApi} from './api.mjs';
import {connectRedis,createRedisPresence} from './redis-presence.mjs';
import {createMessageQueue} from './messages.mjs';
import {createSealedTransport} from './sealed-transport.mjs';
const assets = {'/':'index.html','/install':'install.html','/install.js':'install.js','/app.js':'app.js','/chat-storage.js':'chat-storage.js','/stickers.js':'stickers.js','/voice.js':'voice.js','/device-keys.js':'device-keys.js','/key-protocol.js':'key-protocol.js','/message-crypto.js':'message-crypto.js','/peer-trust.js':'peer-trust.js','/sealed-storage.js':'sealed-storage.js','/sealed-content.js':'sealed-content.js','/voice-worklet.js':'voice-worklet.js','/style.css':'style.css','/image-policy.js':'../shared/image-policy.mjs'};
const types = {'/':'text/html; charset=utf-8','/install':'text/html; charset=utf-8','/install.js':'text/javascript; charset=utf-8','/app.js':'text/javascript; charset=utf-8','/chat-storage.js':'text/javascript; charset=utf-8','/stickers.js':'text/javascript; charset=utf-8','/voice.js':'text/javascript; charset=utf-8','/device-keys.js':'text/javascript; charset=utf-8','/key-protocol.js':'text/javascript; charset=utf-8','/message-crypto.js':'text/javascript; charset=utf-8','/peer-trust.js':'text/javascript; charset=utf-8','/sealed-storage.js':'text/javascript; charset=utf-8','/sealed-content.js':'text/javascript; charset=utf-8','/voice-worklet.js':'text/javascript; charset=utf-8','/style.css':'text/css; charset=utf-8','/image-policy.js':'text/javascript; charset=utf-8'};
// Internal HTTP server: no alternate database or presence backend.
function makeServer({clock,webSetup,installKey,presence,adapter,initialRequired,installKeyFile,authLimit,imageNoticeLimit,publicConfig}){
 if(adapter?.dialect!=='postgres'||!presence)throw Error('PostgreSQL e Redis obrigatórios.');
 const messageQueue=createMessageQueue(null,{clock,repository:createAsyncConversationRepository(adapter)});
 const sealedQueue=createSealedTransport(null,{clock,repository:createAsyncDeviceRepository(adapter)});
 const api=makeApi(null,{clock,presence,messageQueue,sealedQueue,adapter,authLimit,imageNoticeLimit});
 const installer=makeInstaller({enabled:webSetup,clock,key:installKey,adapter,initialRequired,keyPath:installKeyFile});
 const ready=createReadiness({postgres:async()=> (await adapter.get(sql`SELECT 1 AS ok`))?.ok===1,redis:()=>presence.health()});
 const acquire=createRequestGate();
 const server=createServer({maxHeaderSize:8192,headersTimeout:10000,requestTimeout:15000,keepAliveTimeout:5000,connectionsCheckingInterval:1000},async(req,res)=>{
  const access=requestAccess(req,publicConfig);
  securityHeaders(res,access?.secure);
  if(!access){res.writeHead(421,{'Content-Type':'text/plain; charset=utf-8','Connection':'close'});return res.end('Endereço não permitido.');}
  req.llAccess=access;
  const path=requestPath(req.url);
  if(path===null){res.writeHead(400,{'Content-Type':'text/plain; charset=utf-8'});return res.end('Requisição inválida.');}
  if(access.public&&privateOnly(path)){res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8','Connection':'close'});return res.end('Não encontrado');}
  const limit=requestBudget(req.method,path);
  try{validateBodyHeaders(req,limit);}catch(error){
   res.writeHead(error.status||400,{'Content-Type':'application/json; charset=utf-8','Connection':'close'});
   return res.end(JSON.stringify({error:error.message}));
  }
  // Heavy response reads also reserve a large-request slot.
  const heavy=limit>16384||req.method==='GET'&&(/\/conversations\/[a-f0-9-]{36}\/(?:sealed\/)?messages$/.test(path)||/\/(?:photo|evidence|avatar\/(?:peer|self))$/.test(path));
  const release=acquire(res,heavy);
  if(!release){
   res.writeHead(503,{'Content-Type':'application/json; charset=utf-8','Retry-After':'1','Connection':'close'});
   return res.end(JSON.stringify({error:'Servidor temporariamente ocupado.'}));
  }
  try{
  if(path==='/api/install')return await installer.handle(req,res);
  if(path!=='/api/health'&&await installer.required()){
   if(access.public){res.writeHead(503,{'Content-Type':'text/plain; charset=utf-8','Connection':'close','Retry-After':'60'});return res.end('Serviço temporariamente indisponível.');}
   else if(path.startsWith('/api/')){res.writeHead(503,{'Content-Type':'application/json; charset=utf-8'});return res.end(JSON.stringify({error:'Conclua a instalação primeiro.'}));}
   else if(path==='/'){res.writeHead(302,{Location:'/install'});return res.end();}
   else if(!['/install','/install.js','/style.css'].includes(path)){res.writeHead(404);return res.end('Não encontrado');}
  }
  if(path.startsWith('/api/')&&!['/api/health','/api/categories'].includes(path))return await api(req,res,path);
  if(req.method!=='GET'){res.writeHead(405,{Allow:'GET'});return res.end();}
  if(path==='/api/health'){
   const healthy=await ready();
   res.writeHead(healthy?200:503,{'Content-Type':'application/json; charset=utf-8'});
   return res.end(JSON.stringify(healthy?{status:'ok',mode:'prototype',database:'postgres',redis:true}:{status:'unavailable'}));
  }
  if(path==='/api/categories'){
   res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'});
   return res.end(JSON.stringify(categories));
  }
  if(!Object.hasOwn(assets,path)){res.writeHead(404);return res.end('Não encontrado');}
  try{
   const body=await readFile(new URL('../web/'+assets[path],import.meta.url));
   res.writeHead(200,{'Content-Type':types[path]});res.end(body);
  }catch{res.writeHead(500);res.end('Erro interno');}
  }catch{if(!res.headersSent&&!res.destroyed){closeUnreadRequest(res);res.writeHead(503,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify({error:'Serviço temporariamente indisponível.'}));}}
  finally{release();}
 });
 server.maxConnections=256;
 server.maxRequestsPerSocket=1000;
 let maintenance=null;
 const timer=setInterval(()=>{
  if(maintenance)return;
  maintenance=(async()=>{await sweepExpiredAsync(adapter,clock());await presence.sweep();await messageQueue.sweep();await sealedQueue.sweep();})().catch(()=>console.error('Falha na manutenção do banco.')).finally(()=>{maintenance=null;});
 },60000);
 timer.unref();
 server.once('close',()=>{clearInterval(timer);presence.close?.();});
 // PostgreSQL pool ownership belongs to makePostgresServer's caller.
 return server;
}
export async function makePostgresServer({databaseURL,redisURL,redisPrefix,webSetup=true,installKey,installKeyFile=postgresKeyPath(),clock=Date.now,publicOrigin='',proxyKey=''}={}){
 const publicConfig=publicAccess(publicOrigin,proxyKey);
 if(!databaseURL||!redisURL)throw Error('PostgreSQL e Redis obrigatórios.');
 if(publicConfig&&!webSetup)throw Error('Instalação deve ser habilitada no modo de domínio.');
 const client=await connectPostgres(databaseURL);
 try{await preparePostgres(client);}finally{await client.end();}
 const adapter=createPostgresAdapter(databaseURL);
 let presence,redisClient;
 try{
  await sweepExpiredAsync(adapter,clock());
  const initialRequired=webSetup&&(await readInstallation(adapter)).required;
  if(initialRequired&&!installKey)mkdirSync(dirname(installKeyFile),{recursive:true,mode:0o700});
  if(!redisURL)throw Error('Defina REDIS_URL para a instalação PostgreSQL.');
  redisClient=await connectRedis(redisURL);
  presence=createRedisPresence(redisClient,{prefix:redisPrefix||'livrelocal:presence:v1',clock});
  const server=makeServer({adapter,initialRequired,installKey,installKeyFile:installKey?undefined:installKeyFile,webSetup,clock,publicConfig,presence,authLimit:createAuthLimit(redisClient,{prefix:redisPrefix||'livrelocal:presence:v1'}),imageNoticeLimit:createAuthLimit(redisClient,{prefix:'ll:notice:'+createHash('sha256').update(redisPrefix||'livrelocal:presence:v1').digest('hex'),perAddress:10,global:60})});
  let closed=false;
  const closeDatabase=async()=>{if(!closed){closed=true;await adapter.close();}};
  server.once('close',()=>{closeDatabase().catch(()=>{});});
  return server;
 }catch(error){redisClient?.disconnect();await adapter.close();throw error;}
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const host=process.env.HOST||'127.0.0.1',port=Number(process.env.PORT||process.env.LL_DEFAULT_PORT||3000);
 if(!Number.isInteger(port)||port<1||port>65535)throw Error('PORT inválida.');
 if(!['127.0.0.1','::1'].includes(host))throw Error('HOST deve ser uma interface local.');
 let server;
 try{
  requireServices();
  server=await makePostgresServer({databaseURL:process.env.DATABASE_URL,redisURL:process.env.REDIS_URL,redisPrefix:process.env.LL_REDIS_PREFIX,publicOrigin:process.env.LL_PUBLIC_ORIGIN,proxyKey:process.env.LL_PROXY_KEY});
 }catch{console.error('Falha ao iniciar o banco ou Redis. Verifique os serviços e a configuração privada.');process.exit(1);}
 server.listen(port,host,()=>console.log('LivreLocal: porta '+port+' (escuta '+host+')'));
 for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{server.close();server.closeIdleConnections();});
}
