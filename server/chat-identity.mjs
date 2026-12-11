export function normalizeDisplayName(value){
 if(typeof value!=='string')throw Object.assign(Error('Nome inválido.'),{status:400});
 const name=value.normalize('NFC').trim().replace(/\s+/g,' ');
 if(name.length>40||/[\p{Cc}\p{Cf}]/u.test(name))throw Object.assign(Error('Use um apelido de até 40 caracteres, sem caracteres de controle.'),{status:400});
 return name||null;
}
