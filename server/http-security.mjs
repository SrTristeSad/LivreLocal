// This alpha is reachable via a local SSH tunnel only. Do not accept arbitrary
// Host headers, even if an attacker supplies a matching Origin header.
export function privateHost(req){
 const host=req.headers.host;
 const count=req.rawHeaders.filter((v,i)=>i%2===0&&v.toLowerCase()==='host').length;
 if(count!==1||typeof host!=='string')return false;
 const match=/^(?:127\.0\.0\.1|localhost|\[::1\])(?::([0-9]{1,5}))?$/i.exec(host);
 return !!match&&(!match[1]||(Number(match[1])>=1&&Number(match[1])<=65535));
}
export function requestPath(target){
 if(typeof target!=='string'||target.length>4096||!target.startsWith('/')||target.startsWith('//')||/[\x00-\x20\x7f\\#]/.test(target))return null;
 return target.split('?')[0];
}
export function securityHeaders(res){
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Referrer-Policy','no-referrer');
 res.setHeader('X-Frame-Options','DENY');
 res.setHeader('Cross-Origin-Resource-Policy','same-origin');
 res.setHeader('Permissions-Policy','camera=(), geolocation=(), payment=(), usb=(), microphone=(self)');
 res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data: blob:; media-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; connect-src 'self'");
 res.setHeader('Cache-Control','no-store');
}
