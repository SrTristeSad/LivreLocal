# Backup, recuperação e verificação de segurança

## Backup manual (sem Docker)

Instale as ferramentas cliente pg_dump e pg_restore da mesma versão principal do PostgreSQL, ou compatível com o servidor. Use o mesmo usuário não privilegiado e as mesmas variáveis privadas do projeto. O comando aceita DATABASE_URL local com usuário e senha, sem parâmetros extras. Nomes de usuário e banco devem conter letras ASCII, números, hífen ou sublinhado.

```sh
mkdir -m 700 "$HOME/livrelocal-backups"
bash gerenciar.sh backup "$HOME/livrelocal-backups"
bash gerenciar.sh seguranca
```

O backup utiliza pg_dump no formato custom, com snapshot consistente do esquema livrelocal. O diretório deve estar fora do projeto e ter acesso privado; o arquivo é criado exclusivamente com permissões 600. A senha não é passada na linha de comando. O dump é verificado por pg_restore --list; isso verifica o catálogo do arquivo, não garante a recuperação de todos os dados. Não existe rota web para baixar backups.

Excluímos os dados de sessions, session_devices, session_keys, session_key_challenges, sealed_consents e sealed_message_ids. O histórico de mensagens permanece fora dos backups: não é persistido no PostgreSQL. O backup contém contas, hashes de senha, anúncios, fotos, denúncias e evidências submetidas voluntariamente, incluindo dados que poderão expirar posteriormente. O arquivo **não é criptografado**. Use armazenamento criptografado, mantenha cópia isolada da VPS e defina uma política de retenção curta, com acesso restrito. Não envie dumps por chat, e-mail, GitHub ou armazenamento público. Nenhuma rotina de backup automático ou eliminação automática foi ativada.

## Recuperação

Nunca restaure sobre a base ativa. Pare o servidor antes de uma troca real. Crie uma base vazia separada e use um usuário autorizado, autenticado por arquivo .pgpass privado ou prompt de senha, sem senha na linha de comando. Exemplo:

```sh
pg_restore --exit-on-error --single-transaction --no-owner --no-privileges \
  -h 127.0.0.1 -U USUARIO -d BANCO_VAZIO /caminho/privado/arquivo.dump
```

Verifique contas, moderação e integridade das tabelas. Execute a aplicação em ambiente isolado com prefixo Redis diferente e verifique o login e a limpeza de registros expirados. Sessões antigas não são restauradas; usuários precisam entrar novamente. Antes de reativar uma base recuperada, avalie registros eliminados depois do backup, pois podem reaparecer. Preserve a base anterior até validar a recuperação e não reative conteúdo que deva ser excluído. Nenhum comando deste guia apaga a base ativa.

## Verificação de segurança

O comando seguranca é somente leitura: verifica conexão, privilégios globais do usuário PostgreSQL, configuração de domínio e persistência do Redis quando o servidor permite consultar suas configurações. Retorna 0 sem alertas, 2 com alertas e 1 se a verificação falhar. Não altera privilégios ou configuração. Utilize um usuário dedicado sem SUPERUSER, CREATEROLE, CREATEDB, REPLICATION ou BYPASSRLS. O usuário operacional ainda precisa criar/manter o esquema próprio na versão atual. Não use credenciais administrativas do aaPanel no aplicativo. A consulta não certifica ACLs, firewall, TLS ou todos os privilégios herdados.

O CI testa a recuperação em uma base separada descartável. O workflow Dependency audit consulta o registro npm e sinaliza vulnerabilidades altas/críticas nas dependências de produção; Dependabot propõe atualizações para revisão, sem atualização automática. Sem lockfile versionado, dependências transitivas ainda podem variar. Nenhuma dessas verificações certifica a aplicação para lançamento público.
