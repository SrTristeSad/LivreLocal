# Domínio HTTPS no aaPanel — beta privado

O suporte a domínio é opcional. Sem as variáveis abaixo o servidor rejeita qualquer domínio externo. O Node.js continua em 127.0.0.1:3080; somente o Nginx recebe tráfego externo. Não abra as portas 3080, 5432 ou 6379 no firewall. Mantenha PostgreSQL e Redis privados e autenticados.

## 1. Instalação local

Conclua o [instalador web](INSTALACAO.md) usando um túnel SSH. Não disponibilize /install, /api/install, /install.js nem /api/health no domínio. A aplicação também bloqueia essas rotas para requisições identificadas como provenientes do proxy autenticado. Não encaminhe tráfego externo ao Host local nem remova os cabeçalhos que identificam o proxy. Um proxy que apresente tráfego externo como acesso local violaria a fronteira de confiança. O domínio retorna 503 enquanto a instalação estiver pendente.

## 2. Configuração privada do Node.js

No aaPanel, configure as variáveis de ambiente do processo Node.js:

```ini
LL_PUBLIC_ORIGIN=https://beta.example.test
LL_PROXY_KEY=SUBSTITUA_POR_64_CARACTERES_HEXADECIMAIS
PORT=3080
```

Substitua pelo domínio real (minúsculo, sem porta, sem caminho). Gere uma chave única com `openssl rand -hex 32`. Não reutilize a chave de instalação, senha PostgreSQL ou senha Redis. Guarde-a no ambiente privado do processo e num arquivo de configuração Nginx legível apenas pelo administrador (600). Nunca a coloque no código público, JavaScript, URL, logs ou histórico compartilhado. Reinicie o processo pelo aaPanel.

## 3. Nginx e TLS

Crie um site dedicado no aaPanel e aponte o DNS para sua VPS. Configure um certificado válido pelo painel e force HTTPS (redirecione a porta 80 para 443; não encaminhe HTTP à aplicação). Ative autenticação HTTP Basic para um grupo fechado de teste ou restrinja por IP. Crie o arquivo de senhas fora da raiz pública com htpasswd; por exemplo, `sudo htpasswd -c /etc/nginx/livrelocal-beta.htpasswd testador` (use -c apenas na primeira criação). O arquivo precisa ser legível pelo processo Nginx e não deve ficar acessível pela web. A autenticação HTTP do Nginx é adicional à conta LivreLocal.

Use o exemplo [de configuração Nginx](../deploy/nginx/livrelocal-location.conf.example) no bloco server HTTPS. Substitua o domínio e a porta; ajuste caminhos e remova locations conflitantes do site. O aaPanel pode usar diretórios diferentes. Crie o arquivo privado /etc/nginx/livrelocal-proxy-key.conf com a diretiva proxy_set_header X-LivreLocal-Proxy-Key "SUA_CHAVE"; (substitua pela mesma chave de LL_PROXY_KEY). Não inclua variáveis de cabeçalho do cliente no valor dessa chave. Não use a pasta do projeto como raiz estática e não encaminhe as rotas privadas. Não habilite cache do proxy. Não registre cabeçalhos de autenticação, cookies ou conteúdo de requisições. As configurações de buffering e logs devem ser verificadas no ambiente efetivo, para evitar armazenamento de mídias e dados privados.

Teste a sintaxe com `nginx -t` antes de recarregar pelo painel. Não copie um vhost completo às cegas por cima do gerenciado pelo aaPanel.

## 4. Verificações

- HTTPS válido; HTTP redireciona para HTTPS.
- Domínio configurado funciona; outros hosts são rejeitados.
- /install, /api/install, /install.js e /api/health retornam 404 no domínio; o túnel continua funcionando.
- O cookie público __Host-ll_session possui Secure, HttpOnly, SameSite=Strict, Path=/ e não possui Domain.
- Origem de escrita diferente do domínio configurado é rejeitada. A aplicação usa somente o IP encaminhado pelo proxy autenticado; Nginx deve sobrescrever X-Real-IP com $remote_addr e limpar Forwarded e X-Forwarded-* não usados.
- A chave do proxy deve ser desconhecida do navegador; o app a compara com a configuração privada e só aceita a conexão em loopback.

O HSTS inicial tem duração de um dia e não inclui subdomínios; aumente apenas após validar o HTTPS. Em caso de CDN ou outro proxy, X-Real-IP representará o IP do proxy anterior enquanto o Nginx não tiver uma configuração explícita e segura de real_ip. Não confie em cabeçalhos arbitrários. O limite global de autenticação continua conservador (60/minuto). Ajuste após medir carga e abuso.

Este suporte foi implementado para homologação privada, não constitui autorização de lançamento público. O CI simula o proxy local e testa as restrições de aplicação; não instala certificados nem valida a configuração específica de sua VPS. Conclua requisitos legais, verificação de idade, moderação, política de retenção e auditoria antes de disponibilizar ao público.
