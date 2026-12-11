import {test} from 'node:test';
import {openStore} from '../test-support/store.mjs';
import {createSQLiteAdapter} from '../server/db-adapter.mjs';
import {createLegacyCommunityRepository,createAsyncCommunityRepository} from '../server/community-repository.mjs';
import {exerciseCommunityRepository} from '../scripts/community-repository-check.mjs';
test('mural: repositório compartilhado no SQLite legado',async()=>{
 const db=openStore(),scope={run:q=>db.prepare(q.sqlite).run(...q.values),get:q=>db.prepare(q.sqlite).get(...q.values)};
 try{await exerciseCommunityRepository(createLegacyCommunityRepository(db),scope);}finally{db.close();}
});
test('mural: repositório compartilhado no SQLite assíncrono',async()=>{
 const db=createSQLiteAdapter(openStore());
 try{await exerciseCommunityRepository(createAsyncCommunityRepository(db),db);}finally{await db.close();}
});
