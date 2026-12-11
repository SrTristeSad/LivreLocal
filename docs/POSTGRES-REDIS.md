# PostgreSQL e Redis obrigatórios

O servidor e o instalador web utilizam exclusivamente PostgreSQL para dados persistentes e Redis para presença. Não existe seleção de banco pela API nem fallback local. Sem os serviços configurados, a aplicação não inicia. A instalação nativa não depende de Docker.

## Configuração

Instale PostgreSQL e Redis no aaPanel ou no sistema. Restrinja a rede e use credenciais exclusivas. O usuário PostgreSQL precisa poder criar o esquema livrelocal e operar suas tabelas. Configure Redis autenticado, preferencialmente dedicado à presença temporária. Para evitar gravação dessa presença em disco, desative a persistência na instância dedicada, conforme a política de retenção.

Defina as variáveis no ambiente privado do processo e do terminal administrativo:

```sh
DATABASE_URL=postgresql://USUARIO:SENHA@127.0.0.1:5432/livrelocal
REDIS_URL=redis://:SENHA@127.0.0.1:6379/0
PORT=3080
LL_REDIS_PREFIX=livrelocal:presence:v1
```

Codifique caracteres especiais de senha na URL. Nunca publique credenciais. O comando `npm run services:check` testa conexões. `bash instalar.sh --prepare-only` instala dependências e verifica serviços. Siga [o guia nativo](INSTALACAO.md).

O esquema é criado ao iniciar. A chave de instalação pendente é mantida em data/postgres.install-key (ou LL_INSTALL_KEY_PATH), fora da área pública. A API não retorna essa chave. Depois de concluir o assistente /install, a reinstalação é bloqueada.

## Dados de instalações antigas

Nenhum arquivo existente é apagado automaticamente. A ferramenta offline `npm run postgres:import -- CAMINHO_DO_BANCO_ANTIGO` está isolada em tools/ e não é carregada pelo servidor. Faça backup, pare o servidor antigo e use um destino vazio. Verifique a importação antes de iniciar o novo servidor. A ferramenta só lê a origem; não é uma rota HTTP.

Os testes históricos em test-support/ continuam isolados para regressão e não são carregados pelo servidor. O CI também testa o servidor completo e o Chromium com PostgreSQL e Redis reais. Os serviços descartáveis do CI não são requisito de instalação na VPS.

## Limites atuais

Use um único processo Node.js. Filas comuns e cifradas permanecem em RAM, e não há histórico privado permanente no banco além de evidências voluntariamente enviadas em denúncias. Redis controla presença; o protocolo cifrado é experimental e não auditado. A remoção do modo alternativo reduz a superfície de configuração, mas não garante ausência de vulnerabilidades. Não exponha este alfa publicamente.
