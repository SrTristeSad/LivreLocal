// Coalesce concurrent probes; a hung dependency cannot spawn unbounded
// background queries. A timeout reports not-ready without releasing that slot.
export function createReadiness({postgres,redis,ttl=1000,timeout=1800,clock=()=>performance.now()}){
 let pending=null,cached=false,checkedAt=-Infinity;
 return async function ready(){
  if(clock()-checkedAt<ttl)return cached;
  if(!pending){
   pending=Promise.allSettled([
    Promise.resolve().then(postgres),
    Promise.resolve().then(redis)
   ]).then(results=>{
    cached=results.every(r=>r.status==='fulfilled'&&r.value===true);
    checkedAt=clock();
    return cached;
   }).finally(()=>{pending=null;});
  }
  let timer;
  try{
   return await Promise.race([pending,new Promise(resolve=>{
    timer=setTimeout(()=>{cached=false;checkedAt=clock();resolve(false);},timeout);
   })]);
  }finally{clearTimeout(timer);}
 };
}
