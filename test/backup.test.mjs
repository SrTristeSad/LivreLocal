import {test} from 'node:test';
import assert from 'node:assert/strict';
import {backupEnvironment,backupDatabase} from '../server/backup.mjs';
import {mkdtemp,chmod,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
test('backup connection is explicit and private',()=>{
 const e=backupEnvironment('postgresql://name:p%40ss@127.0.0.1:5433/livrelocal',{PGHOST:'evil.test',PGSERVICE:'bad',DATABASE_URL:'secret',PATH:'/usr/bin'});
 assert.equal(e.PGHOST,'127.0.0.1');assert.equal(e.PGPORT,'5433');assert.equal(e.PGPASSWORD,'p@ss');assert.equal(e.PGDATABASE,'livrelocal');assert.equal(e.PGUSER,'name');
 assert.equal(e.PGSERVICE,undefined);assert.equal(e.DATABASE_URL,undefined);
 for(const url of ['postgresql://u:p@evil.test/db','postgresql://u:p@127.0.0.1/db?host=evil.test','postgresql://u@localhost/db','postgresql://u:p@localhost/a/b'])assert.throws(()=>backupEnvironment(url));
});
test('reject backup destination inside project or with broad permissions',async()=>{
 const root=await mkdtemp(join(tmpdir(),'ll-backup-root-')),other=await mkdtemp(join(tmpdir(),'ll-backup-other-'));
 try{
  await assert.rejects(backupDatabase({connection:'invalid',directory:root,projectRoot:root}),/fora do projeto/);
  if(process.platform!=='win32'){
   await chmod(other,0o755);
   await assert.rejects(backupDatabase({connection:'invalid',directory:other,projectRoot:root}),/privado/);
  }
 }finally{await rm(root,{recursive:true,force:true});await rm(other,{recursive:true,force:true});}
});
