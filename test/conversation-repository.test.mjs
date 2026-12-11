import {test} from 'node:test';
import {openStore} from '../test-support/store.mjs';
import {createSQLiteAdapter} from '../server/db-adapter.mjs';
import {createLegacyConversationRepository,createAsyncConversationRepository} from '../server/conversation-repository.mjs';
import {exerciseConversationRepository} from '../scripts/conversation-repository-check.mjs';
test('conversas: repositório compartilhado no SQLite legado',async()=>{
 const db=openStore(),scope={run:q=>db.prepare(q.sqlite).run(...q.values),get:q=>db.prepare(q.sqlite).get(...q.values)};
 try{await exerciseConversationRepository(createLegacyConversationRepository(db),scope);}finally{db.close();}
});
test('conversas: repositório compartilhado no SQLite assíncrono',async()=>{
 const db=createSQLiteAdapter(openStore());
 try{await exerciseConversationRepository(createAsyncConversationRepository(db),db);}finally{await db.close();}
});
