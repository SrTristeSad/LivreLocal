# LivreLocal

Classificados pessoais temporários e comunidade.

## Teste local

Node.js 22.13 ou superior. Sem dependências externas.

```sh
npm start
npm test
```

Abra http://127.0.0.1:3000.

## Núcleo da API — desenvolvimento local

SQLite em data/livrelocal.sqlite (ou DB_PATH). A interface está integrada ao cadastro, login, logout, criação e exclusão de anúncios próprios e consulta de anúncios aprovados. Os filtros de UF, cidade e texto atuam na lista retornada pela API (até 100 anúncios por categoria). O mural público permanece demonstrativo.

- POST /api/auth/register e /api/auth/login: JSON com email e password (12–128 caracteres).
- POST /api/auth/logout; GET /api/me.
- POST /api/listings: category, title, description, state, city, hours (6, 24, 72, 168).
- GET /api/listings?category=amizades: anúncios aprovados e válidos, filtro opcional de categoria.
- GET /api/me/listings: anúncios próprios válidos.
- DELETE /api/listings/:id: exclusão pelo autor.

Requisições de escrita exigem Origin da própria aplicação. Sessões de 7 dias em cookie HttpOnly SameSite Strict. Senhas com scrypt e salt; tokens de sessão com hash. Cadastro por senha é provisório até avaliação de passkeys ou e-mail verificado. E-mail ainda não é validado por envio de código.

Somente amizades, companhia e hobbies aceitam criação de anúncios de teste. Todo anúncio entra em moderação pendente. A revisão humana pode aprovar ou rejeitar anúncios das categorias habilitadas. No ambiente de teste, anúncios e sessões vencidos são removidos na inicialização e a cada minuto; o registro mínimo da decisão de moderação é separado do anúncio. Não há política de retenção de produção nem mecanismo de preservação de evidências implementado.

Não publicar em produção. Faltam verificação de idade, validação de e-mail, moderação operacional, denúncias, política de retenção, HTTPS, controles de abuso distribuídos, recuperação de conta, integração da comunidade e mensagens, presença real, fotos e revisão de segurança. Área adulta e categorias de encontros permanecem sem publicação real.

## Moderação local

Crie uma conta exclusiva de moderação, copie seu UUID em Minha conta e execute no computador onde está o banco:

```sh
npm run moderator -- grant UUID_DA_CONTA
```

Atualize a página para abrir Moderação no cabeçalho. Use outra conta para criar anúncios. O operador pode revogar a permissão com `npm run moderator -- revoke UUID_DA_CONTA`. Nenhum cadastro comum recebe privilégios automaticamente. A API verifica a permissão a cada requisição. O acesso local ao arquivo SQLite deve ser restrito ao operador. Nunca exponha o protótipo na internet.

- GET /api/admin/listings: fila de até 100 anúncios pendentes.
- POST /api/admin/listings/:id: decisão approved ou rejected.
- O moderador não pode revisar anúncios próprios nem repetir uma decisão.
- As categorias de encontros e a área adulta continuam indisponíveis para publicação real.
