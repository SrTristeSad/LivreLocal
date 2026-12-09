// Accept only canonical mono PCM WAV; no arbitrary containers or metadata.
export const VOICE_RATE=16000,VOICE_MAX_SECONDS=30;
const MAX_BYTES=44+VOICE_RATE*VOICE_MAX_SECONDS*2;
const invalid=()=>Object.assign(Error('Áudio inválido. Use uma gravação de voz de até 30 segundos.'),{status:400});
export function validateVoice(value){
 if(typeof value!=='string'||value.length>Math.ceil(MAX_BYTES/3)*4||value.length%4!==0||! /^[A-Za-z0-9+/]+={0,2}$/.test(value))throw invalid();
 const bytes=Buffer.from(value,'base64');
 if(bytes.length<46||bytes.length>MAX_BYTES||bytes.toString('base64')!==value)throw invalid();
 const size=bytes.length-44;
 if(bytes.toString('ascii',0,4)!=='RIFF'||bytes.readUInt32LE(4)!==bytes.length-8||
 bytes.toString('ascii',8,16)!=='WAVEfmt '||bytes.readUInt32LE(16)!==16||
 bytes.readUInt16LE(20)!==1||bytes.readUInt16LE(22)!==1||
 bytes.readUInt32LE(24)!==VOICE_RATE||bytes.readUInt32LE(28)!==VOICE_RATE*2||
 bytes.readUInt16LE(32)!==2||bytes.readUInt16LE(34)!==16||
 bytes.toString('ascii',36,40)!=='data'||bytes.readUInt32LE(40)!==size||size%2!==0)throw invalid();
 return {audio:value,duration_ms:Math.round(size/2/VOICE_RATE*1000)};
}
