const state=document.querySelector('#install-state'),checks=document.querySelector('#install-checks'),form=document.querySelector('#install-form'),feedback=document.querySelector('#install-feedback'),login=document.querySelector('#install-login'),submit=form.querySelector('button[type=submit]');
function finished(message){
 form.reset();form.hidden=true;checks.hidden=true;state.textContent=message;login.hidden=false;
}
async function request(method='GET',data){
 const response=await fetch('/api/install',{method,credentials:'same-origin',...(data?{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})});
 const result=await response.json();
 if(!response.ok)throw Object.assign(Error(result.error||'Falha na instalação.'),{status:response.status});
 return result;
}
try{
 const result=await request();
 if(!result.required)finished('Instalação já concluída. Não é possível reinstalar por esta página.');
 else{
  state.textContent='Requisitos disponíveis. Configure a primeira conta.';
  document.querySelector('#install-database').textContent=result.database+' • conexão disponível';
  document.querySelector('#install-redis').textContent=result.redis?'Redis • configurado':'Memória local • modo de testes';
  document.querySelector('#install-address').textContent=location.origin;
  checks.hidden=false;form.hidden=false;
 }
}catch(error){state.textContent=error.message;}
form.addEventListener('submit',async event=>{
 event.preventDefault();
 if(submit.disabled||form.hidden)return;
 const data=Object.fromEntries(new FormData(form));
 if(data.password!==data.confirm){feedback.textContent='As senhas não coincidem.';return;}
 delete data.confirm;submit.disabled=true;feedback.textContent='Configurando...';
 try{await request('POST',data);finished('Instalação concluída. Entre com a conta administrativa criada.');}
 catch(error){if(error.status===409)finished('Instalação encerrada. Entre com a conta existente.');else feedback.textContent=error.message;}
 finally{submit.disabled=false;}
});
