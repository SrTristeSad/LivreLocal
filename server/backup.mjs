import {spawn} from 'node:child_process';
import {open,stat,realpath,unlink} from 'node:fs/promises';
import {resolve,join,relative,isAbsolute} from 'node:path';
import {randomBytes} from 'node:crypto';
const omitted=['sessions','session_devices','session_keys','session_key_challenges','sealed_consents','sealed_message_ids'];
// Never put a password or the connection URL in argv. Support the local TCP
// service only; refuse unsupported URL options rather than silently dropping them.
export function backupEnvironment(connection,env=process.env){
 const url=new URL(connection);
 if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost','[::1]'].includes(url.hostname)||!url.username||!url.password||url.search||url.hash||!/^\/[^/]+$/.test(url.pathname))throw Error('Backup exige uma DATABASE_URL PostgreSQL local, sem opções adicionais.');
 const db=decodeURIComponent(url.pathname.slice(1)),user=decodeURIComponent(url.username),password=decodeURIComponent(url.password);
 if(!/^[a-zA-Z0-9_-]{1,63}$/.test(db)||! /^[a-zA-Z0-9_-]{1,63}$/.test(user)||!password||password.includes('\0'))throw Error('Configuração de backup inválida.');
 // Exclude inherited libpq configuration (service files, alternate hosts,
 // and options). Only the explicitly parsed connection is used.
 const clean=Object.fromEntries(Object.entries(env).filter(([name])=>!/^PG/i.test(name)&&name!=='DATABASE_URL'&&name!=='REDIS_URL'&&name!=='LL_PROXY_KEY'));
 return {...clean,PGHOST:url.hostname==='[::1]'?'::1':url.hostname,PGPORT:url.port||'5432',PGUSER:user,PGPASSWORD:password,PGDATABASE:db,PGCONNECT_TIMEOUT:'5'};
}
function run(command,args,options){
 return new Promise((resolve,reject)=>{
  const proc=spawn(command,args,{...options,shell:false});
  proc.once('error',()=>reject(Error('Ferramenta PostgreSQL indisponível.')));
  proc.once('close',code=>code===0?resolve():reject(Error('Ferramenta PostgreSQL terminou com erro.')));
 });
}
export async function backupDatabase({connection,directory,projectRoot,env=process.env}){
 const target=await realpath(directory),root=await realpath(projectRoot);
 const rel=relative(root,target);
 if(rel===''||(!rel.startsWith('..'+(process.platform==='win32'?'\\':'/'))&&rel!=='..'&&!isAbsolute(rel)))throw Error('Use um diretório fora do projeto.');
 const info=await stat(target);
 if(!info.isDirectory()||process.platform!=='win32'&&((info.mode&0o077)!==0||info.uid!==process.getuid()))throw Error('Diretório de backup deve ser privado e pertencer ao usuário do processo (700).');
 const childEnv=backupEnvironment(connection,env);
 const stamp=new Date().toISOString().replace(/[:.]/g,'-');
 const path=join(target,'livrelocal-'+stamp+'-'+randomBytes(6).toString('hex')+'.dump');
 const file=await open(path,'wx',0o600);
 let ok=false;
 try{
  await run('pg_dump',['--format=custom','--no-owner','--no-privileges','--schema=livrelocal','--no-password','--lock-wait-timeout=5000',...omitted.map(t=>'--exclude-table-data=livrelocal.'+t)],{env:childEnv,stdio:['ignore',file.fd,'ignore']});
  await file.sync();
  if((await file.stat()).size===0)throw Error('Backup vazio.');
  // Check archive readability. A full restoration is verified separately.
  await run('pg_restore',['--list',path],{env:childEnv,stdio:'ignore'});
  ok=true;return path;
 }finally{
  await file.close();
  if(!ok)await unlink(path).catch(()=>{});
 }
}
