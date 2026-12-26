# LivreLocal — VPS Debian sem aaPanel

Instalação privada nativa, sem Docker e sem SQLite. Use um único processo Node.js.
O serviço systemd incluído adota `/opt/livrelocal` e o usuário/grupo dedicado `livrelocal`.
Se já houver uma instalação, preserve o diretório e a base existentes; adapte a unidade
ao caminho real ou planeje uma migração com backup antes de mudar o caminho.

## 1. Pré-requisitos

- Debian com systemd, acesso administrativo para configurar o serviço.
- Node.js 22.13+ e npm disponíveis para todos os usuários em /usr/bin ou /usr/local/bin.
  Instale-os de fonte confiável; não use uma versão antiga do repositório do sistema.
- PostgreSQL e Redis já configurados em interface privada, com conta de banco exclusiva
  e autenticação. Reutilize serviços existentes. Em uma VPS nova, instale pelos
  pacotes do sistema (`postgresql`, `redis-server`, `git`) se estiverem ausentes.
  Não substitua nem reconfigure serviços compartilhados automaticamente.

## 2. Preparação (nova instalação)

Em terminal administrativo, verifique antes se o usuário e o diretório já existem.
Se não existirem, execute:

```sh
sudo useradd --system --user-group --create-home --home-dir /var/lib/livrelocal --shell /usr/sbin/nologin livrelocal
sudo install -d -m 750 -o livrelocal -g livrelocal /opt/livrelocal
sudo -u livrelocal -H git clone https://github.com/SrTristeSad/LivreLocal.git /opt/livrelocal
```

Crie o banco e as credenciais seguindo [PostgreSQL + Redis](POSTGRES-REDIS.md).
Configure a role PostgreSQL sem privilégios globais, proprietária do banco dedicado.
Mantenha o Redis autenticado e sem exposição pública.

Na raiz do projeto, crie o arquivo de configuração apenas se ainda não existir:

```sh
cd /opt/livrelocal
sudo -u livrelocal -H bash -c 'umask 077; test -e .env || cp .env.example .env'
sudo -u livrelocal -H chmod 600 .env
sudo -u livrelocal -H nano .env
```

Ajuste DATABASE_URL e REDIS_URL com as credenciais reais e PORT (3080 por padrão).
Não coloque credenciais na linha de comando, na unidade systemd ou no GitHub.
Se usar aaPanel anteriormente, exporte as mesmas configurações para o arquivo antes
de desligar o processo antigo. Não sobrescreva configuração ou dados existentes.

```sh
sudo -u livrelocal -H bash instalar.sh --vps --prepare-only
```

Isso instala as dependências e verifica os serviços, sem criar uma nova conta
administrativa nem iniciar o processo.

## 3. Serviço persistente

Confira o caminho, o usuário e a versão do Node.js. Se já houver serviço
livrelocal.service, compare a configuração antes de substituí-lo. Pare o processo
do aaPanel, caso exista, antes de iniciar o serviço systemd.

```sh
sudo install -m 644 deploy/systemd/livrelocal.service /etc/systemd/system/livrelocal.service
sudo systemctl daemon-reload
sudo systemctl enable --now livrelocal.service
sudo systemctl status livrelocal.service --no-pager
sudo -u livrelocal -H bash gerenciar.sh status
```

Em caso de falhas, consulte `sudo journalctl -u livrelocal.service -n 50 --no-pager`.
A unidade usa o .env na raiz, reinicia em falha e inicia com o sistema. Não usa root.
Ela protege diretórios do sistema e não acessa /home; mantenha o projeto em /opt,
ou adapte a unidade conscientemente se a instalação já estiver em outro lugar.

## 4. Primeira conta

Se ainda não tiver instalado, consulte a chave no terminal (não compartilhe):

```sh
sudo -u livrelocal -H bash gerenciar.sh chave
```

No Windows, em outro terminal, abra o túnel SSH para a VPS:

```sh
ssh -N -L 3080:127.0.0.1:3080 USUARIO@IP_DA_VPS
```

Abra http://127.0.0.1:3080/install e conclua o assistente. Se a porta do servidor
for outra, ajuste o destino do túnel. A instalação é bloqueada depois de criar a
primeira conta administrativa. Se a base já estiver instalada, apenas faça login.

## 5. Manutenção

- Estado: `sudo systemctl status livrelocal.service`
- Reiniciar: `sudo systemctl restart livrelocal.service`
- Parar: `sudo systemctl stop livrelocal.service`
- Diagnóstico: `sudo -u livrelocal -H npm run services:check` e
  `sudo -u livrelocal -H bash gerenciar.sh status`, na raiz do projeto.
- Antes de atualizar, faça [backup privado](BACKUP-SEGURANCA.md), confira o diff
  e valide a revisão em uma base descartável. Não execute migração destrutiva ou
  reinstalação automática.

O serviço é privado por padrão. Não abra a porta 3080 na internet. Para homologação
por domínio HTTPS, consulte [proxy reverso](HTTPS-AAPANEL.md) e adapte a configuração
ao Nginx da VPS. O modo público continua desativado por padrão.
