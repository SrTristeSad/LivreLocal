import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,chmodSync,linkSync,symlinkSync,statSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {readInstallKey,readOrCreateKey} from '../server/install-key.mjs';
test('installation key is private, stable and limited to regular files',()=>{
 const dir=mkdtempSync(join(tmpdir(),'ll-key-'));
 try{
  const path=join(dir,'key'),key=readOrCreateKey(path);
  assert.match(key,/^[a-f0-9]{64}$/);
  assert.equal(readInstallKey(path),key);
  assert.equal(readOrCreateKey(path),key);
  if(process.platform!=='win32'){
   assert.equal(statSync(path).mode&0o777,0o600);
   chmodSync(path,0o644);assert.throws(()=>readInstallKey(path));chmodSync(path,0o600);
   const sym=join(dir,'symbolic');symlinkSync(path,sym);
   assert.throws(()=>readOrCreateKey(sym));
   assert.equal(readFileSync(path,'utf8'),key+'\n');
   const hard=join(dir,'hard');linkSync(path,hard);
   assert.throws(()=>readInstallKey(hard));assert.throws(()=>readInstallKey(path));
  }
  assert.throws(()=>readInstallKey(dir));
  const invalid=join(dir,'invalid');
  writeFileSync(invalid,Buffer.alloc(64,0xe1),{mode:0o600});
  assert.throws(()=>readInstallKey(invalid));
  writeFileSync(invalid,'a'.repeat(10000),{mode:0o600});
  assert.throws(()=>readInstallKey(invalid));
 }finally{rmSync(dir,{recursive:true,force:true});}
});
