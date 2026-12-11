import {test} from 'node:test';
import {openStore} from '../test-support/store.mjs';
import {createSQLiteAdapter} from '../server/db-adapter.mjs';
import {createAsyncDeviceRepository} from '../server/device-repository.mjs';
import {exerciseSealedRepository} from '../scripts/sealed-repository-check.mjs';
test('fila cifrada assíncrona: consentimento, mídia, entrega, replay e revogação',async()=>{
 const db=createSQLiteAdapter(openStore());
 try{await exerciseSealedRepository(createAsyncDeviceRepository(db),db);}finally{await db.close();}
});
