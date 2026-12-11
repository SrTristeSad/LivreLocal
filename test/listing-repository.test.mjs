import {test} from 'node:test';
import {openStore} from '../test-support/store.mjs';
import {createSQLiteAdapter} from '../server/db-adapter.mjs';
import {createLegacyListingRepository,createAsyncListingRepository} from '../server/listing-repository.mjs';
import {exerciseListingRepository} from '../scripts/listing-repository-check.mjs';
test('classificados: regras e transações no SQLite legado',async()=>{
 const db=openStore();
 const scope={run:q=>db.prepare(q.sqlite).run(...q.values),get:q=>db.prepare(q.sqlite).get(...q.values)};
 try{await exerciseListingRepository(createLegacyListingRepository(db),scope);}finally{db.close();}
});
test('classificados: regras e transações no SQLite assíncrono',async()=>{
 const db=createSQLiteAdapter(openStore());
 try{await exerciseListingRepository(createAsyncListingRepository(db),db);}finally{await db.close();}
});
