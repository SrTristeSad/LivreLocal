import {isIP} from 'node:net';
import {timingSafeEqual} from 'node:crypto';
// Local SSH access and an explicitly authenticated HTTPS proxy are separate
// modes. Never accept arbitrary Host headers or trust client proxy headers.
export function privateHost(req){
 const host=req.headers.host;
 const count=req.rawHeaders.filter((v,i)=>i%2===0&&v.toLowerCase()==='host').length;
 if(count!==1||typeof host!=='string')return false;
 const match=/^(?:127\.0\.0\.1|localhost|\[::1\])(?::([0-9]{1,5}))?$/i.exec(host);
 return !!match&&(!match[1]||(Number(match[1])>=1&&Number(match[1])<=65535));
}
function headerCount(req,name){
 return req.rawHeaders.filter((v,i)=>i%2===0&&v.toLowerCase()===name).length;
}
function singleHeader(req,name){
 return headerCount(req,name)===1&&typeof req.headers[name]==='string'?req.headers[name]:null;
}
const loopback=address=>['127.0.0.1','::1','::ffff:127.0.0.1'].includes(address);
export function requestAccess(req,configured){
 if(!loopback(req.socket?.remoteAddress))return null;
 const host=singleHeader(req,'host');
 if(!host)return null;
 const forwarded=['forwarded','x-forwarded-for','x-forwarded-host','x-forwarded-port','x-forwarded-proto','x-real-ip','x-livrelocal-proxy-key'];
 if(privateHost(req)){
  // A proxy request cannot masquerade as the private installer.
  if(forwarded.some(name=>headerCount(req,name)>0))return null;
  return {public:false,secure:false,origin:new URL('http://'+host).origin,address:req.socket.remoteAddress};
 }
 if(!configured||host!==configured.host||singleHeader(req,'x-forwarded-proto')!=='https')return null;
 if(['forwarded','x-forwarded-for','x-forwarded-host','x-forwarded-port'].some(name=>headerCount(req,name)>0))return null;
 const key=singleHeader(req,'x-livrelocal-proxy-key'),address=singleHeader(req,'x-real-ip');
 if(!key||! /^[a-f0-9]{64}$/.test(key)||!timingSafeEqual(Buffer.from(key,'hex'),Buffer.from(configured.key,'hex'))||!address||!isIP(address)||address.includes('%'))return null;
 return {public:true,secure:true,origin:configured.origin,address};
}
export function privateOnly(path){
 return ['/install','/install.js','/api/install','/api/health'].includes(path);
}
export function requestPath(target){
 if(typeof target!=='string'||target.length>4096||!target.startsWith('/')||target.startsWith('//')||/[\x00-\x20\x7f\\#]/.test(target))return null;
 return target.split('?')[0];
}
export function securityHeaders(res,secure=false){
 if(secure)res.setHeader('Strict-Transport-Security','max-age=86400');
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Referrer-Policy','no-referrer');
 res.setHeader('X-Frame-Options','DENY');
 res.setHeader('Cross-Origin-Resource-Policy','same-origin');
 res.setHeader('Permissions-Policy','camera=(), geolocation=(), payment=(), usb=(), microphone=(self)');
 res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data: blob:; media-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; connect-src 'self'");
 res.setHeader('Cache-Control','no-store');
}
