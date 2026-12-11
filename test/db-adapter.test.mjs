import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sql} from '../server/db-adapter.mjs';
test('PostgreSQL: parâmetros não interpolam dados em SQL',()=>{
 const input="' OR 1=1 --",q=sql`SELECT '?' AS literal, ${input} AS value, ${42} AS n`;
 assert.equal(q.postgres,"SELECT '?' AS literal, $1 AS value, $2 AS n");
 assert.deepEqual(q.values,[input,42]);
 assert.deepEqual(Object.keys(q).sort(),['postgres','values']);
});
