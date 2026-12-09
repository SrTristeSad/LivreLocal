class VoiceCapture extends AudioWorkletProcessor {
 constructor(){
  super();
  this.samples=new Int16Array(16000*30);
  this.count=0;this.done=false;this.nextProgress=1600;
  this.port.onmessage=event=>{if(event.data==='finish')this.finish();};
 }
 finish(){
  if(this.done)return;this.done=true;
  const pcm=this.samples.slice(0,this.count);
  this.port.postMessage({type:'done',pcm:pcm.buffer},[pcm.buffer]);
 }
 process(inputs){
  if(this.done)return true;
  const channel=inputs[0]?.[0];
  if(!channel)return true;
  for(let i=0;i<channel.length&&this.count<this.samples.length;i++){
   const value=Math.max(-1,Math.min(1,channel[i]));
   this.samples[this.count++]=Math.round(value<0?value*32768:value*32767);
  }
  if(this.count>=this.nextProgress){this.port.postMessage({type:'progress',samples:this.count});this.nextProgress=this.count+1600;}
  if(this.count>=this.samples.length)this.finish();
  return true;
 }
}
registerProcessor('ll-voice-capture',VoiceCapture);
