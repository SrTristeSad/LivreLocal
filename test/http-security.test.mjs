import {test} from 'node:test';
import assert from 'node:assert/strict';
import {privateHost,requestPath,securityHeaders} from '../server/http-security.mjs';
import {createReadiness} from '../server/readiness.mjs';
test('local HTTP host allowlist and request target validation',()=>{
 const req=host=>({headers:{host},rawHeaders:['Host',host]});
 for(const host of ['127.0.0.1:3080','localhost','localhost:8080','[::1]:3080'])assert.equal(privateHost(req(host)),true,host);
 for(const host of ['example.test','127.0.0.1.example.test','localhost:0','localhost:65536','localhost:bad','localhost@evil.test','localhost, evil.test','127.0.0.2','0.0.0.0'])assert.equal(privateHost(req(host)),false,host);
 assert.equal(privateHost({headers:{host:'localhost'},rawHeaders:['Host','localhost','host','example.test']}),false);
 assert.equal(requestPath('/api/listings?category=amizades'),'/api/listings');
 for(const target of ['https://localhost/api/health','//localhost/api/health','/a\\b','/a#b','/a b','/a\nb','/'+ 'x'.repeat(4096)])assert.equal(requestPath(target),null);
 const headers=new Map();securityHeaders({setHeader:(name,value)=>headers.set(name,value)});
 assert.equal(headers.get('X-Frame-Options'),'DENY');
 assert.equal(headers.get('Cache-Control'),'no-store');
 assert.match(headers.get('Content-Security-Policy'),/frame-ancestors 'none'/);
 assert.match(headers.get('Permissions-Policy'),/microphone=\(self\)/);
});
test('readiness coalesces checks, reports outage and recovers',async()=>{
 let now=0,calls=0,redisAvailable=true;
 const ready=createReadiness({clock:()=>now,ttl:10,postgres:async()=>{calls++;return true;},redis:async()=>redisAvailable});
 assert.deepEqual(await Promise.all([ready(),ready(),ready()]),[true,true,true]);
 assert.equal(calls,1);
 assert.equal(await ready(),true);assert.equal(calls,1);
 now=11;redisAvailable=false;assert.equal(await ready(),false);
 now=22;redisAvailable=true;assert.equal(await ready(),true);
 assert.equal(calls,3);
});
test('hung dependency is bounded without launching duplicate queries',async()=>{
 let resolve,calls=0,now=0;
 const ready=createReadiness({clock:()=>now,ttl:0,timeout:15,postgres:()=>{calls++;return new Promise(r=>{resolve=r;});},redis:async()=>true});
 assert.equal(await ready(),false);
 assert.equal(await ready(),false);assert.equal(calls,1);
 const pending=ready();resolve(true);assert.equal(await pending,true);
});
