import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateVoice} from '../server/voice.mjs';
import {encodeWav} from '../web/voice.js';
test('WAV mono: valida formato, calcula duração e rejeita metadados ou tamanho inválido',()=>{
 const clip=encodeWav(new Int16Array(16000).buffer);
 assert.equal(clip.duration_ms,1000);assert.equal(validateVoice(clip.audio).duration_ms,1000);
 const bad=Buffer.from(clip.audio,'base64');bad.writeUInt16LE(2,22);
 assert.throws(()=>validateVoice(bad.toString('base64')),{status:400});
 assert.throws(()=>validateVoice('invalid!'),{status:400});
 assert.throws(()=>validateVoice(encodeWav(new Int16Array(480001).buffer).audio),{status:400});
 assert.throws(()=>validateVoice(encodeWav(new Int16Array(0).buffer).audio),{status:400});
});
