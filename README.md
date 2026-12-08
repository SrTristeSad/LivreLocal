# LivreLocal

Classificados pessoais temporários e comunidade, com foco em privacidade e simplicidade.

## Desenvolvimento local

Requer Node.js 22 ou superior. Não há dependências externas nesta etapa.

```sh
npm start
npm test
```

Acesse http://127.0.0.1:3000.

## Escopo inicial

- Página inicial apenas com categorias, sem seletor de região ou chat aberto.
- Filtros regionais dentro dos classificados.
- Indicadores de disponibilidade: disponível, indisponível, offline.
- Mural público separado, com área adulta desativada até a integração de verificação de idade e moderação.
- Interface responsiva compartilhada com a futura experiência móvel.

Os dados iniciais são fictícios. Não há cadastro, envio de mensagens, publicação real ou armazenamento de dados pessoais nesta versão. Não publicar em produção antes de implementar autenticação, autorização, moderação, segurança e revisão de conformidade.

A arquitetura futura deverá separar contas, anúncios temporários, comunidade e mensagens; histórico privado local e entrega temporária serão avaliados com controles de segurança, denúncias e retenção legal aplicável.
