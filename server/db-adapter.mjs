import pg from 'pg';
// SQL templates are source-code constants. Interpolations are bound values,
// never identifiers or SQL fragments. No heuristic SQL rewriting.
export function sql(strings,...values){
 if(!Array.isArray(strings)||!Object.hasOwn(strings,'raw'))throw TypeError('Use sql como template literal.');
 return {sqlite:strings.join('?'),postgres:strings.reduce((s,p,i)=>s+(i?'$'+i:'')+p,''),values};
}
function safeInteger(value){
 const number=Number(value);
 if(!Number.isSafeInteger(number))throw RangeError('Inteiro PostgreSQL fora do intervalo seguro.');
 return number;
}
const parsers={
 getTypeParser(oid,format){
  if(oid===20&&(format===undefined||format==='text'))return safeInteger;
  return pg.types.getTypeParser(oid,format);
 }
};
function postgresScope(client){
 return {
  async all(query){return (await client.query({text:query.postgres,values:query.values,types:parsers})).rows;},
  async get(query){return (await this.all(query))[0];},
  async run(query){const r=await client.query({text:query.postgres,values:query.values,types:parsers});return {changes:r.rowCount??0};}
 };
}
export function createPostgresAdapter(url,{max=5}={}){
 if(typeof url!=='string'||!/^postgres(?:ql)?:\/\//.test(url))throw Error('DATABASE_URL inválida.');
 const pool=new pg.Pool({connectionString:url,max,connectionTimeoutMillis:4000,statement_timeout:15000,idleTimeoutMillis:10000});
 pool.on('error',()=>{});
 async function checkout(action){
  const client=await pool.connect();
  let destroy=false;
  try{
   await client.query('SET search_path TO livrelocal, pg_catalog');
   return await action(client);
  }catch(error){destroy=true;throw error;}
  finally{client.release(destroy);}
 }
 const adapter={
  dialect:'postgres',
  all:q=>checkout(c=>postgresScope(c).all(q)),
  get:q=>checkout(c=>postgresScope(c).get(q)),
  run:q=>checkout(c=>postgresScope(c).run(q)),
  transaction:(action,{authLock=false}={})=>checkout(async c=>{
   await c.query('BEGIN');
   try{if(authLock)await c.query('SELECT pg_advisory_xact_lock(17381923)');const result=await action(postgresScope(c));await c.query('COMMIT');return result;}
   catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}
  }),
  close:()=>pool.end()
 };
 return adapter;
}
function sqliteScope(db){
 return {
  async all(query){return db.prepare(query.sqlite).all(...query.values);},
  async get(query){return db.prepare(query.sqlite).get(...query.values);},
  async run(query){return {changes:Number(db.prepare(query.sqlite).run(...query.values).changes)};}
 };
}
// Only use on a connection exclusively owned by this adapter. Do not share a
// live legacy synchronous handle with asynchronous transactions.
export function createSQLiteAdapter(db){
 let tail=Promise.resolve(),closed=false;
 const scope=sqliteScope(db);
 function enqueue(action){
  if(closed)return Promise.reject(Error('Banco fechado.'));
  const job=tail.then(action);
  tail=job.catch(()=>{});
  return job;
 }
 return {
  dialect:'sqlite',
  all:q=>enqueue(()=>scope.all(q)),
  get:q=>enqueue(()=>scope.get(q)),
  run:q=>enqueue(()=>scope.run(q)),
  transaction:action=>enqueue(async()=>{
   db.exec('BEGIN IMMEDIATE');
   try{const result=await action(scope);db.exec('COMMIT');return result;}
   catch(e){db.exec('ROLLBACK');throw e;}
  }),
  close:async()=>{if(closed)return;closed=true;await tail;db.close();}
 };
}
