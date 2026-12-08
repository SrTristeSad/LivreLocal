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

Somente amizades, companhia e hobbies aceitam criação de anúncios de teste. Todo anúncio entra em moderação pendente; ainda não existe fluxo de aprovação. Anúncios vencidos deixam de aparecer, mas a política de exclusão física e retenção ainda não foi implementada.

Não publicar em produção. Faltam verificação de idade, validação de e-mail, moderação, denúncias, política de retenção, HTTPS, controles de abuso distribuídos, recuperação de conta, integração da comunidade e mensagens, presença real, fotos e revisão de segurança. Área adulta e categorias de encontros permanecem sem publicação real.
