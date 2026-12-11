import {test} from 'node:test';
import {openStore} from '../test-support/store.mjs';
import {createSQLiteAdapter} from '../server/db-adapter.mjs';
import {createLegacyAuthRepository,createAsyncAuthRepository} from '../server/auth-repository.mjs';
import {exerciseAuthRepository} from '../scripts/auth-repository-check.mjs';
test('legacy SQLite auth repository: atomic account/session, cap and revoke',async()=>{
 const db=openStore();try{await exerciseAuthRepository(createLegacyAuthRepository(db));}finally{db.close();}
});
test('async SQLite auth repository: same shared transaction programs',async()=>{
 const db=createSQLiteAdapter(openStore());try{await exerciseAuthRepository(createAsyncAuthRepository(db));}finally{await db.close();}
});
