// Parameterized repository operations; PostgreSQL pins transactions.
export const get=q=>({op:'get',q}),all=q=>({op:'all',q}),run=q=>({op:'run',q});
async function driveAsync(db,program){
 let step=program.next();
 while(!step.done){const {op,q}=step.value;step=program.next(await db[op](q));}
 return step.value;
}
export function asyncExecutor(adapter){
 // Repository mutations serialize under one advisory lock; review contention before scaling.
 return (program,write=false)=>write?adapter.transaction(tx=>driveAsync(tx,program),{authLock:true}):driveAsync(adapter,program);
}
