import {test} from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {normalizePhoto} from '../server/photos.mjs';
import {makeServer} from '../test-support/index.mjs';
import {openStore} from '../test-support/store.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
async function fixture(){
 return sharp({create:{width:1100,height:800,channels:3,background:'#307050'}}).jpeg().withMetadata({orientation:6}).toBuffer();
}
test('normaliza imagem e rejeita dados não permitidos',async()=>{
 const source=await fixture();
 assert.ok((await sharp(source).metadata()).exif);
 const photo=await normalizePhoto(source.toString('base64'));
 const meta=await sharp(photo).metadata();
 assert.equal(meta.format,'jpeg');assert.ok(meta.width<=960&&meta.height<=960);assert.ok(!meta.exif);assert.equal(meta.height,960);
 await assert.rejects(normalizePhoto(Buffer.from('<svg/>').toString('base64')));
 await assert.rejects(normalizePhoto('invalid!'));
});
test('foto pendente não é pública; aprovada é acessível; exclusão do anúncio remove vínculo',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'ll-photos-')),dbPath=join(dir,'test.sqlite');let now=Date.now();
 const server=makeServer({dbPath,clock:()=>now});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const db=openStore(dbPath);t.after(async()=>{await new Promise(r=>server.close(r));db.close();rmSync(dir,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+server.address().port;
 const call=(path,method='GET',data,cookie)=>fetch(base+path,{method,headers:{origin:base,...(data?{'content-type':'application/json'}:{}),...(cookie?{cookie}:{})},...(data?{body:JSON.stringify(data)}:{})});
 async function register(email){const r=await call('/api/auth/register','POST',{email,password:'senha-longa-teste'});assert.equal(r.status,201);return {...await r.json(),cookie:r.headers.get('set-cookie').split(';')[0]};}
 const author=await register('photo@example.test'),moderator=await register('review@example.test');
 db.prepare('INSERT INTO moderators VALUES (?)').run(moderator.id);
 const data={category:'amizades',title:'RPG',description:'Grupo de jogos',state:'BA',city:'Salvador',hours:6};
 assert.equal((await call('/api/listings','POST',{...data,photo:'invalid!'},author.cookie)).status,400);
 const created=await call('/api/listings','POST',{...data,photo:(await fixture()).toString('base64')},author.cookie);assert.equal(created.status,201);const {id,has_photo}=await created.json();assert.equal(has_photo,true);
 const route='/api/listings/'+id+'/photo';
 assert.equal((await call(route)).status,404);
 const owned=await call(route,'GET',undefined,author.cookie);assert.equal(owned.status,200);assert.equal(owned.headers.get('content-type'),'image/jpeg');await owned.arrayBuffer();
 const review=await call(route,'GET',undefined,moderator.cookie);assert.equal(review.status,200);await review.arrayBuffer();
 assert.equal((await call('/api/admin/listings/'+id,'POST',{decision:'approved'},moderator.cookie)).status,200);
 const visible=await call(route);assert.equal(visible.status,200);await visible.arrayBuffer();
 const list=await (await call('/api/listings')).json();assert.equal(list.items[0].has_photo,1);assert.ok(!Object.hasOwn(list.items[0],'jpeg'));
 assert.equal((await call('/api/listings/'+id,'DELETE',undefined,author.cookie)).status,200);
 assert.equal((await call(route)).status,404);assert.equal(db.prepare('SELECT count(*) AS n FROM listing_photos').get().n,0);
});
