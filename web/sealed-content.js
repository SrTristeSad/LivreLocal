import {stickers} from './stickers.js';
const PREFIX='\u0000LL1:';
export const MAX_SEALED_PHOTO=512*1024;
export const MAX_SEALED_VOICE=960044;
function invalid(){throw Error('Conteúdo cifrado inválido ou fora do limite.');}
function bytes(value,max){
 if(typeof value!=='string'||!value.length||value.length>Math.ceil(max/3)*4||value.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(value))invalid();
 const raw=atob(value);
 if(raw.length>max||btoa(raw)!==value)invalid();
 return Uint8Array.from(raw,c=>c.charCodeAt(0));
}
function jpeg(value){
 const a=bytes(value,MAX_SEALED_PHOTO);
 if(a.length<4||a[0]!==255||a[1]!==216||a[a.length-2]!==255||a[a.length-1]!==217)invalid();
 // Locate a baseline/progressive SOF before entropy-coded data.
 let p=2;
 while(p+4<=a.length){
  if(a[p++]!==255)invalid();
  while(a[p]===255)p++;
  const marker=a[p++];
  if(marker===218||marker===217)break;
  if(p+2>a.length)invalid();
  const n=a[p]*256+a[p+1];
  if(n<2||p+n>a.length)invalid();
  if(marker===192||marker===193||marker===194){
   if(n<8)invalid();
   const h=a[p+3]*256+a[p+4],w=a[p+5]*256+a[p+6];
   if(!w||!h||w>960||h>960||a[p+2]!==8)invalid();
   return value;
  }
  p+=n;
 }
 invalid();
}
function wav(value){
 const a=bytes(value,MAX_SEALED_VOICE);
 if(a.length<46||(a.length-44)%2)invalid();
 const v=new DataView(a.buffer),ascii=(p,n)=>String.fromCharCode(...a.subarray(p,p+n));
 if(ascii(0,4)!=='RIFF'||v.getUint32(4,true)!==a.length-8||ascii(8,8)!=='WAVEfmt '||v.getUint32(16,true)!==16||v.getUint16(20,true)!==1||v.getUint16(22,true)!==1||v.getUint32(24,true)!==16000||v.getUint32(28,true)!==32000||v.getUint16(32,true)!==2||v.getUint16(34,true)!==16||ascii(36,4)!=='data'||v.getUint32(40,true)!==a.length-44)invalid();
 return {kind:'voice',audio:value,duration_ms:Math.round((a.length-44)/32)};
}
function normalizeBody(input){
 if(!input||typeof input!=='object'||Array.isArray(input))invalid();
 switch(input.kind){
  case 'text':if(typeof input.text!=='string'||!input.text.trim()||input.text.length>2000)invalid();return {kind:'text',text:input.text};
  case 'sticker':if(typeof input.sticker!=='string'||!Object.hasOwn(stickers,input.sticker))invalid();return {kind:'sticker',sticker:input.sticker};
  case 'photo':return {kind:'photo',photo:jpeg(input.photo)};
  case 'voice':return wav(input.audio);
  default:invalid();
 }
}
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export function normalizeSealedContent(input){
 const content=normalizeBody(input);
 if(input.reply_to!==undefined){
  const r=input.reply_to;
  if(!r||typeof r!=='object'||Array.isArray(r)||Object.keys(r).length!==2||typeof r.sender!=='string'||typeof r.id!=='string'||!UUID.test(r.sender)||!UUID.test(r.id))invalid();
  content.reply_to={sender:r.sender,id:r.id};
 }
 return content;
}
export function packSealedContent(input){return PREFIX+JSON.stringify(normalizeSealedContent(input));}
export function unpackSealedContent(plaintext){
 if(typeof plaintext!=='string')invalid();
 if(!plaintext.startsWith(PREFIX))return normalizeSealedContent({kind:'text',text:plaintext});
 return normalizeSealedContent(JSON.parse(plaintext.slice(PREFIX.length)));
}
// Decode a bounded JPEG before accepting; do not fetch arbitrary URLs.
export async function validateSealedMedia(content){
 if(content.kind!=='photo')return content;
 const bitmap=await createImageBitmap(new Blob([bytes(content.photo,MAX_SEALED_PHOTO)],{type:'image/jpeg'}));
 try{if(!bitmap.width||!bitmap.height||bitmap.width>960||bitmap.height>960)invalid();}
 finally{bitmap.close();}
 return content;
}
