import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {makePostgresServer} from '../server/index.mjs';
import {createPostgresAdapter,sql} from '../server/db-adapter.mjs';

const dir=mkdtempSync(join(tmpdir(),'ll-browser-'));
if((process.env.LL_TEST_DISPOSABLE_POSTGRES!=='1'||new URL(process.env.DATABASE_URL).pathname!=='/livrelocal_runtime_test'))throw Error('Use apenas PostgreSQL de teste descartável.');
const server=await makePostgresServer({databaseURL:process.env.DATABASE_URL,redisURL:process.env.REDIS_URL,webSetup:true});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const db=createPostgresAdapter(process.env.DATABASE_URL),base='http://127.0.0.1:'+server.address().port;
let browser;
const pages=[],errors=[];
async function waitText(page,text){await page.getByText(text,{exact:true}).first().waitFor({timeout:20000});}
async function open(page,hash){await page.goto(base+'/#'+hash);}
async function call(page,path,method='GET',data){
 const res=await page.context().request.fetch(base+'/api'+path,{method,headers:{origin:base},...(data!==undefined?{data}:{})});
 const result=await res.json();
 assert.ok(res.ok(),method+' '+path+': '+res.status()+' '+JSON.stringify(result));return result;
}
async function account(email,name){
 const context=await browser.newContext({viewport:{width:1280,height:850}});
 const page=await context.newPage();pages.push(page);page.on('pageerror',e=>errors.push(e.message));
 page.on('dialog',d=>d.accept());
 await open(page,'cadastro');
 await page.getByLabel('E-mail',{exact:true}).fill(email);
 await page.getByLabel('Senha (mínimo de 12 caracteres)',{exact:true}).fill('teste-local-12345');
 await page.getByRole('button',{name:'Cadastrar',exact:true}).click();
 await waitText(page,'Minha conta');
 await page.getByLabel('Nome de exibição').fill(name);
 await page.getByRole('button',{name:'Salvar nome',exact:true}).click();await waitText(page,'Nome salvo.');
 return page;
}
async function generate(page){
 await open(page,'dispositivos');
 await page.getByRole('button',{name:'Gerar chaves neste navegador',exact:true}).click();
 await waitText(page,'Chaves locais correspondem ao registro desta sessão.');
 return (await call(page,'/me/keys')).key.fingerprint;
}
async function pin(page,id,fingerprint){
 await open(page,'chat/'+id);
 await waitText(page,'Conversa autorizada');
 await page.locator('summary[aria-label="Opções da conversa"]').click();
 await page.getByRole('button',{name:'Códigos de segurança',exact:true}).click();
 await page.getByLabel('Código SHA-256 do contato').fill(fingerprint);
 await page.getByRole('button',{name:'Conferir código',exact:true}).click();
 await waitText(page,'Código conferido neste navegador.');
 await page.getByRole('button',{name:'Fechar',exact:true}).click();
}
async function activate(page,id){
 await open(page,'chat-cifrado/'+id);
 await page.getByRole('button',{name:'Aceitar canal experimental',exact:true}).click();
}
try{
 browser=await chromium.launch({headless:true});
 const guest=await browser.newPage();
 await open(guest,'politica-imagem');
 await waitText(guest,'Política de direitos de imagem');
 await guest.getByRole('link',{name:'Solicitar retirada de imagem',exact:true}).click();
 await guest.getByLabel('E-mail para retorno').fill('third-party@example.test');
 await guest.getByLabel('Referência do conteúdo').fill('referência de teste');
 await guest.getByLabel('Descrição do pedido').fill('Pedido de homologação sem conta.');
 await guest.getByRole('checkbox').check();
 await guest.getByRole('button',{name:'Enviar solicitação',exact:true}).click();
 await waitText(guest,'Solicitação recebida');await guest.close();
 const a=await account('ana@example.test','Ana Teste');
 const b=await account('beto@example.test','Beto Teste');
 const m=await account('mod@example.test','Moderador Teste');
 const mod=(await call(m,'/me')).account.id;
 await db.run(sql`INSERT INTO moderators(account_id) VALUES (${mod})`);
 await open(b,'novo/amizades');
 await b.getByLabel('Título',{exact:true}).fill('Amizade de teste');
 await b.getByLabel('Estado',{exact:true}).selectOption('BA');
 await b.getByLabel('Cidade',{exact:true}).fill('Salvador');
 await b.getByLabel('Descrição',{exact:true}).fill('Anúncio fictício para teste local.');
 await b.getByRole('button',{name:'Enviar para análise',exact:true}).click();
 await waitText(b,'Aguardando moderação');
 await open(m,'moderacao');await m.reload();
 await m.getByRole('button',{name:'Aprovar',exact:true}).click();
 await waitText(m,'Nenhum anúncio pendente.');
 await open(a,'amizades');
 await a.getByRole('button',{name:'Conversar',exact:true}).click();
 await a.waitForURL('**/#mensagens');
 const conv=(await call(a,'/conversations')).items[0].id;
 await open(b,'mensagens');
 await b.getByRole('button',{name:'Aceitar',exact:true}).click();
 await b.getByRole('link',{name:'Abrir chat comum com Ana Teste',exact:true}).waitFor();
 await open(a,'chat/'+conv);await open(b,'chat/'+conv);
 await waitText(a,'Conversa autorizada');await waitText(b,'Conversa autorizada');
 const ordinary='Mensagem comum de teste';
 await a.getByRole('textbox',{name:'Mensagem',exact:true}).fill(ordinary);
 await a.getByRole('button',{name:'Enviar mensagem',exact:true}).click();
 await waitText(b,ordinary);
 await a.locator('.chat-receipt.delivered').first().waitFor({timeout:20000});
 const fpA=await generate(a),fpB=await generate(b);
 await pin(a,conv,fpB);await pin(b,conv,fpA);
 await activate(a,conv);await activate(b,conv);
 await a.getByRole('textbox',{name:'Mensagem cifrada',exact:true}).waitFor({timeout:20000});
 await b.getByRole('textbox',{name:'Mensagem cifrada',exact:true}).waitFor({timeout:20000});
 // Polling may temporarily own the channel lock; repeat only when the draft
 // remains unsent. The same UI handler clears the draft after local commit.
 const sealed='Mensagem cifrada de teste';
 const draft=a.getByRole('textbox',{name:'Mensagem cifrada',exact:true});
 await draft.fill(sealed);
 for(let attempt=0;attempt<10&&await draft.inputValue();attempt++){
  await a.getByRole('button',{name:'Enviar cifrada',exact:true}).click();
  await a.waitForTimeout(250);
 }
 await waitText(b,sealed);
 await waitText(a,'Você · recebida ✓✓');
 await a.reload();await waitText(a,sealed);
 assert.equal(await a.getByText(ordinary,{exact:true}).count(),0);
 await a.setViewportSize({width:390,height:844});
 await a.locator('.sealed-chat-shell').waitFor();
 assert.ok(await a.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Horizontal page overflow on mobile');
 assert.deepEqual(errors,[],'Uncaught browser errors');
 console.log('Browser smoke: cadastro, moderação, chat comum, chaves e entrega cifrada aprovados.');
}catch(error){
 const target=process.env.LL_BROWSER_ARTIFACTS||join(process.cwd(),'browser-artifacts');mkdirSync(target,{recursive:true});
 for(const [i,page] of pages.entries())await page.screenshot({path:join(target,'page-'+i+'.png'),fullPage:true}).catch(()=>{});
 console.error('Erros do navegador:',errors);
 throw error;
}finally{
 await browser?.close();await new Promise(resolve=>server.close(resolve));await db.close();rmSync(dir,{recursive:true,force:true});
}
