import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deviceLabel} from '../server/session-devices.mjs';
test('rótulos de dispositivos não armazenam agente bruto',()=>{
 assert.equal(deviceLabel('Mozilla/5.0 (Linux; Android 14) Chrome/123.0'),'Chrome · Android');
});
