# LivreLocal — instalação nativa no aaPanel

A opção aaPanel é independente da instalação direta em VPS. Não execute o bootstrap administrativo instalar-vps.sh em servidor com aaPanel. Para o sistema do painel, recomendamos Debian ou Ubuntu Server LTS.

Requisitos: Node.js 22.13+, PostgreSQL e Redis. Instale os três pelo aaPanel ou pelo sistema operacional. Use um usuário dedicado sem privilégios, um diretório privado e serviços de banco restritos à interface local. Não há instalação por container.

Crie um banco e usuário exclusivos no PostgreSQL e configure Redis autenticado. Configure DATABASE_URL, REDIS_URL e PORT no ambiente privado ou, preferencialmente, em um arquivo `.env` no diretório do projeto (copie `.env.example` para `.env` somente se ainda não existir e execute `chmod 600 .env`). Edite os valores em privado. O Node interpreta o arquivo sem executar código shell; variáveis do painel prevalecem sobre o arquivo. Não defina valores conflitantes entre painel e terminal. Use o mesmo usuário dedicado e o mesmo Node.js nos dois. Veja [configuração dos serviços](POSTGRES-REDIS.md).

Execute `bash instalar.sh --aapanel --prepare-only` para preparar dependências e verificar as conexões. No aaPanel configure o processo para iniciar com `npm run start:server`, porta 3080 e o usuário dedicado. O processo fica em 127.0.0.1. Use um único processo.

Com o serviço iniciado, consulte a chave de instalação com `bash gerenciar.sh chave`. No computador local abra um túnel SSH:

```sh
ssh -N -L 3080:127.0.0.1:3080 USUARIO@IP_DA_VPS
```

Abra http://127.0.0.1:3080/install no navegador. Informe a chave, nome, e-mail e senha do administrador. O instalador é bloqueado após a criação da primeira conta administrativa. Se há dados de uma versão antiga, faça backup e conclua a migração com a ferramenta offline da revisão anterior, antes de atualizar. Não apague os arquivos antigos.

Gerenciamento: `bash gerenciar.sh status`, `bash gerenciar.sh moderador grant UUID_DA_CONTA` e `bash gerenciar.sh moderador revoke UUID_DA_CONTA`. Inicie, pare e reinicie pelo painel Node.js.

O ambiente ainda é um alfa privado. Não exponha publicamente sem concluir os controles de segurança, HTTPS e requisitos legais.

## Proteções do ambiente privado

O servidor escuta somente em loopback (127.0.0.1 ou ::1). Sem configurar o domínio, aceita apenas Host local. O túnel SSH continua funcionando mesmo com portas locais diferentes. Para um domínio HTTPS de testes, siga o [guia de proxy reverso](HTTPS-AAPANEL.md). O endpoint /api/health consulta os dois serviços e retorna HTTP 503 quando a verificação falha ou excede o tempo limite. Os resultados são reutilizados por até um segundo. A chave de instalação deve ser um arquivo regular, privado, sem links simbólicos ou físicos; em Linux deve pertencer ao usuário do processo e ter permissões sem acesso a grupo/outros (600 recomendado). Se a chave antiga tiver permissões incorretas, corrija-as pelo terminal autorizado, sem compartilhar seu conteúdo.

## Diagnóstico

No diretório do projeto, como usuário dedicado e usando o mesmo Node.js do painel, execute `node -v`, `npm run services:check` e `bash gerenciar.sh status`. Confira as mensagens do gerenciador Node.js. O status verifica os serviços, mas não indica que a conta administrativa já foi criada. Não envie as URLs de conexão ou a chave de instalação em logs compartilhados.

Para instalações sem aaPanel, consulte [VPS Debian ou Ubuntu Server LTS](INSTALACAO-VPS.md). Não inicie dois processos para a mesma instalação.

## Manutenção

Consulte [backup e segurança](BACKUP-SEGURANCA.md) para criar cópias privadas, recuperar em uma base separada e verificar privilégios dos serviços.
