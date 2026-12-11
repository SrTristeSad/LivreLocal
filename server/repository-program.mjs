// A program yields source-controlled, parameterized SQL operations. Legacy
// SQLite executes synchronously; the PostgreSQL adapter pins transactions.
export const get=q=>({op:'get',q}),all=q=>({op:'all',q}),run=q=>({op:'run',q});
function driveSync(db,program){
 let step=program.next();
 while(!step.done){
  const {op,q}=step.value;
  step=program.next(db.prepare(q.sqlite)[op](...q.values));
 }
 return step.value;
}
async function driveAsync(db,program){
 let step=program.next();
 while(!step.done){const {op,q}=step.value;step=program.next(await db[op](q));}
 return step.value;
}
export function legacyExecutor(db){
 return (program,write=false)=>{
  if(!write)return driveSync(db,program);
  db.exec('BEGIN IMMEDIATE');
  try{const result=driveSync(db,program);db.exec('COMMIT');return result;}
  catch(error){db.exec('ROLLBACK');throw error;}
 };
}
export function asyncExecutor(adapter){
 // All transitional repository mutations serialize under one advisory lock.
 // This is deliberately conservative until the remaining modules are ported.
 return (program,write=false)=>write?adapter.transaction(tx=>driveAsync(tx,program),{authLock:true}):driveAsync(adapter,program);
}
