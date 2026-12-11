import {test} from 'node:test';
import {openStore} from '../test-support/store.mjs';
import {createSQLiteAdapter} from '../server/db-adapter.mjs';
import {createAsyncDeviceRepository} from '../server/device-repository.mjs';
import {exerciseDeviceRepository} from '../scripts/device-repository-check.mjs';
test('chaves e consentimentos: SQLite assíncrono, prova de posse e revogação',async()=>{
 const db=createSQLiteAdapter(openStore());
 try{await exerciseDeviceRepository(createAsyncDeviceRepository(db),db);}finally{await db.close();}
});
