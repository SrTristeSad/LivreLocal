import {test} from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {normalizePhoto} from '../server/photos.mjs';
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
