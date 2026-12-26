# LivreLocal

Plataforma de classificados, comunidade e conversas privadas. Alfa de testes privados.

## Instalação sem Docker

Requisitos: Node.js 22.13+, PostgreSQL e Redis. PostgreSQL é o único banco operacional; Redis é obrigatório para presença. Configure os serviços e as credenciais privadas no arquivo `.env` (modo 600) ou no ambiente do processo. Existem três opções oficiais de instalação nativa:

- **Debian (VPS nova):** `sudo bash instalar-vps.sh --debian --install`; preparação e systemd automáticos. [Guia VPS](docs/INSTALACAO-VPS.md).
- **Ubuntu Server LTS (VPS nova):** `sudo bash instalar-vps.sh --ubuntu --install`; preparação e systemd automáticos. [Guia VPS](docs/INSTALACAO-VPS.md).
- **aaPanel:** `bash instalar.sh --aapanel --prepare-only`; inicie pelo gerenciador Node.js com `npm run start:server`. [Guia aaPanel](docs/INSTALACAO.md).

O modo anterior `--vps` continua disponível e identifica automaticamente Debian ou Ubuntu. Execute `bash instalar.sh --check-platform` para diagnosticar o ambiente. Não execute dois gerenciadores simultaneamente. O bootstrap direto cria banco e Redis local dedicados se ainda não houver instalação LivreLocal; para servidores existentes, siga o modo manual. O aaPanel usa os serviços já configurados no painel. O assistente privado continua obrigatório.

Antes do bootstrap, clone o projeto e execute `bash instalar-vps.sh --plan` para revisar as ações sem alterar a VPS. O bootstrap não é um atualizador. Consulte [o manual de instalação](docs/INSTALACAO.md) e [PostgreSQL + Redis](docs/POSTGRES-REDIS.md). O assistente /install configura a primeira conta administrativa. Acesso privado por túnel SSH. Para homologação por domínio HTTPS, consulte [o guia de proxy reverso](docs/HTTPS-AAPANEL.md). O domínio é opcional, desativado por padrão e exige configuração manual.

## Desenvolvimento

`npm install` e `npm test` executam testes unitários independentes de banco. O CI executa os testes de integração dos repositórios, instalação nativa, instalação no navegador e navegação Chromium com PostgreSQL e Redis descartáveis. Não execute integração contra dados reais.

Contas, anúncios, fotos, moderação, mural, sessões e permissões persistem no PostgreSQL. Mensagens temporárias ficam em RAM; o histórico local está no dispositivo. O canal cifrado é experimental, não auditado. Categorias restritas permanecem desativadas. Não utilize dados reais neste alfa.

## Manutenção e recuperação

Veja [backup e segurança](docs/BACKUP-SEGURANCA.md). Os comandos administrativos são locais, sem acesso por rota HTTP. O backup não é criptografado e deve ser armazenado em volume privado criptografado. A recuperação deve ser validada em uma base separada antes de trocar a base ativa.

## Direitos de imagem

Consulte [a política e o procedimento de retirada](docs/DIREITOS-DE-IMAGEM.md). A homologação inclui aceite no envio de fotos e formulário de notificação sem conta; contato e revisão jurídica permanecem necessários antes da publicação.
