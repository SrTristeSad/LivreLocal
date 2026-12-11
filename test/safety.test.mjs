import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openStore} from '../test-support/store.mjs';
import {blockListing,isBlocked,reportListing,reviewReport} from '../server/safety.mjs';
import {sweepExpired} from '../test-support/maintenance.mjs';
test('bloqueio bilateral, denúncias únicas e evidência após expiração',()=>{
 const db=openStore();try{
 for(const id of ['a','b','m'])db.prepare('INSERT INTO accounts VALUES (?,?,?,?)').run(id,id+'@test.example','fake',0);
 db.prepare("INSERT INTO listings VALUES ('l','b','amizades','RPG','Grupo','BA','Salvador',0,100,'approved')").run();
 db.prepare('INSERT INTO listing_photos VALUES (?,?)').run('l',Buffer.from('fixture'));
 assert.equal(blockListing(db,'a','l',1),blockListing(db,'a','l',2));
 assert.equal(isBlocked(db,'a','b'),true);assert.equal(isBlocked(db,'b','a'),true);assert.equal(isBlocked(db,'a','m'),false);
 assert.throws(()=>reportListing(db,'b','l',{reason:'spam'},3),{status:404});
 const report=reportListing(db,'a','l',{reason:'harassment',detail:'teste'},3);
 assert.equal(reportListing(db,'a','l',{reason:'spam'},4).id,report.id);
 assert.throws(()=>reviewReport(db,'a',report.id,'removed',4),{status:409});
 reviewReport(db,'m',report.id,'removed',5);
 assert.equal(db.prepare("SELECT moderation FROM listings WHERE id='l'").get().moderation,'rejected');
 sweepExpired(db,101);
 assert.equal(db.prepare('SELECT count(*) AS n FROM listings').get().n,0);
 assert.equal(db.prepare('SELECT count(*) AS n FROM listing_reports').get().n,1);
 assert.equal(db.prepare('SELECT count(*) AS n FROM report_photos').get().n,1);
 }finally{db.close();}
});
