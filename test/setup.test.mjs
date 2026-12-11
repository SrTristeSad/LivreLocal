import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync,existsSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {makeServer} from '../test-support/index.mjs';
import {openStore} from '../test-support/store.mjs';
import {setupKeyPath} from '../test-support/setup.mjs';
async function start(options){
 const server=makeServer(options);await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 return {server,base,close:()=>new Promise(r=>server.close(r)),post:(path,data,origin=base)=>fetch(base+path,{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(data)})};
}
test('web setup requires operator key, locks registration, and persists after restart',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ll-setup-')),dbPath=join(dir,'db.sqlite');
 let s;
 try{
  s=await start({dbPath,webSetup:true});
  const key=readFileSync(setupKeyPath(dbPath),'utf8').trim();
  assert.match(key,/^[a-f0-9]{64}$/);
  assert.equal((await fetch(s.base+'/',{redirect:'manual'})).headers.get('location'),'/install');
  assert.equal((await fetch(s.base+'/api/install').then(r=>r.json())).required,true);
  assert.equal((await fetch(s.base+'/api/health')).status,200);
  assert.equal((await s.post('/api/auth/register',{email:'x@example.test',password:'test-password-123'})).status,503);
  const data={key,email:'admin@example.test',password:'test-password-123',name:'Admin'};
  assert.equal((await s.post('/api/install',{...data,key:randomBytes(32).toString('hex')})).status,403);
  assert.equal((await s.post('/api/install',data,'https://other.example')).status,403);
  assert.equal((await s.post('/api/install',{...data,name:'bad\u0000name'})).status,400);
  const db=openStore(dbPath);
  assert.equal(db.prepare('SELECT count(*) AS n FROM accounts').get().n,0);db.close();
  const responses=await Promise.all([s.post('/api/install',data),s.post('/api/install',data)]);
  assert.equal(responses.filter(r=>r.status===201).length,1);
  assert.ok(responses.some(r=>[409,429].includes(r.status)));
  assert.equal(existsSync(setupKeyPath(dbPath)),false);
  assert.equal((await s.post('/api/install',data)).status,409);
  await s.close();s=null;s=await start({dbPath,webSetup:true});
  assert.equal((await fetch(s.base+'/api/install').then(r=>r.json())).required,false);
  const login=await s.post('/api/auth/login',{email:data.email,password:data.password});
  assert.equal(login.status,200);assert.equal((await login.json()).moderator,true);
  assert.equal((await s.post('/api/auth/register',{email:'user@example.test',password:'test-password-123'})).status,201);
  assert.equal((await s.post('/api/install',data)).status,409);
 }finally{if(s)await s.close();rmSync(dir,{recursive:true,force:true});}
});
test('existing database cannot be claimed by setup wizard',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ll-existing-')),dbPath=join(dir,'db.sqlite');
 const db=openStore(dbPath);db.prepare('INSERT INTO accounts VALUES (?,?,?,?)').run(randomUUID(),'existing@example.test','fixture',Date.now());db.close();
 const s=await start({dbPath,webSetup:true});
 try{assert.equal((await fetch(s.base+'/api/install').then(r=>r.json())).required,false);
 assert.equal((await s.post('/api/install',{})).status,409);assert.equal(existsSync(setupKeyPath(dbPath)),false);}
 finally{await s.close();rmSync(dir,{recursive:true,force:true});}
});
