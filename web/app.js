const app=document.querySelector('#app');
const categories=await fetch('/api/categories').then(r=>{if(!r.ok)throw Error('Falha ao carregar');return r.json()}).catch(()=>[]);
const names=['Mariana, 28','Lucas, 30','Camila, 26','Rafael, 32','Julia, 25','Bruno, 29'];
const states=['available','busy','offline'];
const statusLabels={available:'Online — disponível',busy:'Online — indisponível',offline:'Offline'};
const cities=['Feira de Santana','Salvador','Camaçari'];
function el(tag,text,cls){const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;return node;}
function link(text,href,cls){const node=el('a',text,cls);node.href=href;return node;}
function select(options,label){const node=el('select');node.setAttribute('aria-label',label);for(const value of options){node.append(el('option',value));}return node;}
function render(){
 app.replaceChildren();
 const category=categories.find(c=>c.id===location.hash.slice(1));
 if(!category){const home=el('div',undefined,'home');for(const c of categories)home.append(link(c.title+'  ›','#'+c.id,'tile'));app.append(home);if(!categories.length)app.append(el('p','Não foi possível carregar as categorias.'));return;}
 app.append(link('‹ Início','#'),el('h1',category.title));
 if(category.kind==='restricted'){app.append(el('p','Área indisponível neste protótipo. Requer verificação de maioridade e moderação antes da ativação.'));return;}
 if(category.kind==='private'){app.append(el('p','Chat privado ainda não implementado.'));return;}
 if(category.kind==='community'){
  for(const text of ['Alguém gosta de desenhar?','Procurando companhia para jogar RPG.']){
   const post=el('article',undefined,'post');post.append(el('small','Publicação fictícia'),el('p',text));
   const like=el('button','♡ Curtir');let liked=false;like.onclick=()=>{liked=!liked;like.textContent=liked?'♥ 1':'♡ Curtir';like.setAttribute('aria-pressed',String(liked));};like.setAttribute('aria-pressed','false');
   const comment=el('button','Comentar');comment.onclick=()=>{const field=el('input');field.placeholder='Comentário local de teste';const send=el('button','Adicionar');send.onclick=()=>{if(field.value.trim()){post.append(el('p',field.value));field.remove();send.remove();}};post.append(field,send);comment.disabled=true;};
   post.append(like,comment);app.append(post);
  }return;
 }
 const tools=el('div',undefined,'toolbar');const state=select(['Todos os estados','Bahia'],'Estado');const city=select(['Todas as cidades',...cities],'Cidade');const search=el('input');search.placeholder='Pesquisar anúncio';search.setAttribute('aria-label','Pesquisar anúncio');tools.append(state,city,search);app.append(tools);
 const legend=el('div',undefined,'legend');for(const key of states){const item=el('span');item.append(el('span',undefined,'dot '+key),document.createTextNode(statusLabels[key]));legend.append(item);}app.append(legend);
 const grid=el('section',undefined,'cards');app.append(grid);
 function filter(){grid.replaceChildren();names.forEach((name,i)=>{const place=cities[i%3],status=states[i%3];if(city.selectedIndex&&city.value!==place)return;if(!name.toLowerCase().includes(search.value.toLowerCase()))return;const card=el('article',undefined,'card');const photo=el('div',undefined,'photo');photo.append(el('span',undefined,'status '+status));card.append(photo,el('h2',name),el('small',place+' · BA'),el('p',statusLabels[status]));grid.append(card);});if(!grid.childElementCount)grid.append(el('p','Nenhum anúncio encontrado.'));}
 city.onchange=search.oninput=filter;filter();
}
window.addEventListener('hashchange',render);render();