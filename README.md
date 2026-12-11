# LivreLocal

Plataforma de classificados, comunidade e conversas privadas. Alfa de testes privados.

## Instalação sem Docker

Requisitos: Node.js 22.13+, PostgreSQL e Redis. PostgreSQL é o único banco operacional; Redis é obrigatório para presença. Configure os serviços e as credenciais privadas no aaPanel. Execute `bash instalar.sh --prepare-only` e inicie pelo gerenciador Node.js com `npm run start:server`.

Consulte [o manual de instalação](docs/INSTALACAO.md) e [PostgreSQL + Redis](docs/POSTGRES-REDIS.md). O assistente /install configura a primeira conta administrativa. Acesso privado por túnel SSH; não há configuração automática de domínio público.

## Desenvolvimento

`npm install`, `npm test` e `npm run test:browser` executam testes locais de regressão com fixtures isoladas. O CI verifica também integração PostgreSQL/Redis e navegação Chromium no servidor principal.

Contas, anúncios, fotos, moderação, mural, sessões e permissões persistem no PostgreSQL. Mensagens temporárias ficam em RAM; o histórico local está no dispositivo. O canal cifrado é experimental, não auditado. Categorias restritas permanecem desativadas. Não utilize dados reais neste alfa.
