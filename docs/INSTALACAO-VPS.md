# LivreLocal — VPS Linux sem aaPanel

Instalação privada nativa, sem Docker e sem SQLite. Use um único processo Node.js.
Os serviços systemd e OpenRC incluídos adotam `/opt/livrelocal` e o usuário/grupo dedicado `livrelocal`.
Se já houver uma instalação, preserve o diretório e a base existentes; adapte a unidade
ao caminho real ou planeje uma migração com backup antes de mudar o caminho.

## 1. Pré-requisitos

- Linux, Bash, Git, Node.js 22.13+ e npm, com suporte à arquitetura e à libc
  do sistema (glibc ou musl) nas dependências nativas, especialmente Sharp.
- PostgreSQL e Redis configurados em rede privada, com conta de banco exclusiva
  e autenticação. Podem estar na mesma VPS ou em servidores privados.
- Acesso administrativo apenas para preparar usuários, serviços e dependências do sistema.

O instalador não usa apt, dnf ou outro gerenciador de pacotes diretamente. Instale
somente os pré-requisitos ausentes pelo gerenciador da sua distribuição ou pelo
fornecedor oficial. Não substitua serviços compartilhados automaticamente.

| Família Linux | Gerenciador de pacotes | Serviço persistente típico |
| --- | --- | --- |
| Debian, Ubuntu, Linux Mint | apt | systemd |
| Fedora, RHEL, Rocky Linux, AlmaLinux, CentOS Stream | dnf / yum | systemd |
| openSUSE / SUSE | zypper | systemd |
| Arch Linux | pacman | systemd |
| Alpine Linux | apk | OpenRC |
| Outras distribuições | gerenciador local | supervisor local |

Os nomes e versões dos pacotes variam. Procure Bash, Git, Node.js, npm,
PostgreSQL e Redis (e o cliente PostgreSQL para backup). Se o repositório tiver
Node.js abaixo de 22.13 ou não oferecer Redis, use uma fonte oficial compatível
com seu Linux. Em Alpine, não reutilize binários glibc de outra distribuição.
Não copie node_modules entre arquiteturas ou distribuições: instale no destino.

Depois de obter Bash, Node.js e o projeto, diagnostique o ambiente (inclusive
como administrador, pois este comando não instala nada):

```sh
bash instalar.sh --check-platform
```

O modo de instalação não é uma certificação de todas as versões de Linux.
A verificação do carregamento de Sharp e das conexões ocorre na preparação.

## 2. Preparação (nova instalação)

Em terminal administrativo, verifique antes se o usuário e o diretório já existem.
Os exemplos usam sudo (ou use o mecanismo equivalente configurado na VPS).
Em distribuições com useradd, se o usuário ainda não existir, execute:

```sh
sudo useradd --system --user-group --create-home --home-dir /var/lib/livrelocal --shell /bin/false livrelocal
```

No Alpine com BusyBox, a alternativa para criar um usuário novo é:

```sh
sudo addgroup -S livrelocal
sudo adduser -S -D -h /var/lib/livrelocal -s /bin/false -G livrelocal livrelocal
```

Em qualquer distribuição, com a conta criada, prepare o diretório e clone o projeto
somente se ainda não existir uma instalação:

```sh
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

Use outro editor no lugar de nano se ele não estiver instalado.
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

Escolha somente uma das alternativas abaixo. Confirme que Node.js e npm estão
disponíveis para o usuário dedicado no PATH do serviço (por padrão
/usr/local/bin:/usr/bin:/bin). Ajuste a configuração se o runtime estiver em outro
diretório. Os serviços de banco precisam estar ativos antes do LivreLocal;
habilite-os pelo gerenciador local, se estiverem na mesma VPS.

### A. systemd (Debian, Ubuntu, Fedora, Rocky, AlmaLinux e outras)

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

### B. OpenRC (Alpine e outros Linux com OpenRC)

Com os bancos já ativos e sem outro processo LivreLocal em execução, instale
o serviço incluído. Não sobrescreva um serviço personalizado sem revisar.

```sh
sudo install -m 755 deploy/openrc/livrelocal /etc/init.d/livrelocal
sudo rc-update add livrelocal default
sudo rc-service livrelocal start
sudo rc-service livrelocal status
sudo -u livrelocal -H bash gerenciar.sh status
```

O OpenRC supervisa o processo, executa-o com a conta livrelocal e tenta reiniciar
em caso de falha. Comandos de manutenção: `sudo rc-service livrelocal restart`
e `sudo rc-service livrelocal stop`. Consulte a configuração de logs do seu
supervisor quando houver falhas.

### C. Outros sistemas de init ou VPS sem supervisor

Na raiz do projeto, execute como usuário dedicado:

```sh
bash iniciar.sh
```

O servidor fica em primeiro plano; use Ctrl+C para parar. Para permanecer ativo
após fechar a sessão e iniciar no boot, configure o supervisor disponível no
sistema (runit, s6 ou equivalente) para executar esse comando com o diretório do
projeto, usuário sem privilégios, PATH adequado e reinício em falhas. Não é
necessário systemd, aaPanel ou Docker. Não use dois supervisores para o mesmo
processo.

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

- Em systemd, estado: `sudo systemctl status livrelocal.service`
- Em systemd, reiniciar: `sudo systemctl restart livrelocal.service`
- Em systemd, parar: `sudo systemctl stop livrelocal.service`
- Em OpenRC: `sudo rc-service livrelocal status`, `sudo rc-service livrelocal restart` ou `sudo rc-service livrelocal stop`.
- Diagnóstico: `sudo -u livrelocal -H npm run services:check` e
  `sudo -u livrelocal -H bash gerenciar.sh status`, na raiz do projeto.
- Antes de atualizar, faça [backup privado](BACKUP-SEGURANCA.md), confira o diff
  e valide a revisão em uma base descartável. Não execute migração destrutiva ou
  reinstalação automática.

O serviço é privado por padrão. Não abra a porta 3080 na internet. Para homologação
por domínio HTTPS, consulte [proxy reverso](HTTPS-AAPANEL.md) e adapte a configuração
ao Nginx da VPS. O modo público continua desativado por padrão.
