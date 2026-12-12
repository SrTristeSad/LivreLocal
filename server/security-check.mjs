import {connectPostgres} from './postgres.mjs';
import {connectRedis} from './redis-presence.mjs';
import {publicAccess,requireServices} from './runtime-config.mjs';
let pg,redis;
try{
 requireServices();
 const config=publicAccess(process.env.LL_PUBLIC_ORIGIN,process.env.LL_PROXY_KEY);
 pg=await connectPostgres(process.env.DATABASE_URL);
 const {rows:[role]}=await pg.query("SELECT rolsuper,rolcreaterole,rolcreatedb,rolreplication,rolbypassrls FROM pg_roles WHERE rolname=current_user");
 const excess=Object.entries(role).filter(([,value])=>value).map(([name])=>name);
 let warnings=0;
 const warn=message=>{warnings++;console.log('ATENÇÃO: '+message);};
 if(excess.length)warn('Usuário PostgreSQL com privilégios excessivos: '+excess.join(', '));
 else console.log('PostgreSQL: usuário sem privilégios globais excessivos.');
 const pgURL=new URL(process.env.DATABASE_URL),redisURL=new URL(process.env.REDIS_URL);
 for(const [label,url] of [['PostgreSQL',pgURL],['Redis',redisURL]]){
  if(!['localhost','127.0.0.1','[::1]'].includes(url.hostname))warn(label+': endereço não é loopback; confira a rede privada e TLS.');
  if(!url.password)warn(label+': URL não contém senha; confira a autenticação efetiva.');
 }
 redis=await connectRedis(process.env.REDIS_URL);
 console.log('Redis: conexão aprovada.');
 try{
  const info=await redis.info('persistence');
  if(/(?:^|\r?\n)aof_enabled:1(?:\r?\n|$)/.test(info))warn('Redis: AOF habilitado; dados de presença e limites podem persistir.');
  const save=await redis.config('GET','save');
  if(save[1])warn('Redis: snapshots RDB habilitados; avalie a política de retenção.');
 }catch{warn('Redis: não foi possível confirmar as configurações de persistência; verifique pelo aaPanel.');}
 if(config)console.log('Domínio HTTPS configurado; valide certificado e proxy no painel.');
 else console.log('Acesso por domínio desativado.');
 if(warnings){console.log('Verificação concluída com '+warnings+' alerta(s).');process.exitCode=2;}
 else console.log('Verificações básicas aprovadas. Isso não substitui auditoria completa.');
}catch{console.error('Não foi possível concluir a verificação de segurança. Confira serviços e configuração.');process.exitCode=1;}
finally{await pg?.end().catch(()=>{});redis?.disconnect();}
