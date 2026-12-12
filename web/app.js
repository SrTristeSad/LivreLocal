import {IMAGE_POLICY_VERSION,IMAGE_DECLARATION,IMAGE_RULES} from '/image-policy.js';
import {packSealedContent,unpackSealedContent,validateSealedMedia,MAX_SEALED_PHOTO} from '/sealed-content.js';
import {saveEnvelope,readEnvelopes,pruneEnvelopes,markAccepted,applySealedReceipts,clearSealedRoom,deleteSealedMessage} from '/sealed-storage.js';
import {verifyPeerKey,sealMessage,openMessage,openSentMessage} from '/message-crypto.js';
import {getPin,confirmPin,forgetPin,prunePins} from '/peer-trust.js';
import {localDeviceKey,prepareIdentity,identityFingerprint,signEnrollment} from '/device-keys.js';
import {captureVoice,voiceClock,voiceURL,waveform} from '/voice.js';
import {stickers,emojis} from '/stickers.js';
import {saveLocal,localMessages,localThreads,clearLocal,applyReceipts,deleteLocalMessage} from '/chat-storage.js';
const app=document.querySelector('#app');
const nav=document.querySelector('#account-nav');
const enabled=new Set(['amizades','companhia','hobbies']);
const ufs='AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');
let categories=[], account=null, revision=0;
let disposeChat=()=>{};
let availability='offline', presenceTimer=null, listingTimer=null, presenceQueue=Promise.resolve(), presenceEpoch=0;
let soundContext=null,soundOwner=null,soundBaseline=false,lastChime=0;
let inboxTimer=null,inboxEpoch=0,inboxBusy=false,inboxCounts=new Map(),inboxTotal=0,sealedCounts=new Map(),sealedTotal=0;
let inboxAvailable=false,sealedAvailable=false;
function openingPreference(user){
 try{return localStorage.getItem('ll-chat-opening:'+user)==='sealed'?'sealed':'ordinary';}catch{return 'ordinary';}
}
function saveOpeningPreference(user,value){
 if(!['ordinary','sealed'].includes(value))throw Error('Preferência inválida.');
 localStorage.setItem('ll-chat-opening:'+user,value);
}
function preferredChat(id,user){
 return (openingPreference(user)==='sealed'?'chat-cifrado/':'chat/')+id;
}
async function enableMessageSound(){
 if(!account)return false;
 const owner=account.id;
 try{
  if(!globalThis.AudioContext)throw Error('Áudio indisponível.');
  if(!soundContext||soundContext.state==='closed')soundContext=new AudioContext();
  await soundContext.resume();
  if(account?.id!==owner){disableMessageSound();return false;}
  soundOwner=owner;soundBaseline=false;lastChime=0;return true;
 }catch{return false;}
}
function disableMessageSound(){
 soundOwner=null;soundBaseline=false;
 if(soundContext){soundContext.close().catch(()=>{});soundContext=null;}
}
function chime(){
 if(soundOwner!==account?.id||soundContext?.state!=='running'||Date.now()-lastChime<1500)return;
 lastChime=Date.now();const ctx=soundContext,start=ctx.currentTime;
 for(const [i,freq] of [660,880].entries()){
  const osc=ctx.createOscillator(),gain=ctx.createGain(),t=start+i*.09;
  osc.type='sine';osc.frequency.value=freq;gain.gain.setValueAtTime(0,t);gain.gain.linearRampToValueAtTime(.035,t+.012);gain.gain.exponentialRampToValueAtTime(.001,t+.11);
  osc.connect(gain);gain.connect(ctx.destination);osc.start(t);osc.stop(t+.12);
  osc.onended=()=>{osc.disconnect();gain.disconnect();};
 }
}
function updateInboxBadges(){
 const total=(inboxAvailable?inboxTotal:0)+(sealedAvailable?sealedTotal:0);
 document.title=total?'('+total+') LivreLocal':'LivreLocal';
 for(const node of document.querySelectorAll('[data-inbox-total]')){node.hidden=!total;node.textContent=String(total);}
 for(const node of document.querySelectorAll('[data-inbox-thread]')){const n=inboxAvailable?(inboxCounts.get(node.dataset.inboxThread)||0):0;node.hidden=!n;node.textContent=String(n);}
 for(const node of document.querySelectorAll('[data-sealed-thread]')){const n=sealedAvailable?(sealedCounts.get(node.dataset.sealedThread)||0):0;node.hidden=!n;node.textContent=String(n);}
 for(const node of document.querySelectorAll('[data-inbox-summary]')){
  node.textContent='Comum: '+(inboxAvailable?inboxTotal:'indisponível')+' · Cifrado: '+(sealedAvailable?sealedTotal:'indisponível')+' · Aguardando recebimento';
 }
}
function inboxBadge(id){
 const badge=el('span',undefined,'msg-unread');
 badge.hidden=true;if(id)badge.dataset.inboxThread=id;else badge.dataset.inboxTotal='1';
 badge.setAttribute('aria-label','Mensagens aguardando recebimento');return badge;
}
function sealedBadge(id){
 const badge=el('span',undefined,'msg-unread sealed-unread');badge.hidden=true;badge.dataset.sealedThread=id;
 badge.setAttribute('aria-label','Mensagens cifradas aguardando recebimento');return badge;
}
async function pollInbox(){
 if(!account||inboxBusy||document.hidden)return;
 const id=account.id,epoch=inboxEpoch;inboxBusy=true;
 try{
  const [ordinary,sealed]=await Promise.allSettled([api('/conversations/inbox'),api('/conversations/sealed-inbox')]);
  if(epoch!==inboxEpoch||account?.id!==id)return;
  if([ordinary,sealed].some(r=>r.status==='rejected'&&r.reason?.status===401)){expireLocalSession();return;}
  let increased=false;
  if(ordinary.status==='fulfilled'){
   const data=ordinary.value;
   if(inboxAvailable&&data.items.some(i=>i.pending>(inboxCounts.get(i.id)||0)))increased=true;
   inboxTotal=data.total;inboxCounts=new Map(data.items.map(i=>[i.id,i.pending]));inboxAvailable=true;
  }else inboxAvailable=false;
  if(sealed.status==='fulfilled'){
   const data=sealed.value;
   if(sealedAvailable&&data.items.some(i=>i.pending>(sealedCounts.get(i.id)||0)))increased=true;
   sealedTotal=data.total;sealedCounts=new Map(data.items.map(i=>[i.id,i.pending]));sealedAvailable=true;
  }else sealedAvailable=false;
  if(soundBaseline&&increased)chime();soundBaseline=true;
  updateInboxBadges();
 }finally{if(epoch===inboxEpoch)inboxBusy=false;}
}
function stopInbox(){disableMessageSound();clearInterval(inboxTimer);inboxTimer=null;inboxEpoch++;inboxBusy=false;inboxCounts=new Map();inboxTotal=0;sealedCounts=new Map();sealedTotal=0;inboxAvailable=sealedAvailable=false;updateInboxBadges();}
function startInbox(){stopInbox();inboxTimer=setInterval(pollInbox,8000);pollInbox();}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)pollInbox();});
const statusLabels={available:'Online — disponível',busy:'Online — indisponível',offline:'Offline'};
function stopPresence(){stopInbox();clearInterval(presenceTimer);presenceTimer=null;presenceEpoch++;availability='offline';}
function sendPresence(){
 const epoch=presenceEpoch, userId=account?.id, state=availability;
 if(!userId)return Promise.resolve();
 const job=presenceQueue.catch(()=>{}).then(async()=>{
  if(epoch!==presenceEpoch||account?.id!==userId)return;
  return api('/me/presence',{method:'POST',data:{state}});
 });
 presenceQueue=job;return job;
}
function startPresence(){
 startInbox();clearInterval(presenceTimer);
 presenceTimer=setInterval(()=>{if(account&&availability!=='offline'&&!document.hidden)sendPresence().catch(()=>{});},20000);
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&account&&availability!=='offline')sendPresence().catch(()=>{});});
function el(tag,text,cls){const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;return node;}
function link(text,href,cls){const node=el('a',text,cls);node.href=href;return node;}
function button(text,action){const node=el('button',text);node.type='button';node.onclick=action;return node;}
function select(options,label){const node=el('select');node.setAttribute('aria-label',label);for(const item of options){const [value,title]=Array.isArray(item)?item:[item,item];const opt=el('option',title);opt.value=value;node.append(opt);}return node;}
function field(label,control){const wrap=el('label',undefined,'field');wrap.append(el('span',label),control);return wrap;}
function input(type,max,required=true){const node=el('input');node.type=type;node.maxLength=max;node.required=required;return node;}
function status(){const node=el('p',undefined,'feedback');node.setAttribute('role','status');return node;}
function formButton(form,text,fn,feedback){const submit=el('button',text,'primary');submit.type='submit';form.append(submit,feedback);form.onsubmit=async e=>{e.preventDefault();submit.disabled=true;feedback.textContent='Processando...';try{await fn();}catch(error){feedback.textContent=error.message;}finally{submit.disabled=false;}};}
async function api(path,{method='GET',data,signal}={}){
 const res=await fetch('/api'+path,{method,credentials:'same-origin',signal,...(data!==undefined?{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})});
 const value=await res.json();if(!res.ok)throw Object.assign(Error(value.error||'Falha na comunicação.'),{status:res.status});return value;
}
async function refreshAccount(){try{account=(await api('/me')).account;}catch(error){if(error.status===401)account=null;else throw error;}updateNav();if(account)startPresence();}
function expireLocalSession(){
 disposeChat();stopPresence();account=null;updateNav();location.hash='entrar';render();
 const warning=el('p','Sua sessão foi encerrada ou expirou. Entre novamente.','session-warning');app.prepend(warning);
}
function updateNav(){
 nav.replaceChildren();
 if(account){nav.append(link('Minha conta','#conta'));if(account.moderator)nav.append(link('Moderação','#moderacao'));const logout=button('Sair',async()=>{logout.disabled=true;try{disposeChat();stopPresence();await presenceQueue.catch(()=>{});await api('/auth/logout',{method:'POST'});account=null;updateNav();location.hash='inicio';render();}catch(error){alert(error.message);}finally{logout.disabled=false;}});nav.append(logout);}
 else nav.append(link('Entrar','#entrar'),link('Cadastro','#cadastro','primary'));
}
function auth(mode){
 const isRegister=mode==='cadastro';const form=el('form',undefined,'panel form');const email=input('email',254);email.autocomplete='email';const password=input('password',128);password.minLength=12;password.autocomplete=isRegister?'new-password':'current-password';
 form.append(el('h1',isRegister?'Criar conta':'Entrar'),field('E-mail',email),field('Senha (mínimo de 12 caracteres)',password));
 if(isRegister)form.append(el('small','Cadastro local de teste. A verificação de e-mail ainda não está disponível.'));
 formButton(form,isRegister?'Cadastrar':'Entrar',async()=>{account=await api('/auth/'+(isRegister?'register':'login'),{method:'POST',data:{email:email.value,password:password.value}});stopPresence();startPresence();updateNav();location.hash='conta';},status());
 app.append(form,link(isRegister?'Já tenho conta':'Criar uma conta',isRegister?'#entrar':'#cadastro'));
}
function gate(){app.append(el('p','Entre na sua conta para continuar.'),link('Entrar','#entrar','primary'));}
function listingCard(item,own=false,publicCard=false){
 const card=el('article',undefined,'card');const photo=el('div',undefined,'photo');card.append(photo,el('h2',item.title),el('small',item.city+' · '+item.state),el('p',item.description),el('small','Válido até '+new Date(item.expires_at).toLocaleString('pt-BR')));
 if(item.has_photo){
 const image=el('img');image.alt='Foto do anúncio';image.loading='lazy';image.decoding='async';image.src='/api/listings/'+encodeURIComponent(item.id)+'/photo';image.onerror=()=>image.remove();photo.append(image);
 }
 if(Object.hasOwn(statusLabels,item.presence)){
 const indicator=el('span',undefined,'status '+item.presence);
 indicator.setAttribute('aria-hidden','true');photo.append(indicator);
 card.append(el('p',statusLabels[item.presence],'presence-label'));
 }
 if(own)card.append(el('p',({pending:'Aguardando moderação',approved:'Aprovado',rejected:'Rejeitado'})[item.moderation]||'Estado desconhecido'));
 if(publicCard&&item.has_photo)card.append(link('Solicitar retirada de imagem','#direitos-imagem/'+item.id));
 if(publicCard&&account&&!item.own){
  const controls=el('div',undefined,'toolbar');
  const invite=button(item.presence==='busy'?'Indisponível':'Conversar',async()=>{
   invite.disabled=true;
   try{await api('/conversations',{method:'POST',data:{listing_id:item.id}});location.hash='mensagens';}
   catch(error){alert(error.message);invite.disabled=false;}
  });
  invite.disabled=item.presence==='busy';controls.append(invite);
  controls.append(button('Denunciar',()=>{location.hash='denunciar/'+item.id;}));
  controls.append(button('Bloquear',async()=>{
   if(!confirm('Bloquear esta conta? Os anúncios entre vocês serão ocultados enquanto estiverem autenticados.'))return;
   try{await api('/listings/'+item.id+'/block',{method:'POST'});render();}catch(error){alert(error.message);}
  }));
  card.append(controls);
 }
 return card;
}
const imageReasons=[['unauthorized','Uso de imagem sem autorização'],['impersonation','Identidade falsa'],['intimate','Imagem íntima sem consentimento'],['minor','Imagem de menor de idade'],['copyright','Direitos autorais'],['other','Outro uso indevido']];
function imagePolicy(){
 const section=el('section',undefined,'panel form');
 section.append(el('h1','Política de direitos de imagem'),el('small','Versão '+IMAGE_POLICY_VERSION));
 const rules=el('ul');
 for(const rule of IMAGE_RULES)rules.append(el('li',rule));
 section.append(rules,link('Solicitar retirada de imagem','#direitos-imagem','primary'));
 app.append(section);
}
function imageNotice(reference=''){
 const form=el('form',undefined,'panel form'),email=input('email',254),ref=input('text',200),role=select([['self','Sou a pessoa retratada ou titular do direito'],['representative','Represento a pessoa ou titular'],['other','Estou comunicando uma possível violação']],'Legitimidade'),reason=select(imageReasons,'Motivo'),detail=el('textarea'),confirmNotice=el('input');
 ref.value=reference;ref.placeholder='ID do anúncio ou referência da mensagem';
 detail.required=true;detail.minLength=10;detail.maxLength=1500;detail.rows=5;
 confirmNotice.type='checkbox';confirmNotice.required=true;
 form.append(el('h1','Solicitar retirada de imagem'),el('p','Não é necessário ter conta no LivreLocal. Informe uma referência que permita localizar o conteúdo e explicar por que o uso é irregular. Não envie fotos íntimas, documentos ou outros dados sensíveis.'),field('E-mail para retorno',email),field('Referência do conteúdo',ref),field('Sua relação com a imagem',role),field('Motivo',reason),field('Descrição do pedido',detail),field('Confirmo que apresento este pedido de boa-fé e que os dados fornecidos podem ser utilizados na análise.',confirmNotice),link('Leia a política de direitos de imagem','#politica-imagem'));
 formButton(form,'Enviar solicitação',async()=>{
  const result=await api('/image-notices',{method:'POST',data:{email:email.value,reference:ref.value,role:role.value,reason:reason.value,detail:detail.value,confirm:confirmNotice.checked}});
  form.replaceChildren(el('h1','Solicitação recebida'),el('p','Protocolo: '+result.id),el('small','Guarde este protocolo. A análise é feita pela equipe; o envio não comprova a violação nem garante remoção imediata.'),link('Voltar ao início','#inicio'));
 },status());app.append(form);
}
async function imageNotices(current){
 if(!account?.moderator)return gate();
 app.append(el('h1','Direitos de imagem — solicitações'),el('p','Verifique a legitimidade, a referência e o risco do pedido. Priorize imagens íntimas sem consentimento e imagens de menores. Não copie nem redistribua o material. Contato e relato são privados.'));
 try{
  const {items}=await api('/admin/image-notices');if(current!==revision)return;
  if(!items.length)app.append(el('p','Nenhuma solicitação pendente.'));
  for(const item of items){
   const card=el('article',undefined,'panel form'),feedback=status();
   card.append(el('h2',imageReasons.find(x=>x[0]===item.reason)?.[1]||item.reason),el('small','Protocolo: '+item.id+' · '+new Date(item.created_at).toLocaleString('pt-BR')),el('p','Contato: '+item.email),el('p','Referência: '+item.reference),el('p','Legitimidade declarada: '+({self:'Titular',representative:'Representante',other:'Terceiro'}[item.claimant_role]||item.claimant_role)),el('p',item.detail));
   if(item.listing_id){
    const preview=button('Consultar foto do anúncio',()=>{const a=el('img');a.alt='Foto em análise';a.src='/api/listings/'+encodeURIComponent(item.listing_id)+'/photo';a.style.maxWidth='100%';a.onerror=()=>{a.remove();feedback.textContent='Foto não disponível.';};card.append(a);preview.disabled=true;});
    card.append(preview);
   }
   const controls=el('div',undefined,'toolbar');
   const decisions=[...(item.listing_id?[['removed','Retirar anúncio e foto']]:[]),['reviewed','Concluir análise manual'],['dismissed','Indeferir']];
   for(const [decision,label] of decisions)controls.append(button(label,async()=>{
    if(!confirm('Registrar esta decisão? Contate as partes conforme o procedimento de moderação.'))return;
    for(const b of controls.children)b.disabled=true;
    try{await api('/admin/image-notices/'+item.id,{method:'POST',data:{decision}});if(current===revision)render();}
    catch(error){feedback.textContent=error.message;for(const b of controls.children)b.disabled=false;}
   }));
   card.append(controls,feedback);app.append(card);
  }
 }catch(error){if(current===revision)app.append(el('p',error.message));}
}
const reasons=[['spam','Spam ou golpe'],['harassment','Assédio ou ameaça'],['impersonation','Perfil falso'],['minor','Suspeita de menor de idade'],['nonconsensual','Imagem sem consentimento'],['other','Outro motivo']];
function reportForm(id){
 if(!account)return gate();
 const form=el('form',undefined,'panel form');const reason=select(reasons,'Motivo'),detail=el('textarea');detail.maxLength=500;detail.rows=4;
 form.append(el('h1','Denunciar anúncio'),field('Motivo',reason),field('Detalhes opcionais',detail),el('small','Uma cópia do anúncio e da foto, quando houver, ficará disponível à equipe autorizada para análise. Não envie documentos pessoais aqui.'));
 formButton(form,'Enviar denúncia',async()=>{await api('/listings/'+id+'/report',{method:'POST',data:{reason:reason.value,detail:detail.value}});form.replaceChildren(el('h1','Denúncia recebida'),el('p','A equipe poderá analisar o conteúdo.'),link('Voltar ao início','#inicio'));},status());
 app.append(form);
}
async function blocks(current){
 if(!account)return gate();
 app.append(el('h1','Contas bloqueadas'),el('small','Os identificadores abaixo são referências do bloqueio, não dados pessoais das contas.'));
 try{
 const {items}=await api('/me/blocks');if(current!==revision)return;
 if(!items.length)app.append(el('p','Nenhuma conta bloqueada.'));
 for(const item of items){
 const panel=el('article',undefined,'panel');panel.append(el('p','Bloqueio '+item.id.slice(0,8)),el('small',new Date(item.created_at).toLocaleString('pt-BR')));
 const action=button('Desbloquear',async()=>{action.disabled=true;try{await api('/me/blocks/'+item.id,{method:'DELETE'});render();}catch(error){alert(error.message);action.disabled=false;}});
 panel.append(action);app.append(panel);
 }
 }catch(error){if(current===revision)app.append(el('p',error.message));}
}
async function reports(current){
 if(!account?.moderator){app.append(el('p','Acesso administrativo negado.'));return;}
 app.append(el('h1','Denúncias pendentes'),link('Moderação de anúncios','#moderacao'));
 try{
 const {items}=await api('/admin/reports');if(current!==revision)return;
 if(!items.length)app.append(el('p','Nenhuma denúncia pendente.'));
 for(const item of items){
 const panel=el('article',undefined,'panel');panel.append(el('h2',reasons.find(r=>r[0]===item.reason)?.[1]||item.reason),el('p',item.snapshot.title),el('p',item.snapshot.description),el('small',item.detail||'Sem detalhes adicionais.'));
 if(item.has_photo){
  const show=button('Ver evidência de imagem',()=>{const image=el('img');image.alt='Evidência da denúncia';image.className='report-image';image.src='/api/admin/reports/'+item.id+'/photo';panel.append(image);show.disabled=true;});panel.append(show);
 }
 const controls=el('div',undefined,'toolbar');
 for(const [decision,label] of [['removed','Retirar anúncio'],['dismissed','Encerrar sem retirada']]){
  const action=button(label,async()=>{for(const b of controls.children)b.disabled=true;try{await api('/admin/reports/'+item.id,{method:'POST',data:{decision}});render();}catch(error){alert(error.message);for(const b of controls.children)b.disabled=false;}});controls.append(action);
 }
 panel.append(controls);app.append(panel);
 }
 }catch(error){if(current===revision)app.append(el('p',error.message));}
}
async function connectedDevices(current){
 if(!account)return gate();
 const user=account.id,active=()=>current===revision&&account?.id===user;
 const shell=el('section',undefined,'device-shell'),header=el('div',undefined,'device-header'),feedback=status();
 header.append(link('‹ Minha conta','#conta'),el('h1','Dispositivos conectados'),el('p','Revise e encerre acessos à sua conta. Os nomes são estimados pelo navegador, não identificam fisicamente os aparelhos.'));
 const list=el('div',undefined,'device-list');shell.append(header,list,feedback);app.append(shell);
 try{
  const {items}=await api('/me/sessions');if(!active())return;
  const identityPanel=el('section',undefined,'device-identity'),identityStatus=status();
  identityPanel.append(el('h2','Identidade criptográfica'),el('p','Preparação experimental. As mensagens ainda não utilizam criptografia ponta a ponta.'),identityStatus);shell.insertBefore(identityPanel,list);
  async function loadIdentity(){
   const state=await api('/me/keys');if(!active()||state.account_id!==user)return;
   if(state.key){
    const local=await localDeviceKey(user,state.session_id).catch(()=>null);
    if(!active())return;
    const matches=local&&await identityFingerprint(local)===state.key.fingerprint;
    if(!active())return;
    identityStatus.textContent=matches?'Chaves locais correspondem ao registro desta sessão.':'Chave local ausente ou diferente. Saia e entre novamente para criar outra identidade.';
    identityPanel.append(el('small','Impressão digital SHA-256'),el('code',state.key.fingerprint.match(/.{1,4}/g).join(' '),'device-fingerprint'));
    return;
   }
   identityStatus.textContent='Esta sessão ainda não possui chaves.';
   const create=button('Gerar chaves neste navegador',async()=>{
    if(!active())return;create.disabled=true;
    try{
     const identity=await prepareIdentity(user,state.session_id,state.expires_at);
     if(!active())return;
     const challenge=await api('/me/keys/challenge',{method:'POST'});
     if(!active()||challenge.session_id!==state.session_id)throw Error('Sessão alterada.');
     const signature=await signEnrollment(identity,state.session_id,challenge.nonce);
     if(!active())return;
     const result=await api('/me/keys',{method:'POST',data:{session_id:state.session_id,nonce:challenge.nonce,signing:identity.signing,agreement:identity.agreement,signature}});
     if(result.key.fingerprint!==await identityFingerprint(identity))throw Error('Impressão digital divergente.');
     if(active())render();
    }catch(error){if(active()){identityStatus.textContent=error.message;create.disabled=false;}}
   });
   identityPanel.append(create);
  }
  loadIdentity().catch(error=>{if(active())identityStatus.textContent=error.message;});
  const stamp=value=>value==null?'Não registrado':new Date(value).toLocaleString('pt-BR');
  for(const item of items){
   const row=el('article',undefined,'device-row'),symbol=el('div',undefined,'device-icon'),info=el('div',undefined,'device-info');
   symbol.append(chatIcon('device'));
   const title=el('div',undefined,'device-title');title.append(el('strong',item.label));if(item.current)title.append(el('span','Este acesso','device-current'));
   info.append(title,el('small','Início: '+stamp(item.created_at)),el('small','Última atividade: '+stamp(item.last_seen)),el('small','Expira: '+stamp(item.expires_at)),el('small',item.key_registered?'Chaves públicas registradas':'Sem chaves registradas'));
   row.append(symbol,info);
   if(!item.current){const remove=button('Desconectar',async()=>{
    if(!active()||!confirm('Encerrar este acesso? O dispositivo precisará entrar novamente.'))return;
    remove.disabled=true;
    try{await api('/me/sessions/'+item.id,{method:'DELETE'});if(active())render();}
    catch(error){feedback.textContent=error.message;remove.disabled=false;}
   });remove.className='device-revoke';row.append(remove);}
   list.append(row);
  }
  if(items.some(item=>!item.current)){
   const all=button('Desconectar todos os outros acessos',async()=>{
    if(!active()||!confirm('Encerrar todos os outros acessos e manter apenas este?'))return;
    all.disabled=true;
    try{await api('/me/sessions/others',{method:'DELETE'});if(active())render();}
    catch(error){feedback.textContent=error.message;all.disabled=false;}
   });all.className='device-revoke-all';shell.append(all);
  }
  shell.append(el('small','Desconectar não apaga mensagens já armazenadas em outro dispositivo. Última atividade é aproximada; sessões expiram em até sete dias.'));
 }catch(error){if(active()){if(error.status===401)expireLocalSession();else feedback.textContent=error.message;}}
}
async function myAccount(current){
 if(!account)return gate();
 app.append(el('h1','Minha conta'),el('p',account.email),el('small','ID da conta: '+account.id),link('Criar anúncio','#novo','primary'),el('h2','Meus anúncios'));
 const availabilityPanel=el('div',undefined,'panel form');
 const choice=select([['offline','Offline / ocultar presença'],['available','Online — disponível'],['busy','Online — indisponível']],'Disponibilidade');
 choice.value=availability;const feedback=status();
 availabilityPanel.append(field('Minha disponibilidade',choice),el('small','Escolha se deseja compartilhar sua presença nesta sessão. A opção inicial é offline.'),feedback);
 choice.onchange=async()=>{choice.disabled=true;const previous=availability;availability=choice.value;try{const result=await sendPresence();feedback.textContent=result?'Estado confirmado: '+statusLabels[result.state]:'Sessão alterada.';}catch(error){availability=previous;choice.value=previous;feedback.textContent=error.message;}finally{choice.disabled=false;}};
 const identityForm=el('form',undefined,'panel form'),name=input('text',40,false);
 name.value=account.display_name||'';name.placeholder='Seu nome ou apelido';
 identityForm.append(el('h2','Nome nas conversas'),field('Nome de exibição',name),el('small','Aparece para seus contatos. Não é necessário usar seu nome civil. A foto vem de seu anúncio aprovado e ativo.'));
 const nameFeedback=status();
 formButton(identityForm,'Salvar nome',async()=>{const result=await api('/me/name',{method:'POST',data:{display_name:name.value}});account.display_name=result.display_name;name.value=result.display_name||'';nameFeedback.textContent='Nome salvo.';},nameFeedback);
 app.append(identityForm,availabilityPanel,link('Dispositivos conectados','#dispositivos'),link('Contas bloqueadas','#bloqueios'));
 const area=el('section',undefined,'cards');app.append(area);
 try{const {items}=await api('/me/listings');if(current!==revision)return;
 if(!items.length)area.append(el('p','Você não tem anúncios ativos.'));
 for(const item of items){const card=listingCard(item,true);const feedback=status();const remove=button('Excluir anúncio',async()=>{if(!confirm('Excluir este anúncio?'))return;remove.disabled=true;try{await api('/listings/'+item.id,{method:'DELETE'});render();}catch(error){feedback.textContent=error.message;remove.disabled=false;}});card.append(remove,feedback);area.append(card);}
 }catch(error){if(current===revision)area.append(el('p',error.message));}
}
async function moderation(current){
 if(!account?.moderator){app.append(el('p','Acesso administrativo negado.'));return;}
 app.append(link('Direitos de imagem','#moderacao-imagens'),el('span',' · '),link('Denúncias privadas','#denuncias-privadas'),el('span',' · '),link('Moderação do mural','#moderacao-mural'),el('span',' · '),link('Denúncias pendentes','#denuncias'),el('h1','Moderação de anúncios'),el('small','Revise os anúncios pendentes. Anúncios próprios não podem ser aprovados nesta conta.'));
 const grid=el('section',undefined,'cards');app.append(grid);
 try{
  const {items}=await api('/admin/listings');if(current!==revision)return;
  if(!items.length)grid.append(el('p','Nenhum anúncio pendente.'));
  for(const item of items){
   const card=listingCard(item);card.append(el('small','Categoria: '+item.category));
   const feedback=status();const controls=el('div',undefined,'toolbar');
   for(const [decision,label] of [['approved','Aprovar'],['rejected','Rejeitar']]){
    const action=button(label,async()=>{
     for(const b of controls.children)b.disabled=true;
     try{await api('/admin/listings/'+item.id,{method:'POST',data:{decision}});if(current===revision)render();}
     catch(error){feedback.textContent=error.message;for(const b of controls.children)b.disabled=false;}
    });
    controls.append(action);
   }
   card.append(controls,feedback);grid.append(card);
  }
 }catch(error){if(current===revision)grid.append(el('p',error.message));}
}
function readPhoto(file){
 if(!file)return Promise.resolve(undefined);
 if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>2*1024*1024)return Promise.reject(Error('Use JPEG, PNG ou WebP de até 2 MB.'));
 return new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(String(reader.result).split(',')[1]);
  reader.onerror=()=>reject(Error('Não foi possível ler a foto.'));
  reader.readAsDataURL(file);
 });
}
function createListing(categoryId){
 if(!account)return gate();
 const form=el('form',undefined,'panel form');const category=select(categories.filter(c=>enabled.has(c.id)).map(c=>[c.id,c.title]),'Categoria');
 if(enabled.has(categoryId))category.value=categoryId;
 const title=input('text',100),city=input('text',100),desc=el('textarea');desc.maxLength=1000;desc.required=true;desc.rows=5;
 const state=select([['','Selecione'],...ufs],'Estado');state.required=true;
 const photo=el('input');photo.type='file';photo.accept='image/jpeg,image/png,image/webp';
 const photoAgreement=el('input');photoAgreement.type='checkbox';
 photo.addEventListener('change',()=>{photoAgreement.checked=false;photoAgreement.required=!!photo.files[0];});
 const hours=select([[6,'6 horas'],[24,'24 horas'],[72,'3 dias'],[168,'7 dias']],'Validade');hours.value='24';
 form.append(el('h1','Criar anúncio'),field('Categoria',category),field('Título',title),field('Estado',state),field('Cidade',city),field('Descrição',desc),field('Foto opcional (até 2 MB)',photo),field(IMAGE_DECLARATION,photoAgreement),link('Política de direitos de imagem','#politica-imagem'),field('Validade',hours),el('small','Envie somente imagens autorizadas, sem nudez ou conteúdo sexual. A foto e o anúncio serão revisados antes de aparecerem publicamente.'));
 formButton(form,'Enviar para análise',async()=>{await api('/listings',{method:'POST',data:{category:category.value,title:title.value,description:desc.value,state:state.value,city:city.value,hours:Number(hours.value),photo:await readPhoto(photo.files[0]),photo_policy:photo.files[0]&&photoAgreement.checked?IMAGE_POLICY_VERSION:undefined}});location.hash='conta';},status());app.append(form);
}
async function classifieds(category,current){
 if(!enabled.has(category.id)){app.append(el('p','Categoria em desenvolvimento. A publicação estará disponível após a integração dos controles de segurança e maioridade.'));return;}
 app.append(link('+ Criar anúncio','#novo/'+category.id,'primary'));
 const toolbar=el('div',undefined,'toolbar'),state=select([['','Todos os estados'],...ufs],'Estado'),city=input('search',100,false),search=input('search',100,false);
 city.placeholder='Cidade';city.setAttribute('aria-label','Cidade');search.placeholder='Pesquisar anúncios';search.setAttribute('aria-label','Pesquisar anúncios');
 toolbar.append(state,city,search);app.append(toolbar);
 const legend=el('div',undefined,'legend');
 for(const key of Object.keys(statusLabels)){const item=el('span');item.append(el('span',undefined,'dot '+key),document.createTextNode(statusLabels[key]));legend.append(item);}
 app.append(legend);
 const grid=el('section',undefined,'cards');app.append(grid);
 const feedback=status();app.append(feedback);
 let items=[],loading=false;
 const normalize=value=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
 function filter(){grid.replaceChildren();for(const item of items){if(state.value&&state.value!==item.state)continue;if(!normalize(item.city).includes(normalize(city.value)))continue;if(!normalize(item.title+' '+item.description).includes(normalize(search.value)))continue;grid.append(listingCard(item,false,true));}if(!grid.childElementCount)grid.append(el('p','Nenhum anúncio aprovado encontrado.'));}
 state.onchange=city.oninput=search.oninput=filter;
 grid.append(el('p','Carregando anúncios...'));
 async function refresh(){
 if(loading||current!==revision)return;loading=true;
 try{const result=await api('/listings?category='+encodeURIComponent(category.id));if(current!==revision)return;items=result.items;filter();feedback.textContent='';}
 catch(error){if(current===revision){feedback.textContent='Não foi possível atualizar: '+error.message;if(!items.length)grid.replaceChildren(el('p','Anúncios indisponíveis.'));}}
 finally{loading=false;}
 }
 listingTimer=setInterval(()=>{if(!document.hidden)refresh();},20000);
 await refresh();
}
function communityComposer(parent,after){
 const form=el('form',undefined,'panel form');const nickname=input('text',32),content=el('textarea');content.required=true;content.maxLength=parent?500:1500;content.rows=3;
 form.append(field('Apelido público',nickname),field(parent?'Comentário':'Publicação',content),el('small','O conteúdo será revisado antes da publicação. Não inclua informações pessoais ou conteúdo sexual.'));
 formButton(form,'Enviar para análise',async()=>{await api(parent?'/community/entries/'+parent+'/comments':'/community/posts',{method:'POST',data:{nickname:nickname.value,content:content.value}});form.reset();await after();},status());
 return form;
}
function communityCard(item,comment=false){
 const card=el('article',undefined,comment?'community-comment':'post');card.append(el('strong',item.nickname),el('p',item.content),el('small','Expira em '+new Date(item.expires_at).toLocaleString('pt-BR')));
 if(account&&!item.own){
  const reason=select([['','Denunciar…'],...reasons],'Motivo da denúncia');
  const report=button('Enviar denúncia',async()=>{if(!reason.value)return;report.disabled=true;try{await api('/community/entries/'+item.id+'/report',{method:'POST',data:{reason:reason.value}});report.textContent='Denúncia recebida';}catch(error){alert(error.message);report.disabled=false;}});
  const block=button('Bloquear',async()=>{if(!confirm('Bloquear esta conta?'))return;try{await api('/community/entries/'+item.id+'/block',{method:'POST'});render();}catch(error){alert(error.message);}});
  const controls=el('div',undefined,'toolbar');controls.append(reason,report,block);card.append(controls);
 }
 return card;
}
async function community(current){
 app.append(el('small','Mural livre • publicações temporárias de 24 horas'));
 if(account){app.append(communityComposer(null,async()=>{render();}));app.append(link('Minhas publicações e comentários','#meus-posts'));}else app.append(link('Entrar para participar','#entrar'));
 const feed=el('section');app.append(feed);
 try{
  const {items}=await api('/community/posts');if(current!==revision)return;
  if(!items.length)feed.append(el('p','Nenhuma publicação aprovada.'));
  for(const item of items){
   const card=communityCard(item);const controls=el('div',undefined,'toolbar');
   const like=button((item.liked?'♥ ':'♡ ')+item.likes,async()=>{
    if(!account){location.hash='entrar';return;}
    like.disabled=true;
    try{const result=await api('/community/entries/'+item.id+'/like',{method:item.liked?'DELETE':'POST'});item.likes=Math.max(0,item.likes+(result.liked?1:-1));item.liked=result.liked;like.textContent=(item.liked?'♥ ':'♡ ')+item.likes;like.setAttribute('aria-pressed',String(item.liked));}catch(error){alert(error.message);}finally{like.disabled=false;}
   });like.setAttribute('aria-pressed',String(item.liked));
   const comments=el('section');const toggle=button('Comentários',async()=>{
    if(!comments.hidden&&comments.childElementCount){comments.hidden=true;return;}
    comments.hidden=false;comments.replaceChildren(el('p','Carregando...'));
    try{const result=await api('/community/entries/'+item.id+'/comments');comments.replaceChildren();for(const entry of result.items)comments.append(communityCard(entry,true));if(!result.items.length)comments.append(el('small','Nenhum comentário aprovado.'));if(account)comments.append(communityComposer(item.id,async()=>{comments.append(el('p','Comentário enviado para análise.'));}));}catch(error){comments.replaceChildren(el('p',error.message));}
   });
   controls.append(like,toggle);card.append(controls,comments);feed.append(card);
  }
 }catch(error){if(current===revision)feed.append(el('p',error.message));}
}
async function myCommunity(current){
 if(!account)return gate();
 app.append(el('h1','Minhas publicações'),link('Voltar ao mural','#livre'));
 try{const {items}=await api('/community/mine');if(current!==revision)return;
 if(!items.length)app.append(el('p','Nenhum conteúdo ativo.'));
 for(const item of items){const card=communityCard(item,!!item.parent_id);card.append(el('small',({pending:'Aguardando moderação',approved:'Aprovado',rejected:'Rejeitado'})[item.moderation]));
 card.append(button('Excluir',async()=>{if(!confirm('Excluir este conteúdo?'))return;try{await api('/community/entries/'+item.id,{method:'DELETE'});render();}catch(error){alert(error.message);}}));app.append(card);}
 }catch(error){if(current===revision)app.append(el('p',error.message));}
}
async function communityAdmin(current){
 if(!account?.moderator)return gate();
 app.append(el('h1','Moderação do mural'));
 for(const [type,title] of [['queue','Conteúdos pendentes'],['reports','Denúncias']]){
  const section=el('section');section.append(el('h2',title));app.append(section);
  try{const {items}=await api('/community/admin/'+type);if(current!==revision)return;
   if(!items.length)section.append(el('p','Nenhum item pendente.'));
   for(const item of items){const entry=type==='reports'?item.snapshot:item;const card=el('article',undefined,'post');card.append(el('strong',entry.nickname),el('p',entry.content));if(type==='reports')card.append(el('small',reasons.find(r=>r[0]===item.reason)?.[1]||item.reason));
   const controls=el('div',undefined,'toolbar');
   for(const [decision,label] of type==='queue'?[['approved','Aprovar'],['rejected','Rejeitar']]:[['removed','Retirar conteúdo'],['dismissed','Encerrar denúncia']]){
    controls.append(button(label,async()=>{for(const b of controls.children)b.disabled=true;try{await api('/community/admin/'+type+'/'+item.id,{method:'POST',data:{decision}});render();}catch(error){alert(error.message);for(const b of controls.children)b.disabled=false;}}));
   }card.append(controls);section.append(card);}
  }catch(error){if(current===revision)section.append(el('p',error.message));}
 }
}
async function prepareChatPhoto(file){
 if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>2*1024*1024)throw Error('Use uma foto JPEG, PNG ou WebP de até 2 MB.');
 const bitmap=await createImageBitmap(file);
 try{
  if(bitmap.width*bitmap.height>16000000)throw Error('Foto maior que 16 megapixels.');
  const scale=Math.min(1,960/Math.max(bitmap.width,bitmap.height));
  const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const ctx=canvas.getContext('2d');ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  return canvas.toDataURL('image/jpeg',.8).split(',')[1];
 }finally{bitmap.close();}
}
function stickerArt(id){
 const value=Object.hasOwn(stickers,id)?stickers[id]:null;
 const art=el('span',undefined,'sticker-art');
 art.append(el('span',value?.emoji||'?', 'sticker-emoji'),el('strong',value?.label||'Figurinha indisponível'));
 return art;
}
function privateEvidenceView(kind,evidence){
 const wrap=el('div',undefined,'private-evidence');
 if(kind==='text')wrap.append(el('p',evidence.text));
 else if(kind==='sticker')wrap.append(stickerArt(evidence.sticker));
 else if(kind==='photo'&&typeof evidence.photo==='string'&&/^[A-Za-z0-9+/]+={0,2}$/.test(evidence.photo)){
  const img=el('img');img.alt='Imagem compartilhada pelo denunciante';img.src='data:image/jpeg;base64,'+evidence.photo;wrap.append(img);
 }else if(kind==='voice'&&voiceURL(evidence.audio)){
  const audio=el('audio');audio.controls=true;audio.preload='none';audio.src=voiceURL(evidence.audio);wrap.append(audio);
 }else wrap.append(el('p','Evidência indisponível.'));
 return wrap;
}
async function privateReports(current){
 if(!account?.moderator)return gate();
 app.append(el('h1','Denúncias de mensagens privadas'),el('p','Relatos e anexos voluntários. A origem das mensagens não foi autenticada.'));
 try{
  const {items}=await api('/admin/private-reports');if(current!==revision)return;
  if(!items.length)app.append(el('p','Nenhuma denúncia pendente.'));
  for(const item of items){
   const card=el('article',undefined,'post'),feedback=status(),controls=el('div',undefined,'toolbar');
   card.append(el('strong',reasons.find(r=>r[0]===item.reason)?.[1]||item.reason),el('p',item.detail||'Sem descrição'),el('small','Tipo: '+item.kind+' · '+new Date(item.created_at).toLocaleString('pt-BR')));
   if(item.has_evidence){
    const reveal=button('Ver evidência enviada',async()=>{
     if(!confirm('A evidência fornecida pelo denunciante pode conter material sensível. Abrir?'))return;
     reveal.disabled=true;
     try{const data=await api('/admin/private-reports/'+item.id+'/evidence');if(current!==revision)return;card.insertBefore(privateEvidenceView(data.kind,data.evidence),controls);reveal.remove();}
     catch(error){feedback.textContent=error.message;reveal.disabled=false;}
    });card.append(reveal);
   }else card.append(el('small','Sem cópia da mensagem.'));
   for(const [decision,label] of [['reviewed','Registrar análise'],['dismissed','Encerrar sem ação']]){
    controls.append(button(label,async()=>{if(!confirm('Concluir a análise? Esta ação não suspende a conta.'))return;for(const b of controls.children)b.disabled=true;try{await api('/admin/private-reports/'+item.id,{method:'POST',data:{decision}});if(current===revision)render();}catch(error){feedback.textContent=error.message;for(const b of controls.children)b.disabled=false;}}));
   }
   card.append(controls,feedback);app.append(card);
  }
 }catch(error){if(current===revision)app.append(el('p',error.message,'feedback'));}
}
function messagePreview(item){
 if(!item)return 'Mensagem original indisponível';
 return item.kind==='voice'?'🎙 Áudio':item.kind==='photo'?'📷 Foto':item.kind==='sticker'?'Figurinha · '+(stickers[item.sticker]?.label||''):String(item.text||'Mensagem').replace(/\s+/g,' ').slice(0,160);
}
function chatIcon(name){
 const paths={lock:'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4M12 15v2',device:'M4 3h16v13H4zM2 20h20M9 16v4m6-4v4',play:'m8 5 12 7-12 7Z',pause:'M9 5v14M15 5v14',mic:'M12 19v3m-4 0h8M5 10v2a7 7 0 0 0 14 0v-2M15 5v7a3 3 0 0 1-6 0V5a3 3 0 0 1 6 0Z',reply:'M9 10H5l5-5M5 10l5 5M5 10h8a6 6 0 0 1 6 6v3',doublecheck:'m2 12 4 4L17 5M10 15l2 2L23 6',attach:'M21 11.5l-9 9a5 5 0 0 1-7-7l10-10a3.5 3.5 0 0 1 5 5l-10 10a2 2 0 0 1-3-3l9-9',smile:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M8 10h.01M16 10h.01M8 15a5 5 0 0 0 8 0',sticker:'M21 12v-6a3 3 0 0 0-3-3H6a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h6l9-9Zm0 0h-6a3 3 0 0 0-3 3v6',back:'M19 12H5m7-7-7 7 7 7',send:'M22 2 7 14l-3 7 7-3L22 2ZM7 14l4 4M22 2 2 9l5 5',refresh:'M20 11a8 8 0 1 0-2 6M20 4v7h-7',archive:'M4 8h16v12H4zM3 4h18v4H3zM10 12h4',more:'M5 12h.01M12 12h.01M19 12h.01',chat:'M21 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-4-.9L3 21l1.9-5.5a9 9 0 0 1-.9-4A8.5 8.5 0 0 1 12.5 3H13a8.5 8.5 0 0 1 8 8v.5Z',person:'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0',check:'m5 12 4 4L19 6',clock:'M12 8v4l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0'};
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),p=document.createElementNS(ns,'path');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.8');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');p.setAttribute('d',paths[name]||paths.chat);svg.append(p);return svg;
}
function iconButton(name,label,action){
 const b=button('',action);b.className='msg-icon';b.title=label;b.setAttribute('aria-label',label);b.append(chatIcon(name));return b;
}
function setChatAvatar(avatar,name,url){
 const label=name||'Pessoa',initial=Array.from(label.trim())[0]?.toLocaleUpperCase('pt-BR')||'?';
 // Only server-generated conversation avatar URLs are accepted; no third-party requests.
 const safe=typeof url==='string'&&/^\/api\/conversations\/[a-f0-9-]{36}\/avatar\/(peer|self)\?v=[a-f0-9-]{36}$/.test(url)?url:'';
 if(avatar.dataset.image===safe&&avatar.dataset.name===label)return;
 avatar.dataset.image=safe;avatar.dataset.name=label;avatar.setAttribute('aria-label','Avatar de '+label);avatar.replaceChildren(el('span',initial,'msg-avatar-letter'));
 if(safe){const photo=el('img');photo.alt='';photo.src=safe;photo.loading='lazy';photo.onerror=()=>photo.remove();avatar.append(photo);}
}
function chatAvatar(name,url){const avatar=el('div',undefined,'msg-avatar');setChatAvatar(avatar,name,url);return avatar;}
function chatBack(href,label){const a=link('',href,'msg-icon');a.setAttribute('aria-label',label);a.title=label;a.append(chatIcon('back'));return a;}
function messageEmpty(title,description){
 const empty=el('div',undefined,'msg-empty');const symbol=el('span',undefined,'msg-empty-symbol');symbol.append(chatIcon('chat'));empty.append(symbol,el('strong',title),el('p',description));return empty;
}
async function privateConversations(current){
 if(!account)return gate();
 const shell=el('section',undefined,'messages-shell'),top=el('div',undefined,'messages-top'),copy=el('div',undefined,'msg-heading');
 const title=el('h1','Mensagens');title.append(inboxBadge());copy.append(title,el('small','Conversas e solicitações'));
 const actions=el('div',undefined,'msg-actions');
 const archive=link('Histórico','#historico-chat','msg-text-link');archive.prepend(chatIcon('archive'));
 const sound=button(soundOwner===account.id?'Som ligado':'Ativar som',async()=>{
  if(soundOwner===account?.id){disableMessageSound();sound.textContent='Ativar som';}
  else if(await enableMessageSound()){sound.textContent='Som ligado';chime();}
  else alert('Não foi possível ativar o som neste navegador.');
 });sound.className='msg-sound-toggle';actions.append(sound,archive,iconButton('refresh','Atualizar conversas',()=>render()));
 top.append(chatBack('#inicio','Voltar ao início'),copy,actions);
 const user=account.id;
 const preferences=el('div',undefined,'msg-preferences'),opening=select([['ordinary','Chat comum'],['sealed','Canal cifrado experimental']],'Modo preferido ao abrir uma conversa'),summary=el('small',undefined,'msg-inbox-summary');
 opening.value=openingPreference(user);summary.dataset.inboxSummary='1';
 opening.onchange=()=>{try{saveOpeningPreference(user,opening.value);}catch{opening.value=openingPreference(user);alert('Não foi possível salvar a preferência neste navegador.');}};
 preferences.append(field('Abrir conversa por padrão',opening),summary,el('small','O modo cifrado não volta automaticamente ao chat comum.'));
 const tabs=el('div',undefined,'msg-tabs'),area=el('section',undefined,'conversation-list');shell.append(top,preferences,tabs,area);app.append(shell);
 const labels={pending:'Aguardando resposta',accepted:'Conversa autorizada',declined:'Recusada',closed:'Encerrada'};
 try{
  const {items}=await api('/conversations');if(current!==revision)return;
  const threads=await localThreads(account.id).catch(()=>[]);if(current!==revision)return;
  const previews=new Map(threads.map(t=>[t.id,t]));
  const lastTime=item=>previews.get(item.id)?.created_at||item.created_at;
  items.sort((a,b)=>lastTime(b)-lastTime(a));
  const groups=[['accepted','Conversas',items.filter(i=>i.status==='accepted')],['pending','Solicitações',items.filter(i=>i.status==='pending')],['closed','Encerradas',items.filter(i=>['closed','declined'].includes(i.status))]];
  function draw(key){
   area.replaceChildren();const group=groups.find(g=>g[0]===key);
   for(const b of tabs.children){const selected=b.dataset.tab===key;b.classList.toggle('selected',selected);b.setAttribute('aria-pressed',String(selected));}
   if(!group[2].length){area.append(messageEmpty(key==='accepted'?'Nenhuma conversa ainda':key==='pending'?'Nenhuma solicitação':'Nenhuma conversa encerrada',key==='accepted'?'Escolha Conversar em um anúncio para iniciar.':'Quando houver novidades, elas aparecerão aqui.'));return;}
   for(const item of group[2]){
    const row=el('article',undefined,'msg-thread'),info=el('div',undefined,'msg-thread-info'),meta=el('div',undefined,'msg-thread-meta');
    const last=previews.get(item.id);
    const preview=last?(last.direction==='outgoing'?'Você: ':'')+(last.kind==='voice'?'🎙 Áudio':last.kind==='photo'?'📷 Foto':last.kind==='sticker'?'Figurinha':last.text||'Mensagem'):labels[item.status];
    info.append(el('strong',item.label),el('span',item.status==='accepted'?preview:labels[item.status],'msg-preview'));
    const time=new Date(lastTime(item)),today=new Date().toDateString()===time.toDateString();
    meta.append(el('small',today?time.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}):time.toLocaleDateString('pt-BR')));
    const tools=el('div',undefined,'msg-thread-actions'),feedback=status();
    const choices=item.status==='pending'?(item.direction==='incoming'?[['accept','Aceitar'],['decline','Recusar']]:[['close','Cancelar']]):[];
    for(const [action,label] of choices){
     const b=button(label,async()=>{for(const c of tools.children)c.disabled=true;try{await api('/conversations/'+item.id,{method:'POST',data:{action}});if(current===revision)render();}catch(error){feedback.textContent=error.message;for(const c of tools.children)c.disabled=false;}});
     b.className=action==='accept'?'msg-action-accent':'msg-action-neutral';tools.append(b);
    }
    if(item.status==='accepted'){const open=link('Comum','#chat/'+item.id,'msg-open msg-mode-link');open.setAttribute('aria-label','Abrir chat comum com '+item.label);open.append(inboxBadge(item.id));const sealed=link('Cifrado','#chat-cifrado/'+item.id,'msg-open sealed-open msg-mode-link');sealed.setAttribute('aria-label','Abrir canal cifrado experimental com '+item.label);sealed.append(sealedBadge(item.id));meta.append(open,sealed);}
    else if(item.status==='pending')info.append(el('small',item.direction==='incoming'?'Recebida':'Enviada'));
    row.append(chatAvatar(item.label,item.avatar_url),info,meta);if(item.status==='accepted'){row.classList.add('msg-thread-open');row.addEventListener('click',e=>{if(!e.target.closest('a,button'))location.hash=preferredChat(item.id,user);});}if(choices.length)row.append(tools);row.append(feedback);area.append(row);
   }
   updateInboxBadges();
  }
  for(const [key,title,list] of groups){const b=button(title+' ('+list.length+')',()=>draw(key));b.dataset.tab=key;tabs.append(b);}
  draw(groups[0][2].length?'accepted':groups[1][2].length?'pending':'accepted');pollInbox();
 }catch(error){area.append(el('p',error.message,'feedback'));}
}
async function chatArchive(current){
 if(!account)return gate();
 const user=account.id,shell=el('section',undefined,'messages-shell'),top=el('div',undefined,'messages-top'),copy=el('div',undefined,'msg-heading'),area=el('section',undefined,'conversation-list');
 copy.append(el('h1','Histórico local'),el('small','Somente neste navegador'));top.append(chatBack('#mensagens','Voltar às mensagens'),copy);shell.append(top,area);app.append(shell);
 try{
  const items=await localThreads(user);if(current!==revision||account?.id!==user)return;
  if(!items.length)area.append(messageEmpty('Nenhuma mensagem local','As conversas armazenadas neste navegador aparecerão aqui.'));
  for(const item of items){const row=el('article',undefined,'msg-thread'),info=el('div',undefined,'msg-thread-info');info.append(el('strong',item.label||'Conversa'),el('small',new Date(item.created_at).toLocaleDateString('pt-BR')));row.append(chatAvatar(item.label),info,link('Abrir','#chat/'+item.id,'msg-open'));area.append(row);}
 }catch(error){if(current===revision)area.append(el('p',error.message,'feedback'));}
}
async function chatScreen(id,current){
 if(!account)return gate();
 const user=account.id,route='/conversations/'+id;
 let disposed=false;
 const active=()=>!disposed&&current===revision&&account?.id===user;
 const shell=el('section',undefined,'messages-shell chat-shell'),top=el('div',undefined,'messages-top'),copy=el('div',undefined,'msg-heading');
 const heading=el('h1','Conversa privada'),subtitle=el('small','Carregando conversa…'),feedback=status(),history=el('section',undefined,'chat-history');
 history.setAttribute('aria-label','Histórico de mensagens');history.tabIndex=0;
 const menu=el('details',undefined,'msg-menu'),summary=el('summary');summary.setAttribute('aria-label','Opções da conversa');summary.title='Opções da conversa';summary.append(chatIcon('more'));menu.append(summary);
 const options=el('div',undefined,'msg-menu-options');menu.append(options);
 const peerAvatar=chatAvatar();copy.append(heading,subtitle);top.append(chatBack('#mensagens','Voltar às mensagens'),peerAvatar,copy,menu);
 const form=el('form',undefined,'chat-composer'),text=el('textarea');text.required=true;text.maxLength=2000;text.rows=1;text.placeholder='Escreva uma mensagem…';text.setAttribute('aria-label','Mensagem');
 const send=el('button',undefined,'msg-send');send.type='submit';send.disabled=true;send.setAttribute('aria-label','Enviar mensagem');send.title='Enviar mensagem';send.append(chatIcon('send'));
 const picker=el('div',undefined,'chat-picker');picker.hidden=true;
 const attachments=el('div',undefined,'chat-attachments');
 const file=el('input');file.type='file';file.accept='image/jpeg,image/png,image/webp';file.hidden=true;
 const attach=iconButton('attach','Enviar foto',()=>file.click());
 const emojiButton=iconButton('smile','Emojis',()=>togglePicker('emoji'));
 const stickerButton=iconButton('sticker','Figurinhas',()=>togglePicker('sticker'));
 const mic=iconButton('mic','Gravar mensagem de voz',beginVoice);mic.classList.add('chat-mic');
 attachments.append(attach,emojiButton,stickerButton,file);
 form.append(attachments,text,mic,send);feedback.classList.add('chat-feedback');
 const note=el('small','Chat comum • sem criptografia ponta a ponta','chat-note');
 const replyBar=el('div',undefined,'chat-reply-bar');replyBar.hidden=true;
 const voiceBar=el('div',undefined,'chat-voice-bar');voiceBar.hidden=true;
 shell.append(top,history,feedback,picker,replyBar,voiceBar,form,note);app.append(shell);
 let chat=null,busy=false,clearing=false,sending=false,lastSignature=null,initial=true;
 let pickerMode='',replyTarget=null,actionDialog=null;
 let activityTimer=null,activityBusy=false,lastInput=0,lastActivity='idle',activitySent=0;
 function localActivity(){return voiceState==='recording'?'recording':Date.now()-lastInput<3000&&text.value.trim()?'typing':'idle';}
 async function activityTick(){
  if(!active()||document.hidden||chat?.status!=='accepted'||activityBusy)return;
  activityBusy=true;
  try{
   const state=localActivity(),now=Date.now();
   if(state!==lastActivity||(state!=='idle'&&now-activitySent>=2500)){
    await api(route+'/activity',{method:'POST',data:{state}});
    lastActivity=state;activitySent=now;
   }
   if(!active()||document.hidden)return;
   const result=await api(route+'/activity');if(!active()||document.hidden)return;
   subtitle.textContent=result.state==='typing'?'Digitando…':result.state==='recording'?'Gravando áudio…':'Conversa autorizada';
   subtitle.classList.toggle('peer-active',result.state!=='idle');
  }catch{}finally{activityBusy=false;}
 }
 function clearActivity(){
  lastInput=0;lastActivity='idle';activitySent=0;
  // An in-flight update may outlive navigation; the server TTL bounds this case.
  if(account?.id===user&&chat?.status==='accepted')api(route+'/activity',{method:'POST',data:{state:'idle'}}).catch(()=>{});
  subtitle.classList.remove('peer-active');
 }
 function audioPlayer(item){
  const url=voiceURL(item.audio);
  if(!url)return el('p','Áudio indisponível');
  const wrap=el('div',undefined,'voice-player'),audio=el('audio');audio.preload='none';audio.src=url;audio.hidden=true;
  const play=iconButton('play','Reproduzir áudio',async()=>{try{if(audio.paused)await audio.play();else audio.pause();}catch{feedback.textContent='Não foi possível reproduzir o áudio.';}});
  play.classList.add('voice-play');
  const body=el('div',undefined,'voice-player-body'),wave=el('div',undefined,'voice-wave');
  const peaks=waveform(item.audio,36),bars=[];
  for(const peak of peaks){const bar=el('span');bar.style.height=Math.max(3,Math.round(peak*29))+'px';wave.append(bar);bars.push(bar);}
  wave.setAttribute('aria-hidden','true');
  const seek=el('input');seek.type='range';seek.min='0';seek.max='1000';seek.value='0';seek.setAttribute('aria-label','Posição do áudio');
  const line=el('div',undefined,'voice-player-meta'),time=el('small',voiceClock(item.duration_ms));
  const speed=button('1×',()=>{const rates=[1,1.5,2];audio.playbackRate=rates[(rates.indexOf(audio.playbackRate)+1)%rates.length];speed.textContent=audio.playbackRate+'×';});speed.className='voice-speed';speed.setAttribute('aria-label','Alterar velocidade de reprodução');
  line.append(time,speed);body.append(wave,seek,line);wrap.append(play,body,audio);
  const duration=()=>Number.isFinite(audio.duration)&&audio.duration>0?audio.duration:item.duration_ms/1000;
  function progress(){const d=duration(),ratio=d>0?audio.currentTime/d:0;seek.value=String(Math.round(ratio*1000));time.textContent=voiceClock(audio.currentTime*1000)+' / '+voiceClock(d*1000);bars.forEach((b,i)=>b.classList.toggle('played',i/bars.length<ratio));}
  seek.oninput=()=>{const d=duration();if(d>0){audio.currentTime=d*Number(seek.value)/1000;progress();}};
  audio.addEventListener('timeupdate',progress);audio.addEventListener('loadedmetadata',progress);
  function playState(){play.replaceChildren(chatIcon(audio.paused?'play':'pause'));play.setAttribute('aria-label',audio.paused?'Reproduzir áudio':'Pausar áudio');}
  audio.addEventListener('play',()=>{for(const other of shell.querySelectorAll('audio'))if(other!==audio)other.pause();playState();});
  audio.addEventListener('pause',playState);audio.addEventListener('ended',()=>{playState();progress();});
  return wrap;
 }
 let recorder=null,voiceState='',draftVoice=null,voiceToken=0;
 function cancelVoice(){
  voiceToken++;recorder?.cancel();recorder=null;voiceState='';draftVoice=null;
  for(const audio of voiceBar.querySelectorAll('audio'))audio.pause();
  voiceBar.hidden=true;voiceBar.replaceChildren();if(active())syncControls();
 }
 function discardOnHide(){if(document.hidden){if(voiceState)cancelVoice();clearActivity();}}
 function pageExit(){cancelVoice();clearActivity();}
 document.addEventListener('visibilitychange',discardOnHide);
 window.addEventListener('pagehide',pageExit);
 disposeChat=()=>{
  disposed=true;clearInterval(activityTimer);clearActivity();cancelVoice();for(const audio of history.querySelectorAll('audio'))audio.pause();
  document.removeEventListener('visibilitychange',discardOnHide);window.removeEventListener('pagehide',pageExit);
 };
 function voicePanel(label,controls){
  const detail=el('div',undefined,'voice-status');detail.append(el('span',undefined,'voice-dot'),el('strong',label));
  voiceBar.replaceChildren(detail,...controls);voiceBar.hidden=false;
  return detail.lastChild;
 }
 async function beginVoice(){
  if(!active()||busy||sending||clearing||voiceState||chat?.status!=='accepted')return;
  picker.hidden=true;pickerMode='';voiceState='opening';const token=++voiceToken;
  voicePanel('Solicitando microfone…',[button('Cancelar',cancelVoice)]);syncControls();
  const current=captureVoice({
   onProgress:ms=>{if(active()&&token===voiceToken&&voiceState==='recording')clockLabel.textContent='Gravando · '+voiceClock(ms)+' / 0:30';},
   onDone:result=>{
    if(!active()||token!==voiceToken)return;
    recorder=null;if(result.duration_ms<300){cancelVoice();feedback.textContent='Gravação muito curta.';return;}
    draftVoice=result;voiceState='ready';
    const audio=el('audio');audio.controls=true;audio.preload='metadata';audio.src=voiceURL(result.audio);
    const confirmSend=button('Enviar áudio',async()=>{
     if(!active()||busy||sending||clearing||!draftVoice||chat?.status!=='accepted')return;
     const content=draftVoice;cancelVoice();await sendContent(content);
    });confirmSend.className='voice-confirm';
    voicePanel('Áudio pronto · '+voiceClock(result.duration_ms),[audio,button('Descartar',cancelVoice),confirmSend]);
    syncControls();
   },
   onError:error=>{if(active()&&token===voiceToken){cancelVoice();feedback.textContent=error.message||'Não foi possível acessar o microfone.';}}
  });
  let clockLabel=el('span');recorder=current;
  if(await current.start()&&active()&&token===voiceToken){
   voiceState='recording';activityTick();
   clockLabel=voicePanel('Gravando · 0:00 / 0:30',[button('Cancelar',cancelVoice),button('Parar',()=>{if(voiceState==='recording'){voiceState='finishing';clockLabel.textContent='Finalizando…';current.finish();}})]);
   syncControls();
  }
 }
 function clearReply(){replyTarget=null;replyBar.hidden=true;replyBar.replaceChildren();}
 function chooseReply(item){
  if(chat?.status!=='accepted'||!active())return;
  replyTarget={id:item.id,direction:item.direction};replyBar.hidden=false;
  const detail=el('div');detail.append(el('strong','Respondendo a '+(item.direction==='outgoing'?'você':chat.label)),el('span',messagePreview(item)));
  const cancel=button('×',clearReply);cancel.setAttribute('aria-label','Cancelar resposta');replyBar.replaceChildren(detail,cancel);text.focus();
 }
 async function forwardMessage(item,dialog){
  if(!active()||sending||clearing||busy)return;
  const targets=await api('/conversations');if(!active()||!dialog.isConnected)return;
  const choices=targets.items.filter(t=>t.status==='accepted'&&t.id!==id);
  const picker=select(choices.map(t=>[t.id,t.label]),'Conversa de destino');const feedback=status();
  dialog.replaceChildren(el('h2','Encaminhar mensagem'),el('p',messagePreview(item)),el('small','O destinatário receberá uma nova mensagem, sem nome ou referência do contato original.'));
  if(!choices.length){dialog.append(el('p','Nenhuma outra conversa autorizada.'),button('Voltar',()=>dialog.close()));return;}
  const submit=button('Encaminhar',async()=>{
   if(!active()||sending||clearing||busy)return;
   const target=choices.find(t=>t.id===picker.value);if(!target)return;
   if(!confirm('Encaminhar para '+target.label+'?'))return;
   sending=true;syncControls();submit.disabled=true;
   try{
    const payload=item.kind==='sticker'?{kind:'sticker',sticker:item.sticker}:{kind:'text',text:item.text};
    const copy={id:crypto.randomUUID(),account:user,conversation:target.id,label:target.label,direction:'outgoing',sender_name:target.self_label||'Você',...payload,forwarded:true,created_at:Date.now(),status:'pending'};
    await saveLocal([copy]);if(!active())return;
    const receipt=await api('/conversations/'+target.id+'/messages',{method:'POST',data:{id:copy.id,...payload,forwarded:true}});
    await saveLocal([{...copy,status:'queued',created_at:receipt.created_at}]);
    if(active()){dialog.close();feedback.textContent='Encaminhada para '+target.label+'.';}
   }catch(error){feedback.textContent=error.message+' Se a mensagem ficou pendente, tente reenviar na conversa de destino.';submit.disabled=false;}
   finally{sending=false;if(active())syncControls();}
  });
  dialog.append(field('Destino',picker),submit,button('Cancelar',()=>dialog.close()),feedback);
 }
 function reportPrivateMessage(item,dialog){
  const reason=select(reasons,'Motivo da denúncia'),detail=el('textarea');detail.maxLength=500;detail.rows=3;
  const include=el('input');include.type='checkbox';include.checked=false;
  const consent=el('label',undefined,'private-consent');consent.append(include,el('span','Compartilhar uma cópia desta mensagem com a moderação'));
  const reportFeedback=status(),submit=button('Enviar denúncia',async()=>{
   if(!active()||busy||sending||clearing)return;
   const kind=item.kind||'text';let evidence;
   if(include.checked)evidence=kind==='photo'?{photo:item.photo}:kind==='voice'?{audio:item.audio}:kind==='sticker'?{sticker:item.sticker}:{text:item.text};
   submit.disabled=true;
   try{await api(route+'/report',{method:'POST',data:{message_id:item.id,kind,reason:reason.value,detail:detail.value,share_evidence:include.checked,evidence}});if(active()){dialog.close();feedback.textContent='Denúncia enviada à moderação.';}}
   catch(error){reportFeedback.textContent=error.message;submit.disabled=false;}
  });
  dialog.replaceChildren(el('h2','Denunciar mensagem'),el('p',messagePreview(item),'action-preview'),field('Motivo',reason),field('Descrição opcional',detail),consent,el('small','A denúncia fica armazenada separadamente do chat. A cópia é opcional e poderá ser acessada por moderadores.'),submit,button('Cancelar',()=>dialog.close()),reportFeedback);
 }
 function openMessageActions(item){
  if(!active()||actionDialog?.open)return;
  const dialog=el('dialog',undefined,'chat-action-dialog');actionDialog=dialog;
  dialog.append(el('h2','Opções da mensagem'),el('p',messagePreview(item),'action-preview'));
  if(chat?.status==='accepted')dialog.append(button('Responder',()=>{dialog.close();chooseReply(item);}));
  if((item.kind||'text')==='text')dialog.append(button('Copiar texto',async()=>{
   try{await navigator.clipboard.writeText(item.text||'');dialog.close();feedback.textContent='Texto copiado.';}catch{const copy=el('textarea');copy.value=item.text||'';copy.readOnly=true;dialog.append(copy);copy.select();}
  }));
  if(['text','sticker'].includes(item.kind||'text'))dialog.append(button('Encaminhar',async()=>{try{await forwardMessage(item,dialog);}catch(error){dialog.append(el('p',error.message,'feedback'));}}));
  if(item.direction==='incoming'&&['accepted','closed'].includes(chat?.status))dialog.append(button('Denunciar mensagem',()=>reportPrivateMessage(item,dialog)));
  dialog.append(button('Apagar para mim',async()=>{
   if(!active()||sending||busy||clearing||!confirm('Apagar apenas neste navegador? Isso não apaga a cópia do destinatário nem cancela uma mensagem já enviada.'))return;
   clearing=true;syncControls();try{
    for(const audio of history.querySelectorAll('audio'))audio.pause();
    await deleteLocalMessage(user,id,item.direction,item.id);if(replyTarget?.id===item.id&&replyTarget.direction===item.direction)clearReply();
    dialog.close();await showHistory();feedback.textContent='Mensagem apagada neste navegador.';
   }catch(error){feedback.textContent=error.message;}finally{clearing=false;syncControls();}
  }));
  dialog.append(button('Cancelar',()=>dialog.close()));dialog.addEventListener('close',()=>{dialog.remove();if(actionDialog===dialog)actionDialog=null;});shell.append(dialog);dialog.showModal();
 }
 function syncControls(){const enabled=chat?.status==='accepted'&&!sending&&!clearing&&!busy&&!voiceState;send.disabled=!enabled||!text.value.trim();text.disabled=chat?.status!=='accepted'||!!voiceState;for(const b of [attach,emojiButton,stickerButton,mic])b.disabled=!enabled;for(const b of voiceBar.querySelectorAll('.voice-confirm'))b.disabled=chat?.status!=='accepted'||busy||sending||clearing;for(const b of picker.querySelectorAll('button'))b.disabled=!enabled;}
 function togglePicker(mode){
  if(pickerMode===mode&&!picker.hidden){picker.hidden=true;pickerMode='';return;}
  pickerMode=mode;picker.hidden=false;picker.replaceChildren();
  const title=el('div',undefined,'picker-top');title.append(el('strong',mode==='emoji'?'Emojis':'Figurinhas · LivreLocal'),button('Fechar',()=>{picker.hidden=true;pickerMode='';}));picker.append(title);
  const grid=el('div',undefined,mode==='emoji'?'emoji-grid':'sticker-grid');
  if(mode==='emoji'){
   for(const emoji of emojis){const b=button(emoji,()=>{
    const start=text.selectionStart,end=text.selectionEnd;
    if(text.value.length-(end-start)+emoji.length>2000)return;
    text.setRangeText(emoji,start,end,'end');lastInput=Date.now();syncControls();activityTick();text.focus();
   });b.setAttribute('aria-label','Inserir '+emoji);grid.append(b);}
  }else{
   for(const id of Object.keys(stickers)){const b=button('',()=>{picker.hidden=true;pickerMode='';sendContent({kind:'sticker',sticker:id});});b.append(stickerArt(id));b.setAttribute('aria-label','Enviar figurinha '+stickers[id].label);grid.append(b);}
  }
  picker.append(grid);syncControls();
 }
 file.onchange=async()=>{
  const selected=file.files?.[0];file.value='';if(!selected||!active())return;
  if(!confirm(IMAGE_DECLARATION+' Não envie nudez ou conteúdo sexual.'))return;
  if(sending||clearing||busy||chat?.status!=='accepted')return;
  sending=true;syncControls();
  try{const photo=await prepareChatPhoto(selected);await sendContent({kind:'photo',photo,photo_policy:IMAGE_POLICY_VERSION},true);}
  catch(error){feedback.textContent=error.message;}
  finally{sending=false;if(active())syncControls();}
 };
 text.addEventListener('input',()=>{lastInput=Date.now();syncControls();activityTick();});
 text.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing&&!send.disabled){event.preventDefault();form.requestSubmit();}});
 async function showHistory(){
  const rows=await localMessages(user,id);if(!active())return;
  if(!chat&&rows.length){heading.textContent=rows[rows.length-1].label||'Conversa privada';setChatAvatar(peerAvatar,heading.textContent,null);}
  const signature=JSON.stringify([chat?.status,chat?.label,chat?.self_label,chat?.avatar_url,chat?.self_avatar_url,rows.map(r=>[r.id,r.direction,r.status,r.created_at,r.kind,r.text,r.sticker,r.photo?.length,r.audio?.length,r.duration_ms,r.reply_to,r.forwarded])]);if(signature===lastSignature)return;if([...history.querySelectorAll('audio')].some(a=>!a.paused&&!a.ended))return;lastSignature=signature;
  const stick=initial||history.scrollHeight-history.scrollTop-history.clientHeight<90;const previous=history.scrollTop;
  history.replaceChildren();
  if(!rows.length)history.append(messageEmpty('Comece a conversa','As mensagens desta conversa ficarão neste navegador.'));
  const originalMessages=new Map(rows.map(r=>[r.direction+':'+r.id,r]));
  let day='',previousDirection=null;
  for(const item of rows){
   const date=new Date(item.created_at),nextDay=date.toLocaleDateString('pt-BR');
   if(nextDay!==day){history.append(el('div',nextDay,'chat-day'));day=nextDay;previousDirection=null;}
   const outgoing=item.direction==='outgoing',bubble=el('article',undefined,'chat-bubble '+(outgoing?'sent':'received')),meta=el('div',undefined,'chat-meta');
   if(item.forwarded)bubble.append(el('small','↪ Encaminhada','chat-forwarded'));
   if(item.reply_to){
    const originalDirection=outgoing?item.reply_to.direction:(item.reply_to.direction==='outgoing'?'incoming':'outgoing');
    const original=originalMessages.get(originalDirection+':'+item.reply_to.id);
    const quote=button('',()=>{
     const target=document.getElementById('msg-'+originalDirection+'-'+item.reply_to.id);
     if(target){target.scrollIntoView({block:'center',behavior:'smooth'});target.classList.add('chat-highlight');target.focus({preventScroll:true});}
    });
    quote.className='chat-quote';quote.disabled=!original;
    quote.append(el('strong',original?(originalDirection==='outgoing'?'Você':chat?.label||original.sender_name||'Contato'):'Resposta'),el('span',messagePreview(original)));
    bubble.append(quote);
   }
   if(item.kind==='photo'&&typeof item.photo==='string'&&/^[A-Za-z0-9+/]+={0,2}$/.test(item.photo)&&item.photo.length<=Math.ceil(1024*1024/3)*4){
    const image=el('img');image.className='chat-photo';image.src='data:image/jpeg;base64,'+item.photo;image.alt='Foto enviada na conversa';image.loading='lazy';image.decoding='async';
    const preview=button('',()=>{const dialog=el('dialog',undefined,'chat-image-dialog'),full=el('img');full.src=image.src;full.alt=image.alt;dialog.append(full,button('Fechar',()=>dialog.close()));dialog.addEventListener('close',()=>dialog.remove());shell.append(dialog);dialog.showModal();});
    preview.className='chat-photo-button';preview.setAttribute('aria-label','Ampliar foto');preview.append(image);bubble.classList.add('photo-bubble');bubble.append(preview);
   }else if(item.kind==='voice'){
    bubble.classList.add('voice-bubble');bubble.append(audioPlayer(item));
   }else if(item.kind==='sticker'){bubble.classList.add('sticker-bubble');bubble.append(stickerArt(item.sticker));}
   else bubble.append(el('p',item.text||'Mensagem indisponível'));
   meta.append(el('small',date.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})));
   if(outgoing){const indicator=el('span',undefined,'chat-receipt');indicator.title=item.status==='delivered'?'Recebida e armazenada pelo dispositivo destinatário (não indica leitura)':item.status==='queued'?'Aceita pelo servidor, não significa entregue':'Pendente de envio';indicator.setAttribute('aria-label',indicator.title);indicator.classList.toggle('delivered',item.status==='delivered');indicator.append(chatIcon(item.status==='delivered'?'doublecheck':item.status==='queued'?'check':'clock'));meta.append(indicator);}
   const messageMenu=iconButton('more','Opções desta mensagem',()=>openMessageActions(item));messageMenu.classList.add('chat-message-menu');meta.append(messageMenu);
   bubble.append(meta);
   if(item.status==='pending'&&outgoing&&chat?.status==='accepted'){
    bubble.append(button('Tentar novamente',async()=>{if(sending||clearing||busy||!active())return;sending=true;syncControls();try{await transmit(item);await showHistory();}catch(error){feedback.textContent=error.message;}finally{sending=false;syncControls();}}));
   }
   const sender=outgoing?(chat?.self_label||item.sender_name||'Você'):(chat?.label||item.sender_name||item.label||'Pessoa');
   const groupStart=previousDirection!==item.direction;
   const messageRow=el('div',undefined,'chat-message-row '+(outgoing?'sent':'received')+(groupStart?' group-start':''));
   messageRow.id='msg-'+item.direction+'-'+item.id;messageRow.tabIndex=-1;
   const column=el('div',undefined,'chat-message-column');
   if(groupStart)column.append(el('span',sender,'chat-sender-name'));
   column.append(bubble);
   if(groupStart)messageRow.append(chatAvatar(sender,outgoing?chat?.self_avatar_url:chat?.avatar_url));
   else messageRow.append(el('span',undefined,'chat-avatar-spacer'));
   messageRow.append(column);history.append(messageRow);previousDirection=item.direction;
  }
  history.scrollTop=stick?history.scrollHeight:previous;initial=false;
 }
 async function transmit(item){
  if(!active())return;
  const result=await api(route+'/messages',{method:'POST',data:{id:item.id,kind:item.kind||'text',text:item.text,photo:item.photo,photo_policy:item.photo_policy,sticker:item.sticker,audio:item.audio,reply_to:item.reply_to,forwarded:item.forwarded}});
  await saveLocal([{...item,...(result.photo?{photo:result.photo}:{}),status:'queued',created_at:result.created_at}]);
 }
 async function refresh(){
  if(!active()||busy||clearing||sending)return;busy=true;
  try{
   chat=await api(route);if(!active())return;
   heading.textContent=chat.label;setChatAvatar(peerAvatar,chat.label,chat.avatar_url);if(chat.status!=='accepted'||!subtitle.classList.contains('peer-active'))subtitle.textContent=chat.status==='accepted'?'Conversa autorizada':'Conversa encerrada ou indisponível';
   if(chat.status!=='accepted'){cancelVoice();await showHistory();return;}
   const {items}=await api(route+'/messages');if(!active())return;
   if(items.length){
    await saveLocal(items.map(item=>({...item,account:user,conversation:id,label:chat.label,direction:'incoming',sender_name:chat.label,status:'received'})));
    if(!active())return;
    await api(route+'/messages/ack',{method:'POST',data:{ids:items.map(item=>item.id)}});pollInbox();
   }
   if(active()){const receipts=await api(route+'/messages/receipts');if(!active())return;if(receipts.items.length)await applyReceipts(user,id,receipts.items);}
   if(active()){feedback.textContent='';await showHistory();}
  }catch(error){
   if(active()){if(error.status===404){cancelVoice();chat=null;setChatAvatar(peerAvatar,heading.textContent,null);}subtitle.textContent=error.status===404?'Histórico local • conversa indisponível':'Falha de conexão';feedback.textContent=error.status===404?'Conversa encerrada ou expirada.':error.message;try{await showHistory();}catch{}}
  }finally{busy=false;if(active())syncControls();}
 }
 async function sendContent(content,alreadySending=false){
  if(!active()||(!alreadySending&&sending)||busy||clearing||voiceState||chat?.status!=='accepted')return;
  sending=true;syncControls();
  try{
   const item={id:crypto.randomUUID(),account:user,conversation:id,label:chat.label,direction:'outgoing',sender_name:chat.self_label||'Você',...content,...(replyTarget?{reply_to:{...replyTarget}}:{}),created_at:Date.now(),status:'pending'};
   await saveLocal([item]);clearReply();if(content.kind==='text'){text.value='';lastInput=0;activityTick();}await showHistory();history.scrollTop=history.scrollHeight;await transmit(item);feedback.textContent='';
  }catch(error){feedback.textContent=error.message;}
  finally{sending=false;if(active()){syncControls();try{await showHistory();}catch(error){feedback.textContent=error.message;}text.focus();}}
 }
 form.onsubmit=event=>{event.preventDefault();const value=text.value.trim();if(value)sendContent({kind:'text',text:value});};
 async function showSecurity(){
  if(!active()||chat?.status!=='accepted'||actionDialog?.open)return;
  const dialog=el('dialog',undefined,'chat-action-dialog security-dialog');actionDialog=dialog;
  const area=el('div'),notice=status();
  dialog.append(el('h2','Códigos de segurança'),el('p','Verificação experimental de chaves. As mensagens atuais ainda podem ser lidas pelo servidor.'),area,notice,button('Fechar',()=>dialog.close()));
  dialog.addEventListener('close',()=>{dialog.remove();if(actionDialog===dialog)actionDialog=null;});shell.append(dialog);dialog.showModal();
  const visible=()=>active()&&dialog.open&&dialog.isConnected;
  const format=value=>value.match(/.{1,4}/g).join(' ');
  async function load(){
   area.replaceChildren(el('p','Consultando chaves…'));notice.textContent='';
   const own=await api('/me/keys');if(!visible())return;
   if(!own.key){area.replaceChildren(el('p','Gere suas chaves primeiro em Dispositivos conectados.'),link('Abrir dispositivos','#dispositivos'));return;}
   const local=await localDeviceKey(user,own.session_id);
   if(!visible())return;
   if(own.account_id!==user||!local||await identityFingerprint(local)!==own.key.fingerprint){area.replaceChildren(el('p','Identidade local não corresponde ao registro. Entre novamente para gerar novas chaves.'));return;}
   await prunePins();
   const result=await api(route+'/keys');if(!visible())return;
   area.replaceChildren(el('h3','Seu código'),el('code',format(own.key.fingerprint),'device-fingerprint'),button('Copiar meu código',async()=>{try{await navigator.clipboard.writeText(own.key.fingerprint);notice.textContent='Código copiado.';}catch{notice.textContent='Copie o código manualmente.';}}),el('h3','Dispositivos do contato'),el('small','Peça o código completo ao contato por um canal independente e confiável. Não copie o código da própria lista para confirmá-lo.'));
   if(!result.items.length)area.append(el('p','O contato ainda não registrou chaves.'));
   for(const peer of result.items){
    if(!visible())return;
    const panel=el('div',undefined,'security-peer'),pin=await getPin(user,own.session_id,id,peer.session_id);
    if(!visible())return;
    panel.append(el('strong','Sessão '+peer.session_id.slice(0,8)));
    if(pin){
     try{await verifyPeerKey(peer,pin.fingerprint);panel.append(el('p','Código conferido neste navegador.','security-confirmed'));}
     catch{panel.append(el('p','Atenção: chave diferente da conferida.','security-alert'));}
     panel.append(button('Remover confirmação',async()=>{if(!confirm('Remover a confirmação deste código?'))return;try{await forgetPin(user,own.session_id,id,peer.session_id);if(visible())await load();}catch(error){notice.textContent=error.message;}}));
    }else{
     const code=input('text',100);code.autocomplete='off';code.placeholder='Código recebido por outro canal';
     const confirmKey=button('Conferir código',async()=>{
      if(!visible())return;confirmKey.disabled=true;
      try{
       const fresh=await api(route+'/keys');if(!visible())return;
       const currentPeer=fresh.items.find(p=>p.session_id===peer.session_id);
       if(!currentPeer)throw Error('A sessão do contato não está mais disponível.');
       if(!confirm('Você comparou o código por um canal independente e confiável?'))return;
       await confirmPin({account:user,session:own.session_id,conversation:id,peer:currentPeer,fingerprint:code.value,expires_at:own.expires_at});
       if(visible())await load();
      }catch(error){notice.textContent=error.message;}finally{confirmKey.disabled=false;}
     });
     panel.append(field('Código SHA-256 do contato',code),confirmKey);
    }
    area.append(panel);
   }
  }
  try{await load();}catch(error){if(visible())notice.textContent=error.message;}
 }
 options.append(button('Canal cifrado experimental',()=>{menu.open=false;if(!active()||busy||sending||clearing||chat?.status!=='accepted')return;if((text.value.trim()||voiceState)&&!confirm('Abrir canal cifrado? O rascunho atual será descartado.'))return;location.hash='chat-cifrado/'+id;}),button('Códigos de segurança',()=>{menu.open=false;showSecurity();}),button('Atualizar mensagens',()=>{menu.open=false;refresh();}),button('Bloquear contato',async()=>{
  menu.open=false;if(!active()||busy||sending||clearing||!chat||!confirm('Bloquear este contato? As conversas entre vocês serão encerradas e novas mensagens não poderão ser enviadas.'))return;
  cancelVoice();clearing=true;syncControls();
  try{await api(route+'/block',{method:'POST'});if(active()){chat=null;location.hash='mensagens';pollInbox();}}
  catch(error){feedback.textContent=error.message;}finally{clearing=false;if(active())syncControls();}
 }),button('Encerrar conversa',async()=>{
  menu.open=false;if(!active()||busy||sending||clearing||voiceState||chat?.status!=='accepted'||!confirm('Encerrar esta conversa?'))return;
  try{chat=await api(route,{method:'POST',data:{action:'close'}});await refresh();}catch(error){feedback.textContent=error.message;}
 }),button('Apagar histórico local',async()=>{
  menu.open=false;if(busy||sending||clearing||!active())return;
  if(!confirm('Apagar as mensagens locais? Mensagens pendentes podem aparecer novamente.'))return;
  cancelVoice();for(const audio of history.querySelectorAll('audio'))audio.pause();clearing=true;syncControls();try{await clearLocal(user,id);await showHistory();feedback.textContent='Histórico local apagado.';}catch(error){feedback.textContent=error.message;}finally{clearing=false;syncControls();}
 }));
 syncControls();
 try{await showHistory();}catch(error){feedback.textContent=error.message;}
 if(!active())return;
 listingTimer=setInterval(()=>{if(!document.hidden)refresh();},5000);activityTimer=setInterval(activityTick,2000);await refresh();activityTick();
}
async function sealedChatScreen(id,current){
  if(!account)return gate();
  const user=account.id,route='/conversations/'+id;
  const dialog=el('section',undefined,'messages-shell chat-shell sealed-chat-shell');
  const top=el('header',undefined,'messages-top'),copy=el('div',undefined,'msg-heading');
  const heading=el('h1','Conversa privada'),subtitle=el('small','Canal cifrado experimental','sealed-mode-label'),avatar=chatAvatar();
  const back=chatBack('#mensagens','Voltar às mensagens');
  const normal=button('Chat comum',()=>{
   if(working||!visible())return;
   if(confirm('Abrir o chat comum? Mensagens enviadas nele não usam criptografia ponta a ponta. Rascunhos deste canal serão descartados.'))location.hash='chat/'+id;
  });normal.className='sealed-switch';
  copy.append(heading,subtitle);top.append(back,avatar,copy,normal);
  let chat=null;
  const active=()=>current===revision&&account?.id===user;
  const area=el('div'),notice=status(),feed=el('div',undefined,'sealed-feed'),composer=el('form',undefined,'form'),draft=el('textarea');
  draft.maxLength=2000;draft.rows=2;draft.placeholder='Mensagem cifrada de teste';draft.required=true;
  const sendButton=el('button','Enviar cifrada','primary');sendButton.type='submit';const tools=el('div',undefined,'toolbar sealed-tools'),mediaPanel=el('div',undefined,'sealed-media-panel'),photoInput=el('input');photoInput.type='file';photoInput.accept='image/jpeg,image/png,image/webp';photoInput.hidden=true;
  const photoButton=iconButton('attach','Enviar foto cifrada',()=>photoInput.click()),stickerButton=iconButton('sticker','Figurinhas cifradas',chooseSticker),voiceButton=iconButton('mic','Gravar áudio cifrado',recordVoice);
  const emojiButton=iconButton('smile','Emojis',chooseEmoji);
  tools.append(photoButton,emojiButton,stickerButton,voiceButton,photoInput);
  const composeRow=el('div',undefined,'sealed-compose-row');
  draft.setAttribute('aria-label','Mensagem cifrada');sendButton.replaceChildren(chatIcon('send'));sendButton.setAttribute('aria-label','Enviar cifrada');sendButton.title='Enviar cifrada';
  const replyBar=el('div',undefined,'chat-reply-bar');replyBar.hidden=true;
  composeRow.append(tools,draft,sendButton);composer.append(replyBar,mediaPanel,composeRow);composer.hidden=true;
  const banner=el('div',undefined,'sealed-mode-banner');banner.append(chatIcon('lock'),el('span','Canal experimental separado • Não auditado. Não envie dados sensíveis.'));
  area.className='sealed-settings';notice.classList.add('chat-feedback');feed.setAttribute('aria-label','Histórico cifrado');feed.tabIndex=0;
  composer.classList.add('sealed-composer');
  const refreshButton=button('Atualizar',async()=>{if(!visible()||working||mediaBusy)return;working=true;try{await load();}catch(e){hideHistory();notice.textContent=e.message;}finally{working=false;}});
  const blockButton=button('Bloquear contato',async()=>{if(!visible()||working||!chat||!confirm('Bloquear este contato e encerrar as conversas?'))return;working=true;cancelMedia();try{await api(route+'/block',{method:'POST'});if(visible())location.hash='mensagens';}catch(e){notice.textContent=e.message;}finally{working=false;}});
  const controls=el('div',undefined,'sealed-top-controls');controls.append(refreshButton,blockButton);
  dialog.append(top,banner,controls,area,feed,notice,composer);app.append(dialog);
  let timer=null,working=false,stopped=false,own,identity,peer,pin,lastSignature='',recorder=null,mediaBusy=false,mediaEpoch=0,lastMode=null,replyTarget=null,messageDialog=null;
  const visible=()=>!stopped&&active()&&dialog.isConnected;
  function hideHistory(){clearReply();closeMessageDialog();cancelMedia();for(const a of feed.querySelectorAll('audio'))a.pause();feed.replaceChildren();lastSignature='';composer.hidden=true;}
  function close(){if(stopped)return;stopped=true;clearInterval(timer);document.removeEventListener('visibilitychange',onVisibility);window.removeEventListener('pagehide',close);draft.value='';hideHistory();dialog.remove();}
  disposeChat=close;
  function onVisibility(){if(document.hidden){cancelMedia();for(const a of feed.querySelectorAll('audio'))a.pause();}else poll();}
  document.addEventListener('visibilitychange',onVisibility);window.addEventListener('pagehide',close,{once:true});
  function cancelMedia(){
   mediaEpoch++;recorder?.cancel();recorder=null;mediaBusy=false;
   for(const a of mediaPanel.querySelectorAll('audio'))a.pause();
   mediaPanel.replaceChildren();photoButton.disabled=emojiButton.disabled=stickerButton.disabled=voiceButton.disabled=false;sendButton.disabled=false;
  }
  function beginMedia(){
   cancelMedia();mediaBusy=true;photoButton.disabled=emojiButton.disabled=stickerButton.disabled=voiceButton.disabled=true;sendButton.disabled=true;return mediaEpoch;
  }
  function chooseEmoji(){
   if(!visible()||working||mediaBusy||composer.hidden)return;
   beginMedia();const grid=el('div',undefined,'emoji-grid');
   for(const emoji of emojis)grid.append(button(emoji,()=>{
    if(!visible()||working||composer.hidden)return;
    if(draft.value.length-(draft.selectionEnd-draft.selectionStart)+emoji.length<=2000)draft.setRangeText(emoji,draft.selectionStart,draft.selectionEnd,'end');
    cancelMedia();draft.focus();
   }));
   mediaPanel.append(grid,button('Cancelar',cancelMedia));
  }
  function chooseSticker(){
   if(!visible()||working||mediaBusy||composer.hidden)return;
   beginMedia();const grid=el('div',undefined,'sticker-grid');
   for(const id of Object.keys(stickers)){
    const b=button('',()=>{if(!visible()||working||composer.hidden)return;cancelMedia();sendContent({kind:'sticker',sticker:id});});b.append(stickerArt(id));grid.append(b);
   }
   mediaPanel.append(grid,button('Cancelar',cancelMedia));
  }
  photoInput.onchange=async()=>{
   const file=photoInput.files?.[0];photoInput.value='';
   if(!file||!visible()||working||mediaBusy||composer.hidden)return;
   const epoch=beginMedia();
   try{
    const photo=await prepareChatPhoto(file);
    if(!visible()||epoch!==mediaEpoch)return;
    if(atob(photo).length>MAX_SEALED_PHOTO)throw Error('Foto maior que 512 KiB após compressão. Escolha uma menor.');
    const content=await validateSealedMedia(unpackSealedContent(packSealedContent({kind:'photo',photo})));
    if(!visible()||epoch!==mediaEpoch)return;
    const img=el('img');img.alt='Prévia da foto';img.src='data:image/jpeg;base64,'+content.photo;
    mediaPanel.append(img,el('small','Envie somente imagens autorizadas e adequadas às regras da plataforma.'),button('Enviar foto cifrada',()=>{if(working||!visible()||composer.hidden)return;if(!confirm(IMAGE_DECLARATION+' Não envie nudez ou conteúdo sexual.'))return;cancelMedia();sendContent(content);}),button('Descartar',cancelMedia));
   }catch(e){if(visible()&&epoch===mediaEpoch){cancelMedia();notice.textContent=e.message;}}
  };
  async function recordVoice(){
   if(!visible()||working||mediaBusy||composer.hidden)return;
   const epoch=beginMedia(),label=el('p','Solicitando microfone…');
   mediaPanel.append(label,button('Cancelar',cancelMedia));
   const current=captureVoice({
    onProgress:ms=>{if(visible()&&epoch===mediaEpoch)label.textContent='Gravando '+voiceClock(ms)+' / 0:30';},
    onDone:clip=>{
     if(!visible()||epoch!==mediaEpoch)return;recorder=null;
     if(clip.duration_ms<300){cancelMedia();notice.textContent='Gravação muito curta.';return;}
     const audio=el('audio');audio.controls=true;audio.src=voiceURL(clip.audio);
     mediaPanel.replaceChildren(el('p','Prévia · '+voiceClock(clip.duration_ms)),audio,button('Enviar áudio cifrado',()=>{if(working||!visible()||composer.hidden)return;cancelMedia();sendContent(clip);}),button('Descartar',cancelMedia));
    },
    onError:e=>{if(visible()&&epoch===mediaEpoch){cancelMedia();notice.textContent=e.message;}}
   });recorder=current;
   if(await current.start()&&visible()&&epoch===mediaEpoch&&recorder===current){
    label.textContent='Gravando 0:00 / 0:30';
    const stop=button('Parar',()=>{stop.disabled=true;label.textContent='Finalizando…';current.finish();});mediaPanel.append(stop);
   }
  }
  function clearReply(){replyTarget=null;replyBar.hidden=true;replyBar.replaceChildren();}
  function preview(content){return messagePreview(content);}
  function closeMessageDialog(){
   if(messageDialog){const d=messageDialog;messageDialog=null;if(d.open)d.close();d.remove();}
  }
  function chooseReply(item,content){
   if(!visible()||composer.hidden||working||mediaBusy)return;
   replyTarget={sender:item.sender,id:item.id};
   const info=el('div');info.append(el('strong','Respondendo a '+(item.sender===own.session_id?'você':chat.label)),el('span',preview(content)));
   const cancel=button('×',clearReply);cancel.setAttribute('aria-label','Cancelar resposta');
   replyBar.replaceChildren(info,cancel);replyBar.hidden=false;draft.focus();
  }
  function reportMessage(item,content,d){
   const reason=select(reasons,'Motivo da denúncia'),detail=el('textarea');detail.maxLength=500;detail.rows=3;
   const include=el('input');include.type='checkbox';include.checked=false;
   const consent=el('label',undefined,'private-consent');
   consent.append(include,el('span','Autorizar o envio de uma cópia decifrada desta mensagem à moderação'));
   const reportStatus=status();
   const submit=button('Enviar denúncia',async()=>{
    if(!visible()||working||messageDialog!==d)return;
    if(include.checked&&!confirm('Compartilhar esta mensagem decifrada com a moderação? A cópia ficará armazenada separadamente e deixará de estar protegida pelo canal cifrado.'))return;
    working=true;submit.disabled=true;
    try{
     await checkPair();
     if(!visible()||messageDialog!==d)return;
     let evidence;
     if(include.checked)evidence=content.kind==='text'?{text:content.text}:content.kind==='sticker'?{sticker:content.sticker}:content.kind==='photo'?{photo:content.photo}:{audio:content.audio};
     await api(route+'/report',{method:'POST',data:{message_id:item.id,kind:content.kind,reason:reason.value,detail:detail.value,share_evidence:include.checked,evidence}});
     if(visible()){closeMessageDialog();notice.textContent='Denúncia enviada. Nenhuma outra mensagem foi compartilhada.';}
    }catch(e){if(visible())reportStatus.textContent=e.message;}
    finally{working=false;submit.disabled=false;}
   });
   d.replaceChildren(el('h2','Denunciar mensagem cifrada'),el('p','O relato será enviado à moderação. Por padrão, o conteúdo da mensagem não é incluído. A evidência voluntária não comprova autoria.'),field('Motivo',reason),field('Descrição opcional',detail),consent,submit,button('Cancelar',closeMessageDialog),reportStatus);
  }
  function messageActions(item,content){
   if(!visible()||working||mediaBusy||messageDialog||composer.hidden)return;
   const d=el('dialog',undefined,'chat-action-dialog');messageDialog=d;
   d.append(el('h2','Opções da mensagem'),el('p',preview(content),'action-preview'),button('Responder',()=>{closeMessageDialog();chooseReply(item,content);}));
   if(content.kind==='text')d.append(button('Copiar texto',async()=>{
    try{await navigator.clipboard.writeText(content.text);if(visible()){closeMessageDialog();notice.textContent='Texto copiado.';}}
    catch{if(visible())notice.textContent='Não foi possível acessar a área de transferência.';}
   }));
   if(item.sender!==own.session_id)d.append(button('Denunciar mensagem',()=>reportMessage(item,content,d)));
   d.append(button('Apagar para mim',async()=>{
    if(!visible()||working||!confirm('Apagar a cópia deste navegador? Isso não apaga a mensagem do outro dispositivo nem cancela uma entrega já enviada.'))return;
    working=true;
    try{
     for(const audio of feed.querySelectorAll('audio'))audio.pause();
     await deleteSealedMessage(user,own.session_id,id,item.sender,item.id);
     if(replyTarget?.id===item.id&&replyTarget.sender===item.sender)clearReply();
     closeMessageDialog();lastSignature='';await drawHistory();notice.textContent='Mensagem apagada neste navegador.';
    }catch(e){if(visible())notice.textContent=e.message;}finally{working=false;}
   }),button('Cancelar',closeMessageDialog));
   d.addEventListener('close',()=>{if(messageDialog===d)messageDialog=null;d.remove();},{once:true});dialog.append(d);d.showModal();
  }
  function renderContent(row,content){
   if(content.kind==='text')row.append(el('p',content.text));
   else if(content.kind==='sticker')row.append(stickerArt(content.sticker));
   else if(content.kind==='photo'){
    const reveal=button('Mostrar foto cifrada',()=>{const image=el('img');image.src='data:image/jpeg;base64,'+content.photo;image.alt='Foto da conversa';reveal.replaceWith(image);});row.append(reveal);
   }else if(content.kind==='voice'){
    const audio=el('audio');audio.controls=true;audio.preload='none';audio.src=voiceURL(content.audio);audio.setAttribute('aria-label','Mensagem de voz cifrada');
    audio.addEventListener('play',()=>{for(const other of dialog.querySelectorAll('audio'))if(other!==audio)other.pause();});
    row.append(audio,el('small',voiceClock(content.duration_ms)));
   }
  }
  async function checkPair(){
   if(!visible()||!peer||!pin)throw Error('Par indisponível.');
   const mode=await api(route+'/sealed'),currentPin=await getPin(user,own.session_id,id,peer.session_id);
   if(!visible()||!mode.ready||mode.peer_id!==peer.session_id||currentPin?.fingerprint!==pin.fingerprint)throw Error('Par cifrado indisponível ou código não conferido.');
  }
  async function drawHistory(){
   if(!visible()||!peer)return;
   const rows=(await readEnvelopes(user,own.session_id,id)).filter(r=>r.sender===peer.session_id&&r.envelope.recipient===own.session_id||r.sender===own.session_id&&r.envelope.recipient===peer.session_id);
   const signature=JSON.stringify(rows.map(r=>[r.sender,r.id,r.status,r.created_at,r.expires_at]));
   if(!visible()||signature===lastSignature)return;
   if([...feed.querySelectorAll('audio')].some(a=>!a.paused&&!a.ended))return;
   const fragment=document.createDocumentFragment(),decoded=new Map();
   for(const item of rows){
    if(!visible())return;
    try{
     const plain=await (item.sender===own.session_id?openSentMessage:openMessage)({identity,peer,expectedFingerprint:pin.fingerprint,conversation:id,envelope:item.envelope});
     decoded.set(item.sender+':'+item.id,unpackSealedContent(plain));
    }catch{}
   }
   for(const item of rows){
    const outgoing=item.sender===own.session_id;
    const row=el('div',undefined,outgoing?'sealed-outgoing':'sealed-incoming');row.id='sealed-'+item.sender+'-'+item.id;row.tabIndex=-1;
    const label=outgoing?(item.status==='delivered'?'Você · recebida ✓✓':item.status==='accepted'?'Você · aceita pelo servidor ✓':'Você · pendente'):'Contato · cifrada';
    row.append(el('small',label));
    try{
     const content=decoded.get(item.sender+':'+item.id);
     if(!content)throw Error('Envelope indisponível.');
     if(content.reply_to){
      const r=content.reply_to,original=decoded.get(r.sender+':'+r.id);
      const quote=button('',()=>{
       const target=document.getElementById('sealed-'+r.sender+'-'+r.id);
       if(target){target.scrollIntoView({block:'center',behavior:'smooth'});target.focus({preventScroll:true});}
      });quote.className='chat-quote';quote.disabled=!original;
      quote.append(el('strong',original?(r.sender===own.session_id?'Você':chat.label):'Resposta'),el('span',original?preview(original):'Mensagem original indisponível'));row.append(quote);
     }
     renderContent(row,content);
     const actions=iconButton('more','Opções desta mensagem',()=>messageActions(item,content));actions.classList.add('sealed-message-actions');row.append(actions);
     if(outgoing&&item.status==='pending')row.append(button('Tentar novamente',()=>retry(item)));
    }catch{row.append(el('p','Envelope não pôde ser aberto.'));}
    if(item.created_at)row.append(el('small',new Date(item.created_at).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})));
    fragment.append(row);
   }
   if(!visible())return;
   const bottom=!feed.childElementCount||feed.scrollHeight-feed.scrollTop-feed.clientHeight<70;
   feed.replaceChildren(fragment);lastSignature=signature;if(bottom)feed.scrollTop=feed.scrollHeight;
  }
  async function transmit(envelope){
   await checkPair();
   const receipt=await api(route+'/sealed/messages',{method:'POST',data:envelope});
   await markAccepted(user,own.session_id,id,receipt);
  }
  async function retry(item){
   if(!visible()||working)return;working=true;
   try{await transmit(item.envelope);if(visible()){notice.textContent='';await drawHistory();}}
   catch(e){if(visible())notice.textContent=e.message+' Sem envio em texto aberto.';}
   finally{working=false;}
  }
  async function load(){
   hideHistory();area.replaceChildren(el('p','Consultando chaves…'));
   chat=await api(route);if(!visible())return;
   heading.textContent=chat.label;setChatAvatar(avatar,chat.label,chat.avatar_url);
   if(chat.status!=='accepted'){area.replaceChildren(el('p','Conversa encerrada ou indisponível.'));return;}
   const state=await api('/me/keys');if(!visible())return;
   if(state.account_id!==user)throw Error('Sessão alterada.');
   if(!state.key){area.replaceChildren(el('p','Gere suas chaves para continuar.'),link('Dispositivos conectados','#dispositivos'));return;}
   const local=await localDeviceKey(user,state.session_id);
   if(!local||await identityFingerprint(local)!==state.key.fingerprint)throw Error('Identidade local indisponível.');
   own=state;identity=local;
   await pruneEnvelopes();
   const result=await api(route+'/keys');if(!visible())return;
   const trusted=[];
   for(const p of result.items){
    const candidate=await getPin(user,own.session_id,id,p.session_id);
    if(candidate){try{await verifyPeerKey(p,candidate.fingerprint);trusted.push({peer:p,pin:candidate});}catch{}}
   }
   const mode=await api(route+'/sealed');if(!visible())return;
   lastMode=JSON.stringify([mode.peer_id,mode.ready]);area.replaceChildren();peer=null;pin=null;
   if(mode.peer_id){
    const chosen=trusted.find(t=>t.peer.session_id===mode.peer_id);
    area.append(el('p',mode.ready?'Duas sessões aceitaram o canal experimental.':'Aguardando aceite do outro dispositivo.'));
    const revoke=button('Desativar canal cifrado',async()=>{
     if(!visible()||working||!confirm('Desativar o par? Entregas pendentes serão descartadas.'))return;
     working=true;try{await api(route+'/sealed/consent',{method:'DELETE'});await load();}catch(e){notice.textContent=e.message;}finally{working=false;}
    });area.append(revoke);
    if(!chosen){area.append(el('p','Confira a chave do dispositivo antes de continuar.'),link('Abrir códigos de segurança no chat comum','#chat/'+id));return;}
    peer=chosen.peer;pin=chosen.pin;composer.hidden=!mode.ready;
    if(mode.ready){
     area.append(button('Apagar histórico cifrado local',async()=>{
      if(!visible()||working||!confirm('Apagar apenas as cópias deste navegador? Entregas pendentes podem reaparecer.'))return;
      working=true;try{await clearSealedRoom(user,own.session_id,id);hideHistory();composer.hidden=false;await drawHistory();}catch(e){notice.textContent=e.message;}finally{working=false;}
     }));
     await drawHistory();
    }
   }else{
    if(!trusted.length){area.append(el('p','Confira o código do contato antes de ativar.'),link('Abrir chat comum para conferir códigos','#chat/'+id));return;}
    const choice=select(trusted.map(t=>[t.peer.session_id,'Sessão '+t.peer.session_id.slice(0,8)]),'Dispositivo conferido');
    const activate=button('Aceitar canal experimental',async()=>{
     if(!visible()||working||!confirm('Ativar apenas para esta sessão conferida?'))return;
     working=true;try{await api(route+'/sealed/consent',{method:'POST',data:{peer_id:choice.value}});await load();}catch(e){notice.textContent=e.message;}finally{working=false;}
    });area.append(field('Destino',choice),activate);
   }
  }
  async function poll(){
   if(!visible()){clearInterval(timer);hideHistory();return;}if(working||document.hidden)return;working=true;
   try{
    if(!own||chat?.status!=='accepted')return;
    const mode=await api(route+'/sealed');if(!visible())return;
    if(JSON.stringify([mode.peer_id,mode.ready])!==lastMode){await load();return;}
    if(!mode.ready||!peer){composer.hidden=true;return;}
    await checkPair();composer.hidden=false;
    const result=await api(route+'/sealed/messages');if(!visible())return;
    const ack=[];
    for(const item of result.items){
     if(!visible())return;
     try{
      const plain=await openMessage({identity,peer,expectedFingerprint:pin.fingerprint,conversation:id,envelope:item.envelope});
      await validateSealedMedia(unpackSealedContent(plain));
      if(!await saveEnvelope(user,own.session_id,item))throw Error('Mensagem repetida com conteúdo diferente.');
      ack.push(item.envelope.id);
     }catch(e){notice.textContent='Envelope não aceito: '+e.message;}
    }
    if(ack.length&&visible()){await api(route+'/sealed/ack',{method:'POST',data:{ids:ack}});pollInbox();}
    const receipts=await api(route+'/sealed/receipts');if(!visible())return;
    await applySealedReceipts(user,own.session_id,id,receipts.items);
    await drawHistory();
   }catch(e){if(visible()){hideHistory();notice.textContent=e.message;}}finally{working=false;}
  }
  draft.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();if(!mediaBusy)composer.requestSubmit();}});
  composer.onsubmit=async event=>{
   event.preventDefault();if(mediaBusy)return;
   const text=draft.value.trim();if(text)sendContent({kind:'text',text});
  };
  async function sendContent(content){
   if(!visible()||working||mediaBusy||!peer||composer.hidden)return;
   working=true;sendButton.disabled=true;
   try{
    await checkPair();
    const envelope=await sealMessage({identity,peer,expectedFingerprint:pin.fingerprint,conversation:id,id:crypto.randomUUID(),plaintext:packSealedContent({...content,...(replyTarget?{reply_to:{...replyTarget}}:{})})});
    if(!visible())return;
    if(!await saveEnvelope(user,own.session_id,{envelope,created_at:Date.now(),expires_at:Math.min(own.expires_at,chat.expires_at,Date.now()+86400000)}))throw Error('Identificador em uso.');
    clearReply();if(content.kind==='text')draft.value='';await drawHistory();
    await transmit(envelope);
    if(visible()){notice.textContent='';await drawHistory();}
   }catch(e){if(visible())notice.textContent=e.message+' Mensagens pendentes podem ser reenviadas no histórico. Sem envio em texto aberto.';}finally{working=false;sendButton.disabled=false;}
  }
  working=true;
  try{await load();}catch(e){if(visible()){hideHistory();notice.textContent=e.message;}}finally{working=false;}
  if(visible())timer=setInterval(poll,3000);
 }

function render(){
 disposeChat();disposeChat=()=>{};
 const current=++revision;clearInterval(listingTimer);listingTimer=null;app.replaceChildren();
 const route=location.hash.slice(1)||'inicio';
 app.classList.remove('messaging-page');
 if(route==='inicio'){const home=el('div',undefined,'home');for(const c of categories){const tile=link(c.title+'  ›','#'+c.id,'tile');if(c.kind==='private')tile.append(inboxBadge());home.append(tile);}app.append(home);updateInboxBadges();return;}
 const messaging=route==='mensagens'||route==='historico-chat'||route.startsWith('chat/')||route.startsWith('chat-cifrado/');
 app.classList.toggle('messaging-page',messaging);
 if(!messaging)app.append(link('‹ Início','#inicio'));
 if(['entrar','cadastro'].includes(route)){auth(route);return;}
 if(route==='politica-imagem'){imagePolicy();return;}
 if(route==='direitos-imagem'||/^direitos-imagem\/[a-f0-9-]{36}$/.test(route)){imageNotice(route.split('/')[1]||'');return;}
 if(route==='moderacao-imagens'){imageNotices(current);return;}
 if(route==='conta'){myAccount(current);return;}
 if(route==='dispositivos'){connectedDevices(current);return;}
 if(route==='historico-chat'){chatArchive(current);return;}
 if(/^chat-cifrado\/[a-f0-9-]{36}$/.test(route)){sealedChatScreen(route.split('/')[1],current);return;}
 if(/^chat\/[a-f0-9-]{36}$/.test(route)){chatScreen(route.split('/')[1],current);return;}
 if(route==='moderacao'){moderation(current);return;}
 if(route==='denuncias-privadas'){privateReports(current);return;}
 if(route==='meus-posts'){myCommunity(current);return;}
 if(route==='moderacao-mural'){communityAdmin(current);return;}
 if(route==='denuncias'){reports(current);return;}
 if(route==='bloqueios'){blocks(current);return;}
 if(/^denunciar\/[a-f0-9-]{36}$/.test(route)){reportForm(route.split('/')[1]);return;}
 if(route==='novo'||route.startsWith('novo/')){createListing(route.split('/')[1]);return;}
 const category=categories.find(c=>c.id===route);
 if(!category){app.append(el('p','Página não encontrada.'));return;}
 if(category.kind==='private'){privateConversations(current);return;}
 app.append(el('h1',category.title));
 if(category.kind==='restricted'){app.append(el('p','Área indisponível neste protótipo. Requer verificação de maioridade e moderação antes da ativação.'));return;}
 if(category.kind==='community'){community(current);return;}

 classifieds(category,current);
}
try{categories=await api('/categories');await refreshAccount();window.addEventListener('hashchange',render);render();}catch(error){app.replaceChildren(el('p','Não foi possível iniciar: '+error.message));}
