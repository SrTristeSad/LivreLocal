# LivreLocal — VPS Debian e Ubuntu Server LTS sem aaPanel

Instalação privada nativa, sem Docker e sem SQLite. Use um único processo Node.js.
O serviço systemd incluído adota `/opt/livrelocal` e o usuário/grupo dedicado `livrelocal`.
Se já houver uma instalação, preserve o diretório e a base existentes; adapte a unidade
ao caminho real ou planeje uma migração com backup antes de mudar o caminho.

## Instalação automática em VPS nova

Opcional, para Debian e Ubuntu Server LTS com systemd, arquitetura x64 ou ARM64.
Não execute em servidor com aaPanel ou instalação anterior do LivreLocal.

```sh
sudo apt update
sudo apt install git
git clone https://github.com/SrTristeSad/LivreLocal.git
cd LivreLocal
bash instalar-vps.sh --plan
# Escolha o comando correspondente ao seu sistema:
sudo bash instalar-vps.sh --debian --install
# No Ubuntu Server, em vez do comando acima:
sudo bash instalar-vps.sh --ubuntu --install
```

O bootstrap usa a revisão Git confirmada (HEAD), sem copiar arquivos não rastreados.
Ele verifica conflitos com os caminhos, serviços e portas da aplicação; instala os
pacotes APT ausentes, reutiliza um Node.js compatível ou baixa Node.js 22 oficial
por HTTPS e confere SHA-256 contra a lista oficial. O runtime privado fica em
/opt/livrelocal-node, sem substituir o Node do sistema. Essa conferência não
substitui uma verificação independente de assinatura GPG.

O processo cria a conta de sistema sem privilégios, uma role e banco exclusivos
no PostgreSQL local (5432) e uma instância Redis autenticada e sem persistência,
em 127.0.0.1:6380. Não altera a configuração ou as credenciais de bancos existentes.
O pacote Redis pode disponibilizar também seu serviço padrão na porta 6379; ele
não é usado pelo LivreLocal automático. Instala o aplicativo em /opt/livrelocal,
grava as credenciais aleatórias no .env privado (600) e inicia os serviços via
systemd. A primeira conta ainda precisa ser criada pelo assistente do passo 4.
Não abre portas públicas, não configura proxy ou domínio.

**Importante:** não é um atualizador nem uma ferramenta de migração. Se houver
conflito, ou se uma falha deixar uma instalação parcial, não apague os serviços,
dados ou diretórios para tentar novamente. Confira o erro e siga o procedimento
manual abaixo. O script não executa rollback destrutivo. Em servidores com banco
já existente, com porta diferente de 5432 ou configurações personalizadas, use
a preparação manual. A unidade Redis dedicada registra mensagens no journal;
consulte `sudo journalctl -u livrelocal-redis.service`.

Os passos a seguir continuam sendo a alternativa manual (não repita após o
bootstrap bem-sucedido).

## 1. Pré-requisitos

- Debian ou Ubuntu Server LTS, com systemd, Bash, Git, Node.js 22.13+ e npm.
  As dependências nativas, especialmente Sharp, devem suportar a arquitetura da VPS.
- PostgreSQL e Redis configurados em rede privada, com conta de banco exclusiva
  e autenticação. Podem estar na mesma VPS ou em servidores privados.
- Acesso administrativo apenas para preparar usuários, serviços e dependências do sistema.

Em uma VPS nova, use o APT para os pré-requisitos ausentes. Por exemplo, caso
não estejam instalados:

```sh
sudo apt update
sudo apt install bash git postgresql postgresql-client redis-server
```

Instale Node.js 22.13+ e npm de fonte oficial compatível com a versão do sistema.
O pacote Node.js disponível no APT pode ser antigo; confira `node -v`.
Reutilize serviços já existentes e não substitua serviços compartilhados.

Com Node.js e o projeto disponíveis, diagnostique o ambiente sem instalar nada:

```sh
bash instalar.sh --debian --check-platform
# No Ubuntu Server:
bash instalar.sh --ubuntu --check-platform
```

Os modos diretos verificam a distribuição. O alias `--vps` identifica
automaticamente Debian ou Ubuntu. O suporte oficial prioriza versões mantidas
dessas distribuições, não versões antigas sem atualizações. A verificação de
Sharp e das conexões acontece na preparação.

## 2. Preparação (nova instalação)

Em terminal administrativo, verifique antes se o usuário e o diretório já existem.
Os exemplos usam sudo (ou use o mecanismo equivalente configurado na VPS).
Se o usuário ainda não existir, execute:

```sh
sudo useradd --system --user-group --create-home --home-dir /var/lib/livrelocal --shell /bin/false livrelocal
```

Com a conta criada, prepare o diretório e clone o projeto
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
# Debian:
sudo -u livrelocal -H bash instalar.sh --debian --prepare-only
# Ou, no Ubuntu Server:
sudo -u livrelocal -H bash instalar.sh --ubuntu --prepare-only
```

Isso instala as dependências e verifica os serviços, sem criar uma nova conta
administrativa nem iniciar o processo.

## 3. Serviço persistente

Confirme que Node.js e npm estão
disponíveis para o usuário dedicado no PATH do serviço (por padrão
/usr/local/bin:/usr/bin:/bin). Ajuste a configuração se o runtime estiver em outro
diretório. Os serviços de banco precisam estar ativos antes do LivreLocal;
habilite-os pelo gerenciador local, se estiverem na mesma VPS.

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

Para diagnóstico em primeiro plano, pare o serviço antes e execute
`bash iniciar.sh` como usuário dedicado. Use Ctrl+C para encerrar.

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
- Diagnóstico: `sudo -u livrelocal -H npm run services:check` e
  `sudo -u livrelocal -H bash gerenciar.sh status`, na raiz do projeto.
- Antes de atualizar, faça [backup privado](BACKUP-SEGURANCA.md), confira o diff
  e valide a revisão em uma base descartável. Não execute migração destrutiva ou
  reinstalação automática.

O serviço é privado por padrão. Não abra a porta 3080 na internet. Para homologação
por domínio HTTPS, consulte [proxy reverso](HTTPS-AAPANEL.md) e adapte a configuração
ao Nginx da VPS. O modo público continua desativado por padrão.
