import {randomBytes} from 'node:crypto';
import {constants,openSync,closeSync,fstatSync,lstatSync,readSync,writeFileSync,fsyncSync} from 'node:fs';
const KEY=/^[a-f0-9]{64}$/;
const invalid=()=>Error('Arquivo privado da chave de instalação inválido.');
const noFollow=constants.O_NOFOLLOW||0;
const nonBlock=constants.O_NONBLOCK||0;
export function readInstallKey(path){
 // Reject non-regular files before opening; also check the opened descriptor.
 // O_NOFOLLOW prevents following a substituted final symlink on POSIX.
 const before=lstatSync(path);
 if(!before.isFile()||before.nlink!==1)throw invalid();
 const fd=openSync(path,constants.O_RDONLY|noFollow|nonBlock);
 try{
  const info=fstatSync(fd);
  if(!info.isFile()||info.nlink!==1||info.dev!==before.dev||info.ino!==before.ino||![64,65].includes(info.size))throw invalid();
  if(process.platform!=='win32'&&((info.mode&0o077)!==0||(typeof process.getuid==='function'&&info.uid!==process.getuid())))throw invalid();
  const buffer=Buffer.alloc(66);
  const n=readSync(fd,buffer,0,buffer.length,0);
  const value=buffer.subarray(0,n).toString('ascii');
  if(n!==info.size||!KEY.test(value.endsWith('\n')?value.slice(0,-1):value))throw invalid();
  // ASCII decoder can mask high bits. Only literal lowercase hexadecimal bytes
  // and the optional final LF are allowed.
  if(!Buffer.from(value,'ascii').equals(buffer.subarray(0,n)))throw invalid();
  return value.endsWith('\n')?value.slice(0,-1):value;
 }finally{closeSync(fd);}
}
export function readOrCreateKey(path){
 let fd;
 try{
  fd=openSync(path,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|noFollow,0o600);
 }catch(error){if(error.code!=='EEXIST')throw error;}
 if(fd!==undefined){
  try{writeFileSync(fd,randomBytes(32).toString('hex')+'\n');fsyncSync(fd);}
  finally{closeSync(fd);}
 }
 return readInstallKey(path);
}
