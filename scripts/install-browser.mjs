import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {chromium} from 'playwright';
import {makeServer} from '../test-support/index.mjs';
const key=randomBytes(32).toString('hex'),server=makeServer({webSetup:true,installKey:key});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
let browser;
try{
 browser=await chromium.launch({headless:true});
 const page=await browser.newPage({viewport:{width:390,height:844}});
 await page.goto(base+'/');await page.waitForURL('**/install');
 await page.getByLabel('Chave de instalação',{exact:true}).fill(key);
 await page.getByLabel('Nome do administrador',{exact:true}).fill('Admin Teste');
 await page.getByLabel('E-mail',{exact:true}).fill('install@example.test');
 await page.getByLabel('Senha',{exact:true}).fill('test-password-123');
 await page.getByLabel('Confirmar senha',{exact:true}).fill('test-password-123');
 await page.getByRole('button',{name:'Instalar LivreLocal',exact:true}).click();
 await page.getByText('Instalação concluída. Entre com a conta administrativa criada.',{exact:true}).waitFor();
 await page.getByRole('link',{name:'Entrar no LivreLocal',exact:true}).click();
 await page.getByLabel('E-mail',{exact:true}).fill('install@example.test');
 await page.getByLabel('Senha (mínimo de 12 caracteres)',{exact:true}).fill('test-password-123');
 await page.getByRole('button',{name:'Entrar',exact:true}).click();
 await page.getByRole('link',{name:'Moderação',exact:true}).waitFor();
 await page.goto(base+'/install');
 await page.getByText('Instalação já concluída. Não é possível reinstalar por esta página.',{exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Instalar LivreLocal',exact:true}).count(),0);
 console.log('Browser setup: formulário, criação do moderador e bloqueio aprovados.');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
