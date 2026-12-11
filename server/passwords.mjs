import {randomBytes,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
const derive=promisify(scrypt);
const FORMAT=/^[a-f0-9]{32}:[a-f0-9]{128}$/;
const DUMMY='0'.repeat(32)+':'+'0'.repeat(128);
export async function passwordHash(password){
 const salt=randomBytes(16).toString('hex');
 return salt+':'+(await derive(password,salt,64)).toString('hex');
}
export async function checkPassword(password,stored){
 // Unknown accounts and corrupt hashes use the same KDF cost.
 const valid=typeof stored==='string'&&FORMAT.test(stored);
 const [salt,expected]=(valid?stored:DUMMY).split(':');
 const equal=timingSafeEqual(await derive(password,salt,64),Buffer.from(expected,'hex'));
 return valid&&equal;
}
