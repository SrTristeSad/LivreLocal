# PostgreSQL e Redis obrigatórios

O servidor e o instalador web utilizam exclusivamente PostgreSQL para dados persistentes e Redis para presença. Não existe seleção de banco pela API nem fallback local. Sem os serviços configurados, a aplicação não inicia. A instalação nativa não depende de Docker.

## Configuração

Instale PostgreSQL e Redis no aaPanel ou no sistema. Restrinja a rede e use credenciais exclusivas. O usuário PostgreSQL precisa poder criar o esquema livrelocal e operar suas tabelas. Configure Redis autenticado, preferencialmente dedicado à presença temporária. Para evitar gravação dessa presença em disco, desative a persistência na instância dedicada, conforme a política de retenção.

Defina as variáveis no ambiente privado do processo e do terminal administrativo, ou no arquivo `.env` privado (permissão 600) na raiz do projeto. Os comandos nativos leem esse arquivo; variáveis já presentes no ambiente prevalecem. Não utilize `source .env`.

```sh
DATABASE_URL=postgresql://USUARIO:SENHA@127.0.0.1:5432/livrelocal
REDIS_URL=redis://:SENHA@127.0.0.1:6379/0
PORT=3080
LL_REDIS_PREFIX=livrelocal:presence:v1
```

Codifique caracteres especiais de senha na URL. Nunca publique credenciais. O comando `npm run services:check` testa conexões. `bash instalar.sh --prepare-only` instala dependências e verifica serviços. Siga [o guia nativo](INSTALACAO.md).

O esquema é criado ao iniciar. A chave de instalação pendente é mantida em data/postgres.install-key (ou LL_INSTALL_KEY_PATH), fora da área pública. A API não retorna essa chave. Depois de concluir o assistente /install, a reinstalação é bloqueada.

## Atualizações de instalações antigas

Esta versão não inclui o mecanismo de banco anterior nem ferramentas de importação. Os dados antigos não são apagados automaticamente. Caso precise migrar uma instalação antiga, utilize a ferramenta offline da revisão anterior, em ambiente separado e com backup, antes de atualizar o servidor.

Os testes de banco e navegador usam PostgreSQL e Redis reais em bases descartáveis. Nunca execute testes de integração contra a base de produção.

## Limites atuais

Use um único processo Node.js. Filas comuns e cifradas permanecem em RAM, e não há histórico privado permanente no banco além de evidências voluntariamente enviadas em denúncias. Redis controla presença; o protocolo cifrado é experimental e não auditado. A remoção do modo alternativo reduz a superfície de configuração, mas não garante ausência de vulnerabilidades. Não exponha este alfa publicamente.

## Proteções de autenticação

Cadastro e login compartilham contadores atômicos no Redis: 10 tentativas por endereço de conexão e 60 no total por janela de 60 segundos. Não são usados cabeçalhos de IP encaminhados pelo cliente. A janela sobrevive ao reinício do Node.js enquanto o Redis mantém os contadores; as chaves expiram e não armazenam senhas ou e-mails. Em túnel SSH ou proxy local, os clientes compartilham o limite do endereço local. Antes de uma publicação pública, será necessária uma política de proxy confiável e limites adequados. Falhas do Redis impedem novas autenticações, sem fallback. A revogação de sessões exige sessão ativa do solicitante dentro da transação. A moderação de anúncios, comunidade e denúncias revalida sessão e cargo na transação da operação, usando o mesmo bloqueio das revogações. O hash de senha mantém o formato scrypt anterior e trata hashes inválidos sem revelar detalhes.

## Limites de recursos

O processo aceita até 48 requisições em processamento, das quais até 6 podem ser operações pesadas (envio de mídias, mensagens e denúncias privadas; download de mensagens, fotos e evidências). A admissão retorna HTTP 503 quando ocupada. Os slots são mantidos até terminar o processamento e a escrita da resposta, inclusive quando o cliente desconecta antes de concluir a operação. O limite do pool PostgreSQL é de 5 conexões e 64 operações em andamento ou esperando uma conexão. A decodificação de fotos é limitada a 2 simultâneas, com cache reduzido e limite de tempo do processamento Sharp de 8 segundos (não é um limite rígido para todas as fases da leitura/decodificação). O tamanho máximo de entrada de mídia permanece inalterado; JSON comum, instalação e mídia têm limites específicos, tanto pelo Content-Length como durante a leitura. Não aceitamos corpos comprimidos ou conteúdo em GET/DELETE. São limites conservadores para o alfa privado, não garantia contra ataques volumétricos ou substituto de proteção de rede/proxy.
