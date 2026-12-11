import sharp from 'sharp';
export const MAX_PHOTO_BYTES=2*1024*1024;
const MAX_PIXELS=16000000;
// Shared across all routes: listing photos, chat and report evidence.
let decoding=0;
sharp.cache({memory:16,files:0,items:32});
sharp.concurrency(1);
function invalid(message='Imagem inválida ou formato não permitido.'){
 return Object.assign(new Error(message),{status:400});
}
export async function normalizePhoto(encoded){
 if(typeof encoded!=='string'||encoded.length>Math.ceil(MAX_PHOTO_BYTES/3)*4||! /^[A-Za-z0-9+/]+={0,2}$/.test(encoded)||encoded.length%4!==0)throw invalid();
 const bytes=Buffer.from(encoded,'base64');
 if(bytes.length>MAX_PHOTO_BYTES||bytes.toString('base64')!==encoded)throw invalid();
 const jpeg=bytes.length>3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
 const png=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
 const webp=bytes.length>12&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP';
 if(!jpeg&&!png&&!webp)throw invalid();
 if(decoding>=2)throw Object.assign(Error('Processamento de fotos temporariamente ocupado.'),{status:429});
 decoding++;
 try{
  const image=sharp(bytes,{limitInputPixels:MAX_PIXELS,failOn:'warning'});
  const meta=await image.metadata();
  if(!['jpeg','png','webp'].includes(meta.format)||(meta.pages||1)!==1||!meta.width||!meta.height||meta.width*meta.height>MAX_PIXELS)throw invalid();
  const output=await image.rotate().resize({width:960,height:960,fit:'inside',withoutEnlargement:true}).flatten({background:'#ffffff'}).jpeg({quality:78}).timeout({seconds:8}).toBuffer();
  if(output.length>MAX_PHOTO_BYTES)throw invalid();
  return output;
 }catch{throw invalid('Não foi possível processar a foto. Use JPEG, PNG ou WebP estático de até 2 MB e 16 megapixels.');}finally{decoding--;}
}
