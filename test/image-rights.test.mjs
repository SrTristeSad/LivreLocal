import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateImageNotice} from '../server/image-rights.mjs';
test('image notices accept a third-party report without account or file',()=>{
 const data={email:'  USER@example.test ',reference:'11111111-2222-3333-4444-555555555555',role:'self',reason:'unauthorized',detail:'Foto usada indevidamente.',confirm:true};
 const result=validateImageNotice(data);
 assert.equal(result.email,'user@example.test');
 assert.equal(result.listingId,data.reference);
 assert.equal(validateImageNotice({...data,reference:'private message ref'}).listingId,null);
 for(const change of [{confirm:false},{email:'bad'},{reference:''},{detail:'x'},{detail:'x'.repeat(1501)},{reason:'bad'},{role:'bad'}])assert.throws(()=>validateImageNotice({...data,...change}),{status:400});
});
