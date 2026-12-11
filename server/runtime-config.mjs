// There is no database selection or fallback in the runtime.
export function requireServices(env=process.env){
 if(env.LL_DATABASE&&env.LL_DATABASE!=='postgres')throw Error('Somente PostgreSQL é permitido.');
 if(!/^postgres(?:ql)?:\/\//.test(env.DATABASE_URL||''))throw Error('Defina DATABASE_URL para o PostgreSQL.');
 if(!/^rediss?:\/\//.test(env.REDIS_URL||''))throw Error('Defina REDIS_URL para o Redis.');
}
export const postgresKeyPath=(env=process.env)=>env.LL_INSTALL_KEY_PATH||'data/postgres.install-key';
