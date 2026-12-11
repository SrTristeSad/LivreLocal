import {test} from 'node:test';
import {openStore} from '../test-support/store.mjs';
import {createSQLiteAdapter} from '../server/db-adapter.mjs';
import {createAsyncConversationRepository} from '../server/conversation-repository.mjs';
import {exerciseMessageRepository} from '../scripts/message-repository-check.mjs';
test('fila temporária: permissões pelo repositório assíncrono, mídia, ACK e bloqueio',async()=>{
 const db=createSQLiteAdapter(openStore());
 try{await exerciseMessageRepository(createAsyncConversationRepository(db),db);}finally{await db.close();}
});
