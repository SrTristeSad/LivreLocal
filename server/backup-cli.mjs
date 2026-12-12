import {fileURLToPath} from 'node:url';
import {backupDatabase} from './backup.mjs';
try{
 if(process.argv.length!==3)throw Error('Uso: bash gerenciar.sh backup DIRETORIO_PRIVADO');
 if(process.getuid?.()===0)throw Error('Execute como usuário sem privilégios.');
 const path=await backupDatabase({connection:process.env.DATABASE_URL,directory:process.argv[2],projectRoot:fileURLToPath(new URL('../',import.meta.url))});
 console.log('Backup concluído: '+path);
}catch{console.error('Backup não concluído. Confira o diretório privado, DATABASE_URL local e pg_dump/pg_restore compatíveis.');process.exitCode=1;}
