import {test} from 'node:test';
import assert from 'node:assert/strict';
import {publicAccess} from '../server/runtime-config.mjs';
import {requestAccess,privateOnly,securityHeaders} from '../server/http-security.mjs';
const key='a'.repeat(64),host='beta.example.test',origin='https://'+host,config=publicAccess(origin,key);
function req(headers,remoteAddress='127.0.0.1'){
 return {headers,rawHeaders:Object.entries(headers).flat(),socket:{remoteAddress}};
}
test('public domain configuration is explicit and restricted to a canonical HTTPS domain',()=>{
 assert.equal(publicAccess(),null);
 assert.equal(publicAccess(origin+'/',key).origin,origin);
 for(const value of ['http://beta.example.test','https://beta.example.test:444','https://beta.example.test/a','https://beta.example.test?x=1','https://beta.example.test#x','https://user@beta.example.test','https://localhost','https://127.0.0.1','https://127.1','https://a.localhost','https://bad..test','https://-bad.test','https://example.0x1'])assert.throws(()=>publicAccess(value,key),value);
 assert.throws(()=>publicAccess(origin,''));
 assert.throws(()=>publicAccess('',key));
});
test('proxy trust requires exact host, loopback, key, HTTPS and valid client address',()=>{
 const headers={host,'x-forwarded-proto':'https','x-real-ip':'192.0.2.5','x-livrelocal-proxy-key':key};
 assert.deepEqual(requestAccess(req(headers),config),{public:true,secure:true,origin,address:'192.0.2.5'});
 assert.equal(requestAccess(req(headers),null),null);
 assert.equal(requestAccess(req(headers,'192.0.2.8'),config),null);
 for(const change of [{host:'evil.example.test'},{host:'127.0.0.1:3080'},{'x-forwarded-proto':'http'},{'x-forwarded-proto':'https, http'},{'x-real-ip':'192.0.2.5, 192.0.2.8'},{'x-real-ip':'unknown'},{'x-livrelocal-proxy-key':'b'.repeat(64)},{'x-forwarded-for':'192.0.2.8'},{forwarded:'for=192.0.2.8'},{'x-forwarded-host':'evil.example.test'}])assert.equal(requestAccess(req({...headers,...change}),config),null);
 const duplicate=req(headers);duplicate.rawHeaders.push('X-LivreLocal-Proxy-Key',key);
 assert.equal(requestAccess(duplicate,config),null);
 assert.deepEqual(requestAccess(req({host:'127.0.0.1:3080'}),config),{public:false,secure:false,origin:'http://127.0.0.1:3080',address:'127.0.0.1'});
 assert.equal(requestAccess(req({host:'localhost','x-real-ip':'192.0.2.5'}),config),null);
 for(const path of ['/install','/install.js','/api/install','/api/health'])assert.equal(privateOnly(path),true);
 assert.equal(privateOnly('/api/listings'),false);
 const h=new Map();securityHeaders({setHeader:(k,v)=>h.set(k,v)},true);
 assert.equal(h.get('Strict-Transport-Security'),'max-age=86400');
});
