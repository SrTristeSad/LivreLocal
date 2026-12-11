import {createHash} from 'node:crypto';
// Fixed windows expire in Redis. Never extend a ban when a request is denied.
// Check all counters before incrementing them, atomically.
const TAKE=String.raw`
for i=1,#KEYS do
 local n=tonumber(redis.call('GET',KEYS[i]) or '0')
 if n>=tonumber(ARGV[i]) then return 0 end
end
for i=1,#KEYS do
 local n=redis.call('INCR',KEYS[i])
 if n==1 then redis.call('PEXPIRE',KEYS[i],ARGV[#KEYS+1]) end
end
return 1
`;
export function createAuthLimit(client,{prefix='livrelocal:presence:v1',windowMs=60000,perAddress=10,global=60}={}){
 if(!/^[a-zA-Z0-9:_-]{1,80}$/.test(prefix))throw Error('Prefixo inválido.');
 if(![windowMs,perAddress,global].every(n=>Number.isSafeInteger(n)&&n>0))throw Error('Limite inválido.');
 // Same hash tag allows the atomic operation in a Redis cluster.
 const root=prefix+':{auth-limit}:';
 return async function take(address){
  const hash=createHash('sha256').update(String(address||'unknown')).digest('hex');
  let result;
  try{result=await client.eval(TAKE,2,root+'all',root+'ip:'+hash,global,perAddress,windowMs);}
  catch{throw Object.assign(Error('Autenticação temporariamente indisponível.'),{status:503});}
  if(Number(result)!==1)throw Object.assign(Error('Muitas tentativas. Tente novamente em instantes.'),{status:429});
 };
}
