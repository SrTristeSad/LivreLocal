import Redis from 'ioredis';
const PRESENCE_TTL=65000;
const fail=()=>Object.assign(Error('Serviço de presença temporariamente indisponível.'),{status:503});
export async function connectRedis(url){
 if(!/^rediss?:\/\//.test(url))throw Error('REDIS_URL inválida.');
 const client=new Redis(url,{lazyConnect:true,enableOfflineQueue:false,connectTimeout:3000,commandTimeout:3000,maxRetriesPerRequest:1,retryStrategy:n=>Math.min(n*250,2000)});
 client.on('error',()=>{}); // Never log a credential-bearing connection URL.
 try{await client.connect();await client.ping();return client;}
 catch{client.disconnect();throw Error('Não foi possível conectar ao Redis.');}
}
// Each account has at most two expiring sets; the score is the individual
// heartbeat deadline. No message bodies, email addresses or raw tokens.
const MUTATE=String.raw`
local now=tonumber(ARGV[1])
local deadline=tonumber(ARGV[2])
local session=ARGV[3]
local state=ARGV[4]
local ttl=tonumber(ARGV[5])
for i=1,2 do
 redis.call('ZREMRANGEBYSCORE',KEYS[i],'-inf',now)
 redis.call('ZREM',KEYS[i],session)
end
if deadline>now and state~='offline' then
 local n=redis.call('ZCARD',KEYS[1])+redis.call('ZCARD',KEYS[2])
 if n>=20 then return 0 end
 local index=1
 if state=='busy' then index=2 end
 redis.call('ZADD',KEYS[index],deadline,session)
 redis.call('PEXPIRE',KEYS[index],ttl)
end
return 1
`;
const READ=String.raw`
for i=1,2 do redis.call('ZREMRANGEBYSCORE',KEYS[i],'-inf',ARGV[1]) end
if redis.call('ZCARD',KEYS[2])>0 then return 'busy' end
if redis.call('ZCARD',KEYS[1])>0 then return 'available' end
return 'offline'
`;
export function createRedisPresence(client,{clock=Date.now,ttl=PRESENCE_TTL,prefix='livrelocal:presence:v1'}={}){
 if(!/^[a-zA-Z0-9:_-]{1,80}$/.test(prefix))throw Error('LL_REDIS_PREFIX inválido.');
 const keys=account=>[prefix+':{'+account+'}:available',prefix+':{'+account+'}:busy'];
 async function evaluate(script,account,...args){
  try{return await client.eval(script,2,...keys(account),...args);}
  catch{throw fail();}
 }
 async function update(session,account,state,sessionExpires=Infinity){
  if(!['available','busy','offline'].includes(state))throw TypeError('Invalid presence state');
  const now=clock();
  return Number(await evaluate(MUTATE,account,now,Math.min(now+ttl,sessionExpires),session,state,ttl))===1;
 }
 async function remove(session,account){
  if(account)await update(session,account,'offline');
 }
 async function get(account){return await evaluate(READ,account,clock());}
 return {update,remove,get,health:async()=>await client.ping()==='PONG',sweep(){},close(){client.disconnect();}};
}
