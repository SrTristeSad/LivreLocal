# Instalação privada — Ubuntu / aaPanel

LivreLocal está em alfa local. Não publicar na internet: faltam validação de maioridade e e-mail, auditoria criptográfica, moderação operacional e outras medidas de produção. O instalador não altera Nginx, DNS, firewall, certificados ou outros serviços do aaPanel.

## 1. Pré-requisitos

- Ubuntu com Docker Engine e Docker Compose v2 recente (suporte a `up --wait`).
- Acesso SSH de operador autorizado a utilizar o Docker.
- Git, conexão para baixar a imagem Node e dependências npm.
- Espaço livre em disco para imagem e banco.

Se usa aaPanel, instale/ative Docker pelo painel caso ainda não esteja instalado. O projeto fornece um Compose padrão que também pode ser gerenciado no painel. Não é necessário instalar Node.js no host.

## 2. Instalar

Em uma pasta nova no servidor (não substitua uma instalação existente):

```sh
git clone https://github.com/SrTristeSad/LivreLocal.git
cd LivreLocal
bash instalar-docker.sh
```

O script cria .env se ausente, constrói a imagem, inicia o container, verifica a saúde HTTP e mantém o SQLite em volume Docker nomeado. Porta padrão: 127.0.0.1:3080. Se houver conflito, edite LL_PORT no .env e execute novamente. Não altere o endereço 127.0.0.1 no Compose para 0.0.0.0. Não abra a porta no firewall.

## 3. Acessar do Windows

No PowerShell do seu computador, mantenha este túnel aberto (substitua USUARIO e IP_DA_VPS pelos seus dados SSH):

```powershell
ssh -N -L 3080:127.0.0.1:3080 USUARIO@IP_DA_VPS
```

Abra http://127.0.0.1:3080 no navegador. O tráfego entre o computador e a VPS passa pelo SSH. Se alterou LL_PORT, ajuste a porta de destino do túnel. Não crie um proxy público no aaPanel. O navegador local permite Web Crypto em loopback.

## 4. Assistente de instalação no navegador

Em uma base nova, a página inicial redireciona para http://127.0.0.1:3080/install. Obtenha a chave única no terminal autorizado:

```sh
bash gerenciar-docker.sh chave
```

Cole a chave no formulário, preencha nome, e-mail e senha do administrador e confirme. O SQLite já está configurado pelo servidor. A conta administrativa recebe a permissão de moderador em uma transação com o marcador de instalação. O formulário não altera domínio ou HTTPS. Após concluir, entre normalmente; a instalação não pode ser repetida mesmo reiniciando o container. Em bases que já possuem contas, a instalação web fica bloqueada para evitar tomada de controle; utilize o comando abaixo para gerenciar moderadores existentes.

## Moderação adicional ou base existente

Caso precise de um moderador adicional, cadastre uma conta de teste exclusiva para a moderação pelo site. Copie o UUID em Minha conta. Na VPS, dentro da pasta do projeto:

```sh
bash gerenciar-docker.sh moderador grant UUID_DA_CONTA
```

Recarregue a página. Não há senha padrão nem cadastro privilegiado automático. Para revogar: `bash gerenciar-docker.sh moderador revoke UUID_DA_CONTA`.

## 5. Operação

```sh
bash gerenciar-docker.sh status
bash gerenciar-docker.sh logs
bash gerenciar-docker.sh parar
bash gerenciar-docker.sh iniciar
bash gerenciar-docker.sh reiniciar
```

A política de reinício é unless-stopped. O volume livrelocal_database mantém o SQLite ao parar e recriar o container. Filas de entrega e presença são voláteis. O histórico local permanece no navegador, não no volume. O usuário do container não é root; o sistema de arquivos da imagem é somente leitura, com volume de dados gravável. Não execute `docker compose down -v` nem remova o volume, salvo se desejar apagar todo o banco.

## 6. Atualizações

Atualize somente após revisar os commits e fazer backup do banco com o serviço parado, respeitando o caráter privado dos dados. Não há atualização automática, migração reversível garantida ou backup agendado. Para reconstruir a imagem após atualizar os arquivos, execute novamente `bash instalar-docker.sh`. A instalação não cria domínio/HTTPS público nem configura o Nginx: acesso remoto de teste somente pelo túnel SSH. Não use dados pessoais reais.
