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
