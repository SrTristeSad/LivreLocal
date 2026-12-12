// There is no database selection or fallback in the runtime.
export function requireServices(env=process.env){
 if(env.LL_DATABASE&&env.LL_DATABASE!=='postgres')throw Error('Somente PostgreSQL é permitido.');
 if(!/^postgres(?:ql)?:\/\//.test(env.DATABASE_URL||''))throw Error('Defina DATABASE_URL para o PostgreSQL.');
 if(!/^rediss?:\/\//.test(env.REDIS_URL||''))throw Error('Defina REDIS_URL para o Redis.');
}
export const postgresKeyPath=(env=process.env)=>env.LL_INSTALL_KEY_PATH||'data/postgres.install-key';

// Opt-in only. TLS terminates at a trusted local reverse proxy.
export function publicAccess(origin='',key=''){
 if(!origin&&!key)return null;
 if(typeof origin!=='string'||typeof key!=='string'||! /^[a-f0-9]{64}$/.test(key))throw Error('Configure LL_PUBLIC_ORIGIN e LL_PROXY_KEY juntos.');
 const match=/^https:\/\/([a-z0-9.-]+)\/?$/.exec(origin);
 if(!match)throw Error('LL_PUBLIC_ORIGIN deve ser um domínio HTTPS sem porta ou caminho.');
 const host=match[1],labels=host.split('.');
 if(host.length>253||labels.length<2||labels.some(label=>! /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))||!/[a-z]/.test(labels.at(-1))||labels.at(-1)==='localhost')throw Error('Domínio público inválido.');
 // Reject URL parser aliases (including numeric host spellings).
 const url=new URL('https://'+host);
 if(url.hostname!==host)throw Error('Domínio público inválido.');
 return Object.freeze({origin:url.origin,host,key});
}
