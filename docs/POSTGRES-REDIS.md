# PostgreSQL + Redis — instalação nativa (sem Docker)

O servidor possui um modo PostgreSQL explícito. A aplicação mantém a opção SQLite para testes locais e instalações antigas. Antes de ativar PostgreSQL em uma instalação existente, pare o serviço, faça backup e importe os dados; nunca use dois bancos simultaneamente.

## Configuração no aaPanel

Instale Node.js 22.13+, PostgreSQL e Redis pelo aaPanel ou pelo sistema, com serviços restritos à interface local. Crie um usuário e um banco PostgreSQL exclusivos do LivreLocal. O usuário precisa poder criar o esquema livrelocal e operar suas tabelas. Configure uma instância Redis dedicada e autenticada. A presença é temporária; desative a persistência Redis nessa instância se a política exigir que não seja gravada em disco.

Prepare o projeto com `bash instalar.sh --prepare-only`, usando um usuário sem privilégios. No ambiente privado do projeto e no terminal de administração, configure:

```sh
LL_DATABASE=postgres
DATABASE_URL=postgresql://USUARIO:SENHA@127.0.0.1:5432/livrelocal
REDIS_URL=redis://:SENHA@127.0.0.1:6379/0
LL_REDIS_PREFIX=livrelocal:presence:v1
```

São exemplos, não credenciais reais. Codifique caracteres especiais das senhas nas URLs. Não publique as credenciais, não coloque em arquivos servidos pelo Nginx. Use o mesmo ambiente nas operações do terminal (por exemplo, exporte as variáveis por um arquivo privado do usuário, fora da raiz pública). `npm run services:check` verifica as conexões.

Se há dados SQLite, com o servidor parado, execute `npm run postgres:import -- data/livrelocal.sqlite` usando um destino vazio. O comando copia os dados em transação, sem alterar o arquivo fonte. O servidor não importa dados automaticamente. Não apague o SQLite antes de validar a migração. Sem dados anteriores, o esquema é criado ao iniciar o servidor.

No aaPanel inicie com `npm run start:server`, porta 3080, usuário sem privilégios. O modo PostgreSQL exige Redis; se a conexão falhar, não existe fallback automático para SQLite. Para a primeira instalação, execute `bash gerenciar.sh chave` no mesmo ambiente privado e abra `/install` através do túnel SSH conforme [o guia nativo](INSTALACAO.md). O assistente verifica o banco selecionado e cria o primeiro moderador. As credenciais dos serviços são definidas no ambiente do servidor, e não em formulário web. Após o primeiro cadastro administrativo, o instalador fica bloqueado. A chave PostgreSQL pendente fica em data/postgres.install-key (ou LL_INSTALL_KEY_PATH), fora da área pública. A API não devolve essa chave.

`bash gerenciar.sh moderador grant UUID_DA_CONTA` e revoke operam no banco selecionado. `bash gerenciar.sh status` verifica o processo. Use um único processo Node.js: o transporte temporário comum e cifrado permanece em RAM, não compartilhado entre instâncias. Redis é usado para presença online; não armazena histórico de conversas. O canal cifrado continua experimental, não auditado e sem sigilo futuro. Evidências de denúncias submetidas voluntariamente permanecem no banco e precisam de política de retenção. Não exponha o alfa publicamente.

## Verificação

A integração anterior dos repositórios foi testada individualmente com PostgreSQL; esta etapa acrescenta teste do servidor completo. Confira o resultado do CI antes de usar a versão. Não houve instalação na VPS do usuário.

## Histórico técnico da migração

# PostgreSQL + Redis — migração em andamento, sem Docker no servidor

Instale PostgreSQL e Redis pelo aaPanel ou pelo sistema. Restrinja ambos à interface local, configure credenciais próprias e banco dedicado. Para Redis, use instância dedicada a dados temporários, sem persistência RDB/AOF se a política de retenção exigir que presença não seja gravada em disco. Não use FLUSHALL em instâncias compartilhadas.

Configure no ambiente privado do projeto Node.js:
- DATABASE_URL=postgresql://USUARIO:SENHA@127.0.0.1:5432/livrelocal
- REDIS_URL=redis://:SENHA@127.0.0.1:6379/0
- LL_REDIS_PREFIX=livrelocal:presence:v1

Os valores são exemplos, não credenciais reais. Senhas com caracteres especiais devem ser codificadas na URL. Não publique as URLs nem coloque em arquivos servidos pelo Nginx. A configuração deve também estar disponível ao terminal autorizado para os comandos abaixo.

```sh
npm install --omit=dev
npm run services:check
npm run postgres:prepare
```

Com REDIS_URL, o processo Node usa Redis de verdade para presença, prioridade indisponível e expiração por sessão. Sem URL, a versão de testes continua usando memória. Falha de Redis não muda silenciosamente para memória; as operações de presença falham até reconectar. Logout/revogação continuam válidos no banco, e estados antigos expiram em até 65 segundos se a limpeza falhar. Filas de mensagens e sessões ainda não foram transferidas.

PostgreSQL: o esquema livrelocal está preparado com tabelas, relações, BYTEA, timestamps BIGINT e trigger de bloqueio. A ferramenta de cópia abaixo exige destino vazio e usa transação. Pare o serviço e faça backup antes de copiar o banco existente:

```sh
npm run postgres:import -- data/livrelocal.sqlite
```

O comando não altera o SQLite e não troca o banco em execução. A aplicação ainda usa SQLite para contas, anúncios, moderação e conversas, inclusive no instalador visual. Não use o PostgreSQL copiado como fonte principal antes de portar e testar todas as consultas. O teste de integração usa serviços temporários no CI; a instalação nativa no aaPanel não depende de containers. Não exponha o protótipo na internet.

## Camada de acesso assíncrona (em migração)

server/db-adapter.mjs introduz queries parametrizadas com parâmetros nativos de cada banco, pool PostgreSQL, conversão segura de inteiros BIGINT, transações presas à mesma conexão, e uma fila por conexão SQLite exclusiva. Não use o adaptador SQLite sobre o handle síncrono do servidor antigo. server/db-repositories.mjs contém os repositórios iniciais de identidade, instalação e expiração. O servidor SQLite já reutiliza as mesmas instruções de expiração; a versão assíncrona é verificada nos dois bancos. Os testes PostgreSQL verificam rollback, persistência, bootstrap concorrente e manutenção. A API pública e o instalador ainda utilizam SQLite: nenhum dado operacional foi dividido entre os bancos, e DATABASE_URL não seleciona o banco principal. A conversão dos repositórios de autenticação, sessões, anúncios, moderação e transporte ainda é necessária antes de ativar PostgreSQL.

## Autenticação e sessões compartilhadas

O novo auth-repository.mjs é usado pela API SQLite existente e executa os mesmos programas de consulta e transação pelo adaptador PostgreSQL nos testes. Cadastro e primeira sessão são atômicos; conflito de e-mail não depende do texto de erro do banco. Login, autenticação por token hash, metadados de dispositivo, limite de 20 sessões, revogação, logout e rotação de sessão usam consultas compartilhadas. O PostgreSQL serializa mutações de autenticação por advisory lock transacional (provisório, global), evitando ultrapassar o limite com logins concorrentes; antes de habilitar múltiplos processos será necessário revisar contenção e o restante da API. Os testes exercitam rollback de cadastro, isolamento entre contas e limite concorrente em ambos os bancos. O servidor continua usando SQLite até a migração dos demais módulos; não existe banco misto.

## Classificados e moderação

A API existente usa listing-repository.mjs para criar, listar, excluir e aprovar anúncios, servir fotos, gerir bloqueios e denúncias e conservar evidências. O mesmo programa parametrizado é testado com PostgreSQL. A criação concorrente e a revisão são transacionais, e a proteção bilateral por bloqueio e por visibilidade de foto é mantida. Os chamadores antigos de safety.mjs permanecem compatíveis. O motor do servidor ainda é SQLite: não habilite PostgreSQL como banco principal até concluir comunidade, conversas, chaves e filas. A instalação continua nativa.

## Mural público

As rotas do mural agora usam community-repository.mjs, compartilhado com PostgreSQL: publicações, comentários, curtidas, bloqueios, denúncias, revisão e exclusão. Limites concorrentes são protegidos pelas transações do repositório, e a contagem de curtidas e a marcação de curtida própria integram a consulta do feed. A expiração e a preservação de denúncias continuam como antes. A API ainda usa SQLite; PostgreSQL está em preparação, não como banco operacional. Conversas privadas, chaves e transporte precisam ser portados antes da troca.

## Conversas privadas (convites e permissões)

O repositório conversation-repository.mjs centraliza convites, participação, aceitação, recusa, encerramento, nomes e fotos temporárias. As rotas existentes utilizam o repositório legado; o mesmo programa é exercitado com PostgreSQL. A criação concorrente de convite é serializada e revalida o anúncio e os bloqueios após consultar a presença Redis. O transporte de mensagens comum e cifrado e as denúncias privadas ainda precisam ser convertidos. Nenhuma troca de banco operacional foi realizada.

## Transporte comum de mensagens

A fila comum utiliza as permissões do repositório de conversas, com um executor síncrono para o servidor atual e um executor assíncrono serializado para o futuro modo PostgreSQL. Verificação de conversas ativas em lotes reduz consultas durante a limpeza. Testes exercitam envio, fotos, áudio, figurinhas, confirmações, expiração e bloqueio nos dois bancos. O conteúdo continua temporário em memória (cifrado pelo servidor, não E2EE), não é persistido no PostgreSQL nem transferido ao Redis nesta etapa. A rota de foto de participante também foi corrigida. Ainda falta adaptar chaves, canal cifrado e denúncias privadas antes de ativar o banco PostgreSQL.

## Chaves de dispositivos e consentimentos cifrados

O registro de chaves públicas, consumo de desafios e diretório de chaves usam device-repository.mjs, compatível com os dois bancos. O registro verifica assinatura ECDSA antes de consumir o desafio em uma transação. As chaves privadas permanecem no cliente. O repositório também possui operações transacionais de consentimento mútuo, revogação, autorização e reserva de identificador de envelope; a fila cifrada antiga ainda precisa ser conectada a essas operações. O protocolo continua experimental e não auditado. Nenhuma troca de banco operacional foi realizada.

## Transporte cifrado

O transporte cifrado agora utiliza device-repository.mjs para consultar sessões, consentimentos e reservar identificadores em transação. O modo assíncrono serializa operações sobre a fila em memória; a limpeza valida pares em lotes. O envelope permanece temporário, fora do PostgreSQL, que guarda apenas a reserva do identificador de mensagem. Falhas de consulta não liberam conteúdo nem apagam automaticamente os registros ainda válidos. Os testes de integração usam criptografia real e cobrem consentimento, mídia, ACK, replay após reinício e bloqueio. O protocolo continua experimental, não auditado e sem sigilo futuro. A aplicação ainda usa SQLite; faltam denúncias privadas e a ativação integrada do novo banco.
