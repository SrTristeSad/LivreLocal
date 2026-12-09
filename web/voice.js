const RATE=16000;
export const VOICE_MAX_MS=30000;
export function voiceClock(ms){
 const seconds=Math.floor(Math.max(0,ms||0)/1000);
 return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
}
export function encodeWav(pcm){
 const samples=new Int16Array(pcm);
 const buffer=new ArrayBuffer(44+samples.length*2),view=new DataView(buffer);
 const ascii=(offset,text)=>{for(let i=0;i<text.length;i++)view.setUint8(offset+i,text.charCodeAt(i));};
 ascii(0,'RIFF');view.setUint32(4,buffer.byteLength-8,true);ascii(8,'WAVE');ascii(12,'fmt ');
 view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,RATE,true);view.setUint32(28,RATE*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true);
 ascii(36,'data');view.setUint32(40,samples.length*2,true);
 for(let i=0;i<samples.length;i++)view.setInt16(44+i*2,samples[i],true);
 const bytes=new Uint8Array(buffer);let binary='';
 for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return {kind:'voice',audio:btoa(binary),duration_ms:Math.round(samples.length/RATE*1000)};
}
export function voiceURL(audio){
 return typeof audio==='string'&&audio.length<=1280060&&/^[A-Za-z0-9+/]+={0,2}$/.test(audio)?'data:audio/wav;base64,'+audio:'';
}
// Caller owns cancellation, including during permission request.
export function captureVoice({onProgress,onDone,onError}){
 let stream,context,source,node,muted,closed=false,finishing=false,timeout;
 const cleanup=()=>{
  clearTimeout(timeout);
  if(stream)for(const track of stream.getTracks())track.stop();
  try{source?.disconnect();node?.disconnect();muted?.disconnect();}catch{}
  if(context&&context.state!=='closed')context.close().catch(()=>{});
 };
 function cancel(){if(closed)return;closed=true;cleanup();}
 function error(err){if(closed)return;cancel();onError(err);}
 async function start(){
  try{
   if(!navigator.mediaDevices?.getUserMedia||!globalThis.AudioContext||!globalThis.AudioWorkletNode)throw Error('Gravação indisponível. Use localhost ou HTTPS e um navegador compatível.');
   stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true},video:false});
   if(closed){for(const track of stream.getTracks())track.stop();return false;}
   context=new AudioContext({sampleRate:RATE});
   if(context.sampleRate!==RATE||!context.audioWorklet)throw Error('Este navegador não suporta a gravação de voz necessária.');
   await context.audioWorklet.addModule('/voice-worklet.js');
   if(closed)return false;
   source=context.createMediaStreamSource(stream);
   node=new AudioWorkletNode(context,'ll-voice-capture',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1],channelCount:1});
   muted=context.createGain();muted.gain.value=0;
   node.port.onmessage=event=>{
    if(closed)return;
    if(event.data.type==='progress')onProgress(Math.round(event.data.samples/RATE*1000));
    if(event.data.type==='done'){
     try{const result=encodeWav(event.data.pcm);cancel();onDone(result);}catch(err){error(err);}
    }
   };
   node.onprocessorerror=()=>error(Error('Falha na gravação.'));
   for(const track of stream.getAudioTracks())track.addEventListener('ended',()=>error(Error('Microfone desconectado.')),{once:true});
   source.connect(node);node.connect(muted);muted.connect(context.destination);
   await context.resume();if(closed)return false;
   // Independent wall-clock cap, including suspended processing.
   timeout=setTimeout(finish,VOICE_MAX_MS);
   return true;
  }catch(err){error(err);return false;}
 }
 function finish(){
  if(closed||finishing||!node)return;
  finishing=true;clearTimeout(timeout);node.port.postMessage('finish');
  timeout=setTimeout(()=>error(Error('Não foi possível finalizar a gravação.')),2000);
 }
 return {start,finish,cancel};
}

export function waveform(audio,bars=36){
 if(!voiceURL(audio)||!Number.isInteger(bars)||bars<1||bars>100)return [];
 try{
  const raw=atob(audio),count=Math.floor((raw.length-44)/2);
  if(count<=0)return [];
  const result=Array.from({length:bars},(_,i)=>{
   const start=Math.floor(i*count/bars),end=Math.floor((i+1)*count/bars);let peak=0;
   for(let j=start;j<end;j++){let v=raw.charCodeAt(44+j*2)|(raw.charCodeAt(45+j*2)<<8);if(v>=32768)v-=65536;peak=Math.max(peak,Math.abs(v));}
   return peak/32768;
  });
  return result;
 }catch{return [];}
}
