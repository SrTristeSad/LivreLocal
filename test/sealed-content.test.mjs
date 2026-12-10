import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {encodeWav} from '../web/voice.js';
import {packSealedContent,unpackSealedContent,MAX_SEALED_PHOTO} from '../web/sealed-content.js';
test('typed encrypted content, legacy text, strict media limits',async()=>{
 const round=input=>unpackSealedContent(packSealedContent(input));
 assert.deepEqual(round({kind:'text',text:'Olá 😊'}),{kind:'text',text:'Olá 😊'});
 assert.deepEqual(unpackSealedContent('legacy'),{kind:'text',text:'legacy'});
 assert.deepEqual(round({kind:'sticker',sticker:'hello'}),{kind:'sticker',sticker:'hello'});
 assert.throws(()=>round({kind:'sticker',sticker:'unknown'}));
 assert.throws(()=>round({kind:'text',text:'x'.repeat(2001)}));
 const photo=(await sharp({create:{width:16,height:16,channels:3,background:'#fff'}}).jpeg().toBuffer()).toString('base64');
 assert.deepEqual(round({kind:'photo',photo}),{kind:'photo',photo});
 const big=(await sharp({create:{width:961,height:16,channels:3,background:'#fff'}}).jpeg().toBuffer()).toString('base64');
 assert.throws(()=>round({kind:'photo',photo:big}));
 assert.throws(()=>round({kind:'photo',photo:Buffer.alloc(MAX_SEALED_PHOTO+1).toString('base64')}));
 assert.throws(()=>round({kind:'photo',photo:'data:image/svg+xml,evil'}));
 const voice=encodeWav(new Int16Array(480000).buffer);
 assert.equal(round({...voice,duration_ms:1}).duration_ms,30000);
 assert.throws(()=>round(encodeWav(new Int16Array(480001).buffer)));
 const corrupt=Buffer.from(voice.audio,'base64');corrupt.writeUInt16LE(2,22);
 assert.throws(()=>round({kind:'voice',audio:corrupt.toString('base64')}));
});

test('reply references are normalized without embedding original content',()=>{
 const reply_to={sender:randomUUID(),id:randomUUID()};
 const packed=packSealedContent({kind:'text',text:'Resposta',reply_to});
 assert.deepEqual(unpackSealedContent(packed),{kind:'text',text:'Resposta',reply_to});
 assert.throws(()=>packSealedContent({kind:'text',text:'x',reply_to:{...reply_to,text:'original'}}));
 assert.throws(()=>packSealedContent({kind:'text',text:'x',reply_to:{sender:'invalid',id:reply_to.id}}));
 assert.throws(()=>packSealedContent({kind:'text',text:'x',reply_to:null}));
 assert.deepEqual(unpackSealedContent(packSealedContent({kind:'sticker',sticker:'hello',reply_to})),{kind:'sticker',sticker:'hello',reply_to});
});
