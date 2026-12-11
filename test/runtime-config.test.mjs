import {test} from 'node:test';
import assert from 'node:assert/strict';
import {requireServices} from '../server/runtime-config.mjs';
import {makePostgresServer} from '../server/index.mjs';
import {readFileSync,readdirSync} from 'node:fs';
test('runtime requires both external services and rejects the old database mode',async()=>{
 const env={DATABASE_URL:'postgresql://example:example@127.0.0.1:5432/example',REDIS_URL:'redis://127.0.0.1:6379/0'};
 assert.doesNotThrow(()=>requireServices(env));
 assert.throws(()=>requireServices({...env,LL_DATABASE:'sqlite'}));
 assert.throws(()=>requireServices({...env,DATABASE_URL:''}));
 assert.throws(()=>requireServices({...env,REDIS_URL:''}));
 await assert.rejects(makePostgresServer({databaseURL:env.DATABASE_URL}),/obrigatórios/);
 await assert.rejects(makePostgresServer({redisURL:env.REDIS_URL}),/obrigatórios/);
 for(const path of readdirSync(new URL('../server/',import.meta.url)).filter(p=>p.endsWith('.mjs'))){
  const source=readFileSync(new URL('../server/'+path,import.meta.url),'utf8');
  assert.doesNotMatch(source,/node:sqlite|from ['"].*store\.mjs|test-support|import-legacy|createSQLiteAdapter|legacyExecutor/);
 }
});
