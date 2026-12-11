# Instalação nativa — Ubuntu / aaPanel (sem Docker)

O LivreLocal usa Node.js diretamente no servidor, sem Docker, PHP ou MySQL. Este guia descreve o modo SQLite de testes. Para a instalação PostgreSQL + Redis, siga também [o guia de serviços](POSTGRES-REDIS.md). Este ambiente alfa é destinado a testes privados; não habilite proxy público ou portas externas.

## 1. Preparar o projeto

Instale Node.js 22.13+ e npm pelo gerenciador de Node.js do aaPanel ou pelo sistema. Extraia o ZIP do projeto em uma pasta privada, fora do diretório público de qualquer site Nginx/Apache. Use um usuário dedicado sem privilégios, com acesso de escrita à pasta do projeto. Não execute como root.

No terminal, com o mesmo usuário que executará o projeto:

```sh
git clone https://github.com/SrTristeSad/LivreLocal.git
cd LivreLocal
bash instalar.sh --prepare-only
```

Alternativamente, `bash instalar.sh` instala dependências e inicia em primeiro plano para um teste rápido. Não execute duas instâncias sobre o mesmo banco. Se o projeto já estiver instalado, não substitua a pasta data/; para atualizações faça backup com o processo parado e repita a preparação.

## 2. Configurar o processo no aaPanel

Crie um projeto Node.js no gerenciador de aplicações Node do aaPanel. Os nomes dos campos podem variar conforme a versão do painel:

- Diretório de trabalho: pasta raiz LivreLocal (onde está package.json).
- Versão Node.js: 22.13 ou superior.
- Comando de início: npm run start:server.
- Porta: 3080.
- Usuário: o mesmo usuário sem privilégios da preparação.
- Não crie um proxy público, domínio ou regra de firewall para este protótipo.

O comando de início executa iniciar.sh, que força bind em 127.0.0.1 e usa data/livrelocal.sqlite como banco padrão. PORT e DB_PATH podem ser configurados como variáveis de ambiente; use as mesmas variáveis ao executar os comandos de administração. O banco, a chave de instalação e os arquivos de projeto não devem ser servidos por Nginx como arquivos estáticos. Acompanhe o processo e os logs pelo aaPanel.

Caso a sua versão do gerenciador não aceite comandos npm, use server/index.mjs como arquivo de entrada, configure HOST=127.0.0.1, PORT=3080 e NODE_ENV=production e mantenha o diretório de trabalho na raiz. Essa alternativa deve ser configurada manualmente com as mesmas permissões privadas.

## 3. Abrir o instalador pelo navegador

Na VPS, no terminal do usuário do projeto:

```sh
bash gerenciar.sh chave
```

O comando retorna a chave de instalação única em bases novas. Não compartilhe a chave nem cole em chats.

No PowerShell do seu computador:

```powershell
ssh -N -L 3080:127.0.0.1:3080 USUARIO@IP_DA_VPS
```

Acesse http://127.0.0.1:3080/install no navegador. Preencha chave, nome, e-mail, senha e confirmação. O assistente prepara a primeira conta com permissão de moderação; o SQLite já foi criado pelo servidor. Após concluir, entre com a conta criada. Reinstalação via navegador fica bloqueada e a chave é descartada. Bases existentes com contas não são reinstaladas.

## 4. Operação

```sh
bash gerenciar.sh status
bash gerenciar.sh moderador grant UUID_DA_CONTA
bash gerenciar.sh moderador revoke UUID_DA_CONTA
```

Inicie, pare, reinicie e acompanhe logs no gerenciador Node.js do aaPanel. O banco permanece em data/livrelocal.sqlite e as chaves de instalação pendente ao lado dele. Restrinja permissões e backups. Mensagens pendentes e presença em RAM não sobrevivem a reinicializações; histórico local permanece no navegador.

## 5. Atualização e migração

A instalação nativa não depende do Docker e não remove containers existentes. Se migrou de Docker, não apague o volume antigo. Pare o serviço anterior, faça backup e copie o banco de forma controlada para o diretório de dados privado do novo processo; ajuste a propriedade para o usuário do projeto. Não execute ambos sobre o mesmo arquivo. A migração não é automática. Consulte [a alternativa Docker](INSTALACAO-DOCKER.md) somente se desejar usar essa modalidade.

O ambiente ainda não é indicado para lançamento público. Não use dados reais. Faltam controles operacionais e auditoria, entre outros requisitos.
