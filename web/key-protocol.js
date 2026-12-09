// Versioned enrollment transcript, not a message-encryption protocol.
export const KEY_VERSION='livrelocal-device-enrollment-v1';
export function publicPart(key){
 return {kty:key.kty,crv:key.crv,x:key.x,y:key.y};
}
export function keyTranscript(session,nonce,signing,agreement){
 return JSON.stringify([KEY_VERSION,session,nonce,publicPart(signing),publicPart(agreement)]);
}
export function fingerprintTranscript(signing,agreement){
 return JSON.stringify([KEY_VERSION,publicPart(signing),publicPart(agreement)]);
}
