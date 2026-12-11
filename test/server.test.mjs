import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeServer} from '../test-support/index.mjs';
test('rotas básicas e métodos',async t=>{
 const server=makeServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const url='http://127.0.0.1:'+server.address().port;
 const home=await fetch(url);assert.equal(home.status,200);assert.match(await home.text(),/LivreLocal/);
 const categories=await fetch(url+'/api/categories').then(r=>r.json());assert.equal(categories.length,8);
 assert.equal((await fetch(url+'/api/categories',{method:'POST'})).status,405);
 assert.equal((await fetch(url+'/missing')).status,404);
 assert.equal((await fetch(url+'/api/health').then(r=>r.json())).mode,'prototype');
});