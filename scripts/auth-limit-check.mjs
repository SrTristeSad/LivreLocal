import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {createAuthLimit} from '../server/auth-limit.mjs';
export async function exerciseAuthLimit(client){
 const prefix='ll-rate:'+randomUUID(),options={prefix,perAddress:3,global:5,windowMs:1000};
 const take=createAuthLimit(client,options);
 const tries=await Promise.allSettled(Array.from({length:7},()=>take('127.0.0.1')));
 assert.equal(tries.filter(r=>r.status==='fulfilled').length,3);
 assert.ok(tries.filter(r=>r.status==='rejected').every(r=>r.reason.status===429));
 const restarted=createAuthLimit(client,options);
 await assert.rejects(restarted('127.0.0.1'),{status:429});
 await restarted('127.0.0.2');await restarted('127.0.0.3');
 await assert.rejects(restarted('127.0.0.4'),{status:429});
 await delay(1100);
 await restarted('127.0.0.1');
 const offline=createAuthLimit({eval:async()=>{throw Error('unavailable');}},options);
 await assert.rejects(offline('127.0.0.1'),{status:503});
}
