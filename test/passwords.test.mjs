import {test} from 'node:test';
import assert from 'node:assert/strict';
import {passwordHash,checkPassword} from '../server/passwords.mjs';
test('passwords: unique salts, valid hash, invalid and corrupt hash handling',async()=>{
 const password='senha longa para teste';
 const a=await passwordHash(password),b=await passwordHash(password);
 assert.match(a,/^[a-f0-9]{32}:[a-f0-9]{128}$/);
 assert.notEqual(a,b);
 assert.equal(await checkPassword(password,a),true);
 assert.equal(await checkPassword(password+'!',a),false);
 for(const invalid of [undefined,null,'fixture','00:aa',a.slice(0,-1)])assert.equal(await checkPassword(password,invalid),false);
});
