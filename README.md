# LivreLocal

Classificados pessoais temporários e comunidade.

## Instalação nativa Ubuntu / aaPanel (sem Docker)

Instale Node.js 22.13+ e npm no aaPanel. Em uma pasta privada do projeto, com usuário sem privilégios, execute `bash instalar.sh --prepare-only` e configure o gerenciador Node.js para iniciar `npm run start:server`, porta 3080. Ou execute `bash instalar.sh` para preparar e iniciar em primeiro plano. O servidor fica limitado a 127.0.0.1. Abra o assistente /install pelo túnel SSH. Consulte [o guia nativo](docs/INSTALACAO.md). Docker é opcional e usa [um guia separado](docs/INSTALACAO-DOCKER.md) e os scripts instalar-docker.sh e gerenciar-docker.sh.

## Assistente de instalação web

Em uma base nova, o servidor iniciado por `npm start` ou pelo Docker redireciona para `/install`. O SQLite é preparado automaticamente, mas cadastro/login ficam bloqueados até configurar o primeiro moderador. Para consultar a chave de instalação, use `npm run setup:key` (Windows/Linux local, segundo terminal) ou `bash gerenciar.sh chave` (nativo) ou `bash gerenciar-docker.sh chave` (Docker). A chave é aleatória, persistida em arquivo privado ao lado do banco enquanto a instalação estiver pendente; nunca é retornada pela API. A instalação exige origem válida, limita tentativas e grava conta, nome, permissão e marcador em uma transação. Bases existentes com contas e bases concluídas não podem ser reinstaladas pelo navegador. A conta inicial precisa entrar após concluir. O instalador não publica domínio ou ativa categorias restritas.

## Teste local

Node.js 22.13 ou superior. Instale a dependência de processamento de imagens Sharp.

```sh
npm install
npm start
```

Abra http://127.0.0.1:3000. No Windows, execute `iniciar-local.bat` na pasta extraída do repositório. Ele instala as dependências de execução se necessário e inicia o servidor local; não altera o firewall nem expõe o serviço à rede.

## Núcleo da API — desenvolvimento local

SQLite em data/livrelocal.sqlite (ou DB_PATH). A interface está integrada ao cadastro, login, logout, criação e exclusão de anúncios próprios e consulta de anúncios aprovados. Os filtros de UF, cidade e texto atuam na lista retornada pela API (até 100 anúncios por categoria). O mural público livre possui publicações e comentários reais, sujeitos à moderação.

- POST /api/auth/register e /api/auth/login: JSON com email e password (12–128 caracteres).
- POST /api/auth/logout; GET /api/me.
- POST /api/listings: category, title, description, state, city, hours (6, 24, 72, 168).
- GET /api/listings?category=amizades: anúncios aprovados e válidos, filtro opcional de categoria.
- GET /api/me/listings: anúncios próprios válidos.
- DELETE /api/listings/:id: exclusão pelo autor.

Requisições de escrita exigem Origin da própria aplicação. Sessões de 7 dias em cookie HttpOnly SameSite Strict. Senhas com scrypt e salt; tokens de sessão com hash. Cadastro por senha é provisório até avaliação de passkeys ou e-mail verificado. E-mail ainda não é validado por envio de código.

Somente amizades, companhia e hobbies aceitam criação de anúncios de teste. Todo anúncio entra em moderação pendente. A revisão humana pode aprovar ou rejeitar anúncios das categorias habilitadas. No ambiente de teste, anúncios e sessões vencidos são removidos na inicialização e a cada minuto; o registro mínimo da decisão de moderação é separado do anúncio. Não há política de retenção de produção nem mecanismo de preservação de evidências implementado.

Não publicar em produção. Faltam verificação de idade, validação de e-mail, moderação operacional, denúncias, política de retenção, HTTPS, controles de abuso distribuídos, recuperação de conta, integração da comunidade e mensagens, revisão de segurança e proteção operacional dos uploads. Área adulta e categorias de encontros permanecem sem publicação real.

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

## Disponibilidade de usuários

A página Minha conta permite optar por disponível, indisponível ou ocultar presença (offline). A preferência começa offline a cada carregamento. O navegador envia um sinal a cada 20 segundos enquanto visível; após 65 segundos sem sinal o estado expira. Os anúncios continuam visíveis até a validade terminar, independentemente da presença. O estado é mantido somente em memória do processo, sem histórico de horários; a API pública fornece apenas o estado do anúncio, sem ID da conta ou sessão. Em múltiplas sessões, indisponível prevalece sobre disponível. Ocultar presença afeta apenas a sessão atual. Reiniciar o servidor limpa a presença. A interface consulta anúncios a cada 20 segundos; não é WebSocket e não garante presença instantânea. Ainda não existe chat que aplique a preferência de disponibilidade.

- POST /api/me/presence: sessão autenticada; JSON com state (available, busy ou offline).
- GET /api/listings: inclui presence nos anúncios públicos.

## Fotos dos anúncios

Uma imagem opcional por anúncio nas categorias habilitadas. O navegador envia JPEG, PNG ou WebP estático de até 2 MB. O servidor verifica formato, limita a 16 megapixels, redimensiona para até 960 pixels por lado, corrige orientação e recodifica em JPEG sem copiar metadados EXIF. O arquivo original não é armazenado como foto do anúncio. Há limite de três requisições de criação simultâneas. Não há análise automática de conteúdo; o moderador precisa revisar cada anúncio e foto.

A foto fica vinculada ao anúncio em SQLite. GET /api/listings/:id/photo retorna somente anúncios aprovados válidos ou imagens válidas autorizadas ao proprietário ou moderador (pendentes). As listas retornam has_photo sem carregar o binário. O ambiente de teste remove o registro da foto por chave estrangeira quando o anúncio é removido. Isso não equivale a eliminação física garantida de cópias, backups ou dados residuais. Antes de produção são necessários política de retenção, preservação de evidências, controles de abuso, revisão de segurança do decodificador e moderação de imagens. Não habilita publicação de nudez ou categorias de encontros.

A versão de Sharp está fixada no package.json; ainda não há lockfile. Execute npm install antes de iniciar ou testar.

## Denúncias e bloqueios (desenvolvimento local)

Contas autenticadas podem denunciar ou bloquear anúncios de outras contas. Bloqueios são por conta, bilaterais na consulta autenticada de classificados e fotografias; não tornam anúncios públicos invisíveis a visitantes anônimos. A página Minha conta permite revogar bloqueios. O futuro chat deverá aplicar a mesma regra.

Denúncias registram motivo, descrição opcional e cópia do anúncio e foto para análise restrita. A cópia não depende da validade do anúncio; a rotina de expiração não remove evidências. A fila prioriza suspeita de menores e imagens sem consentimento. Moderadores sem conflito de interesse podem retirar o anúncio ou encerrar a denúncia. Há deduplicação por denunciante/anúncio e limite de 20 denúncias por conta/dia. Os dados de denúncia não são públicos. O sistema não envia notificações externas nem aplica suspensão de contas automaticamente.

Antes de produção: definir política de retenção e acesso a evidências, protocolo de resposta urgente e encaminhamento legal, revisão de segurança e privacidade, moderação operacional, mecanismos antiabuso e verificação de idade. A área adulta permanece desativada.

- POST /api/listings/:id/report (reason, detail opcional)
- POST /api/listings/:id/block
- GET /api/me/blocks; DELETE /api/me/blocks/:id
- GET /api/admin/reports; GET /api/admin/reports/:id/photo
- POST /api/admin/reports/:id (decision: removed ou dismissed)

## Mural público livre

Publicações de texto com apelido escolhido para cada entrada, validade provisória de 24 horas a partir da criação; comentários herdam o vencimento da publicação. Publicações e comentários começam pendentes e só aparecem após aprovação humana. Curtidas são únicas por conta e podem ser removidas. Bloqueios aplicam-se ao mural autenticado. Denúncias preservam cópias do texto e são analisadas na fila de moderação do mural. Exclusão ou expiração remove comentários e curtidas vinculados, mas não as denúncias. O apelido não representa uma identidade verificada. Fotos no mural, auditoria de decisões da fila inicial, limites de abuso resistentes a exclusões, atualização automática e retenção de evidências de produção ainda não estão implementados. Área adulta desativada.

Rotas: GET/POST /api/community/posts; GET /api/community/mine; GET/POST /api/community/entries/:id/comments; POST/DELETE /api/community/entries/:id/like; POST /api/community/entries/:id/report ou /block; DELETE /api/community/entries/:id; GET /api/community/admin/queue ou /reports; POST /api/community/admin/queue/:id ou /reports/:id.

## Conversas privadas — fase 1

A partir de um anúncio aprovado nas categorias habilitadas, uma conta autenticada pode solicitar uma conversa. O envio de texto é descrito na fase 2 abaixo. O destinatário pode aceitar ou recusar, e qualquer participante pode encerrar. Não são expostos e-mails ou IDs de contas na lista de conversas. O rótulo do solicitante é o título de seu próprio anúncio aprovado, quando existir, ou Pessoa interessada; não é uma identidade verificada.

Solicitações vencem após 24 horas. Conversas aceitas vencem em 7 dias a partir do aceite. Recusa ou encerramento impedem novo convite para o mesmo par por 24 horas. Limites provisórios: 10 convites por conta/dia e 30 pendentes recebidos. Contas indisponíveis (busy) não recebem novas solicitações; offline pode receber. Bloquear encerra convites e conversas do par; desbloquear não os reabre. A limpeza local remove registros expirados. Faltam criptografia ponta a ponta, denúncia de conversas, controles de idade, auditoria e política de retenção de produção.

- GET /api/conversations
- POST /api/conversations (listing_id)
- POST /api/conversations/:id (action: accept, decline, close)

## Conversas privadas — fase 2 (somente teste local)

Mensagens de texto de até 2000 caracteres somente entre participantes de conversa aceita. O servidor usa fila volátil em RAM, com conteúdo cifrado por AES-256-GCM e chave aleatória do processo. O servidor pode decifrar; não é criptografia ponta a ponta nem substitui HTTPS. Não há histórico textual no SQLite. Reiniciar o processo perde mensagens ainda não entregues. Mensagens pendentes expiram em até 24 horas, ou antes se a conversa vencer. Fechamento e bloqueio impedem entrega; manutenção descarta filas inválidas. A confirmação de recebimento apaga o conteúdo cifrado, mantendo temporariamente identificador e hash para deduplicação. Limites: 100 mensagens pendentes por conversa, 30 envios por minuto por conta e 5000 registros globais na fila. Não são garantias de entrega nem de disponibilidade.

O navegador salva o histórico no IndexedDB, separado por ID da conta, conversa e direção. O destinatário confirma somente após gravação local concluída; mensagens repetidas são sobrescritas pelo mesmo ID. O remetente salva antes de enviar e pode repetir o envio com o mesmo ID. O indicador Aceita pelo servidor não significa entrega ou leitura. O histórico pode ser consultado após o vencimento da conversa e apagado localmente. A consulta de mensagens ocorre a cada 5 segundos na conversa aberta. Não há sincronização de histórico entre dispositivos, criptografia do banco local, notificações em segundo plano ou garantia de recuperação de fila após reinício. Pessoas com acesso ao perfil do navegador podem acessar os dados locais.

- GET /api/conversations/:id
- GET/POST /api/conversations/:id/messages (POST: id UUID, text)
- POST /api/conversations/:id/messages/ack (ids: até 50 UUIDs)

Antes de habilitar em produção: protocolo de criptografia ponta a ponta auditado, proteção local, HTTPS, denúncias de mensagens com evidência voluntária, política de retenção, verificação de idade, controles de abuso e testes em navegador. Não usar dados reais no protótipo.

### Interface de mensagens

Área exclusiva de mensagens com abas de conversas, solicitações e encerradas; histórico separado; cabeçalho, menu de ações, bolhas com agrupamento por dia e compositor fixo dentro do painel. Layout responsivo sem modificar a página inicial dos classificados. O ícone de confirmação indica aceitação pelo servidor, não leitura nem entrega. Enter envia e Shift+Enter quebra linha. Ainda requer teste visual em navegadores e dispositivos reais.

### Nome e foto nas conversas

Minha conta permite escolher um nome de exibição opcional (até 40 caracteres, não verificado). A foto é obtida de um anúncio aprovado e ativo da conta; não existe cópia permanente de avatar. O endpoint de avatar exige sessão, participação na conversa, ausência de bloqueio e estado pendente ou aceito. O avatar desaparece quando não houver foto autorizada; usa-se a inicial. Nomes e imagens são exibidos na lista e no cabeçalho; mensagens consecutivas do mesmo remetente são agrupadas com nome e avatar no início do grupo. O histórico local guarda o nome associado à mensagem, não o arquivo de imagem. A moderação de apelidos ainda precisa de revisão operacional antes do lançamento.

### Mídias nas conversas privadas (protótipo local)

Emojis entram como texto Unicode. Figurinhas são IDs de um pacote interno de 12 reações ilustradas com emojis ampliados e legendas; sem importação de pacotes de terceiros. Fotos estáticas JPEG, PNG e WebP de até 2 MB são convertidas pelo navegador em JPEG e normalizadas novamente no servidor, sem copiar EXIF, até 960 pixels por lado; a saída do servidor não pode exceder 1 MB. A foto fica junto ao histórico local e passa pela mesma fila volátil cifrada, confirmação, autorização, bloqueios e expiração do texto. Limites adicionais: 24 MiB de conteúdo cifrado na fila global, 4 MiB por conversa, lotes de até 2 MiB e até 4 envios simultâneos. Esses limites não representam toda a memória usada pelo processo. O servidor pode ler o conteúdo; não há E2EE. Não há denúncia de mídias privadas, verificação de idade ou moderação operacional ainda; use somente imagens de teste autorizadas e não sexuais, nunca em produção. Sem GIF animado, vídeo, áudio ou figurinhas personalizadas.

### Caixa de entrada e confirmação de entrega

O contador de mensagens aguardando recebimento consulta somente metadados da fila autorizada a cada 8 segundos enquanto a aba está visível. Não representa mensagens não lidas, e não há notificações push, som ou notificações com a página fechada. A lista de conversas mostra a última mensagem disponível no IndexedDB (foto/figurinha por tipo) e ordena por atividade local. O contador aparece na categoria Mensagens privadas e na lista de conversas. Um tique indica aceitação pelo servidor; dois tiques indicam confirmação de gravação local pelo destinatário, não leitura. Recibos permanecem na RAM até expiração do registro original ou fechamento/bloqueio, e o remetente persiste os recibos consultados localmente. Reiniciar o servidor ou deixar expirar o recibo antes da consulta pode deixar o estado como aceito. GET /api/conversations/inbox e GET /api/conversations/:id/messages/receipts. A arquitetura permanece sem E2EE; testes visuais reais ainda pendentes.

### Ações de mensagem

O menu individual permite copiar texto, responder citando uma mensagem local e encaminhar texto ou figurinha para outra conversa aceita. Respostas transmitem apenas ID e direção da referência; o destinatário resolve a citação no histórico da própria conversa, sem cópia do texto citado e sem atribuir autenticidade a referências fornecidas pelo cliente. Se o original não existir localmente, a interface indica indisponibilidade. Encaminhamentos são novas mensagens marcadas, sem metadados de origem ou referência de resposta; a marca é informada pelo cliente e não comprova procedência. Não são oferecidos encaminhamentos de fotos. A cópia usa a área de transferência quando permitida pelo navegador. Nenhum desses recursos habilita criptografia ponta a ponta ou substitui controles de segurança antes do lançamento.

### Mensagens de voz

Gravação opcional via microfone com AudioWorklet (16 kHz, mono PCM de 16 bits, até 30 segundos). A gravação tem contador, parada manual, prévia, descarte e confirmação explícita de envio. A captura é cancelada ao sair da conversa ou ocultar a aba; o microfone é liberado ao finalizar/cancelar. O servidor aceita somente WAV PCM canônico sem blocos adicionais, calcula a duração e rejeita arquivos fora do limite (960044 bytes). O áudio segue a mesma fila cifrada volátil e histórico IndexedDB das demais mensagens, com recibos, bloqueios e expiração. Não há encaminhamento de áudio nem E2EE. Requer localhost ou HTTPS, permissão de microfone e navegador com AudioWorklet a 16 kHz; não há fallback para navegadores incompatíveis. Testes reais de microfone, reprodução e layout em dispositivos ainda necessários.

### Player, atividade e aviso sonoro

Player de voz personalizado com amplitude de pico derivada das amostras PCM reais, controle de reprodução, posição e velocidade (1×, 1,5×, 2×). Indicadores de digitação e gravação consultados a cada 2 segundos na conversa aberta; armazenam apenas estado temporário na RAM, com TTL de 6 segundos, sem texto digitado e sem histórico. A escrita sinaliza atividade por até 3 segundos após entrada; gravação renova enquanto ativa. GET/POST /api/conversations/:id/activity exige sessão e conversa aceita sem bloqueio. Aviso sonoro sintético opcional, ativado explicitamente na lista de mensagens; toca quando aumenta a quantidade de mensagens pendentes detectada pela consulta de caixa de entrada em aba visível. Não é push, não garante alerta de cada mensagem, não persiste preferência após sair/recarregar. Nenhuma mudança em E2EE ou nas exigências de validação de produção. Player e permissões ainda requerem teste real em navegador.

### Segurança de mensagens privadas

Bloqueio no menu da conversa usa a tabela de bloqueios e encerra conversas do par. Apagar para mim remove o conteúdo individual no IndexedDB, mantendo um marcador local mínimo para impedir restauração por entrega repetida; não cancela envio nem elimina cópias em outros dispositivos. Apagar todo o histórico também remove os marcadores.

Denúncias de mensagens recebidas em conversa vigente aceita ou encerrada: motivo obrigatório, detalhe opcional e cópia voluntária de texto/foto/figurinha/voz. Relatos e anexos são fornecidos pelo denunciante, não autenticados e sujeitos a fabricação. Não há punição automática. A fila exclui conflitos de interesse, exige abertura específica da evidência e registra análise/encerramento. Evidências sobrevivem ao vencimento da conversa e permanecem retidas após análise; acesso via API somente enquanto pendentes. Limites provisórios: cinco denúncias privadas/dia, vinte pendentes/conta, 10000 registros e 128 MiB de caracteres de evidência no total. Antes de produção, definir retenção, descarte, auditoria, criptografia em repouso, escalonamento de abuso e verificação de idade. Não habilita área adulta nem E2EE.

### Sessões e dispositivos conectados

Em Minha conta → Dispositivos conectados, é possível listar acessos ativos, reconhecer a sessão atual e revogar um acesso ou todos os demais. IDs públicos de sessão são UUIDs distintos dos hashes de autenticação; não são credenciais. O rótulo é uma classificação aproximada do User-Agent (navegador e sistema), não identidade física nem prova de posse. Não é armazenado IP, User-Agent integral ou impressão digital do aparelho nesta funcionalidade. Início e atividade aproximada (atualização no máximo a cada cinco minutos) são metadados da sessão; sessões antigas podem não ter esses dados. Metadados são excluídos em cascata na revogação/expiração. Limite provisório: 20 sessões simultâneas por conta, validade fixa de sete dias. Novo login substitui a sessão do cookie anterior. Revogação exige sessão autenticada e mesma origem, sem nova senha neste protótipo, e remove presença em RAM. O navegador verifica revogação pela consulta periódica de mensagens enquanto visível. Não apaga IndexedDB de dispositivos remotos nem constitui verificação criptográfica de dispositivo. O chat continua sem E2EE; chaves de identidade, proteção do histórico local e revisão de segurança são etapas posteriores.

### Identidade criptográfica por sessão (experimental)

Em Minha conta → Dispositivos conectados, o usuário pode gerar dois pares P-256 via Web Crypto: ECDSA para assinatura e ECDH para futura negociação de chaves. Chaves privadas são CryptoKeys não exportáveis armazenadas no IndexedDB separado por conta e sessão; chaves públicas são registradas com desafio de uso único de até 120 segundos, assinado pela chave ECDSA e vinculando o ID da sessão e os dois pares públicos. A prova confirma posse da chave de assinatura, não posse independente da chave ECDH ou identidade civil. O servidor rejeita chaves inválidas e substituição na mesma sessão; sair e entrar cria outra identidade. A impressão digital SHA-256 identifica o par público, não certifica confiança. O diretório GET /api/conversations/:id/keys fornece chaves públicas de sessões vigentes apenas ao outro participante de conversa aceita sem bloqueio. Revogação e expiração removem registros públicos em cascata; chaves privadas locais expiradas são removidas quando se prepara outra identidade. Não há exclusão remota do IndexedDB, proteção contra scripts maliciosos da própria origem, verificação fora de banda, protocolo de troca de chaves para mensagens, proteção do histórico local ou E2EE. O servidor ainda pode ler mensagens. Requer HTTPS ou localhost e compatibilidade com Web Crypto/IndexedDB; testes de navegador e revisão criptográfica permanecem necessários.

### Protótipo de envelope criptográfico e códigos de segurança

O menu de uma conversa aceita oferece Códigos de segurança: mostra o código SHA-256 próprio e permite conferir manualmente o código completo de cada sessão do contato, obtido por canal independente confiável. Confirmações são locais (IndexedDB), por conta, sessão, conversa e sessão remota; não são sincronizadas, não se substituem silenciosamente e expiram com a sessão local. O diretório não constitui autoridade de identidade. Não se deve considerar o contato verificado sem comparação independente.

O módulo experimental web/message-crypto.js implementa envelope de destinatário único: ECDH P-256 estático, HKDF-SHA-256 com salt aleatório e contexto, AES-256-GCM com IV aleatório e dados autenticados, assinatura ECDSA P-256 sobre cabeçalho e ciphertext. O contexto inclui versão, conversa, mensagem, sessões, fingerprints, salt e IV. Os testes verificam interoperabilidade Web Crypto, adulteração, destinatário/conversa incorretos e troca de chave. A chamada exige fingerprint esperado explícito. Não é um protocolo auditado: não oferece forward secrecy, ratchet, proteção contra replay, distribuição para múltiplos dispositivos ou recuperação de chaves. A verificação manual não impede scripts maliciosos da origem. **O envelope não está conectado à API de mensagens e não protege o chat atual.** Nenhuma mensagem real passa por ele; a próxima fase depende de transporte cifrado, controles de replay, revogação e testes reais de integração. Não lançar como E2EE de produção.

### Transporte cifrado experimental (texto, separado do chat comum)

Menu da conversa → Canal cifrado experimental. Os dois participantes precisam registrar chaves, conferir independentemente os códigos e aceitar o par de sessões correspondente. O servidor verifica sessão, conversa, bloqueio, consentimento recíproco, destinatário e assinatura do envelope, sem decifrar o conteúdo. O navegador verifica a chave conferida, cifra/assina ou valida/decifra; aceita somente texto de teste até 2000 caracteres. A fila exclusiva é volátil, até 1000 registros/8 MiB, 50 pendentes por conversa, expiração em até 24 h ou fim da sessão/conversa. IDs utilizados ficam no SQLite até a conversa expirar (até 2000 por conversa), impedindo reaceitação após reinício; não contêm texto. Revogar o par retira os dois aceites e descarta a fila. Não há fallback automático ao chat comum, que permanece não E2EE. Recebidos são gravados em IndexedDB exclusivamente como envelopes cifrados e confirmados após a gravação; o texto decifrado aparece apenas no diálogo. Enviados aparecem no diálogo atual, sem histórico persistente de saída nem confirmação visual de entrega; a aceitação do servidor não garante entrega. Limitações: não auditado, sem forward secrecy, ratchet, múltiplos destinatários, notificações ou integração com mídias, não protege contra scripts maliciosos da origem, metadados são visíveis, perda de fila no reinício, revogação não apaga cópias locais. Não usar dados sensíveis; testes reais de navegador e revisão independente necessários. A descrição anterior de módulo desconectado agora se aplica apenas ao chat comum.

### Histórico de saída cifrado e recibos experimentais

O canal separado guarda também os envelopes de saída no IndexedDB antes de enviar. O remetente pode abrir sua própria cópia usando seu ECDH e verificar sua assinatura. Estados pendente, aceito pelo servidor e recebido pelo destinatário são distintos; recibos GET /api/conversations/:id/sealed/receipts ficam na RAM até expiração/revogação, e são gravados localmente. Reenvio usa o envelope original, inclusive após reabrir o diálogo, sem fallback para texto aberto. Se a fila foi perdida ou expirou, o servidor pode rejeitar o ID já utilizado; nesse caso não se presume entrega. A confirmação indica ACK do cliente destinatário, não leitura humana nem prova criptográfica de leitura. Histórico é acessível enquanto o mesmo par estiver autorizado, as chaves locais estiverem disponíveis e o envelope vigente; permanece cifrado em repouso, não protegido contra scripts da origem. Expiração local é filtrada na leitura e removida ao entrar no canal; excluir o histórico local não apaga outras cópias, e entregas pendentes podem reaparecer. As limitações do protocolo experimental, ausência de auditoria, sigilo futuro e suporte exclusivo a texto permanecem. O chat comum continua sem E2EE.

### Mídias no canal cifrado experimental

O canal separado aceita textos (inclusive legado), figurinhas do pacote interno, JPEG de até 512 KiB e 960×960 após compressão local e áudio WAV mono PCM até 30 segundos. O tipo e os dados ficam dentro do envelope; o servidor não recebe mídia aberta e não pode inspecionar/moderar seu conteúdo. O destinatário valida o formato e limites após decifrar e antes do ACK, inclusive decodificação JPEG; as fotos exigem ação para revelar, e o áudio não toca automaticamente. Captura de voz e seleção de foto têm prévia e descarte; fechar/ocultar cancela captura. Os envelopes continuam cifrados no histórico, com reenvio e recibos existentes. Tamanho máximo do ciphertext 1.500.016 bytes; corpo e lote limitados a 2.100.000 bytes, até quatro uploads concorrentes e fila global existente de 8 MiB. Metadados e tamanhos ainda visíveis. Não há denúncia integrada ao canal cifrado, moderação de mídia, auditoria, sigilo futuro ou validação real em navegadores. Não utilizar dados sensíveis nem lançar publicamente nesta condição.

### Tela dedicada do canal cifrado

A lista de conversas oferece Abrir (chat comum) e Cifrado (canal experimental). O menu da conversa também abre a rota #chat-cifrado/:id. Esta rota monta exclusivamente o histórico e compositor cifrados, sem consultas ou envio ao endpoint de mensagens comuns. A tela exibe nome/avatar, aviso permanente de modo experimental, acesso à ativação do par, bloqueio, atualização, histórico e mídia; voltar ao chat comum pelo botão explícito pede confirmação e informa ausência de E2EE. Atalhos de navegação continuam disponíveis. Se o consentimento ou chave falhar, histórico e compositor cifrados ficam ocultos, sem retorno automático ao chat comum. A gravação é cancelada ao sair ou ocultar a aba. O canal não ganha auditoria, sigilo futuro, denúncia específica ou proteção contra scripts maliciosos. O teste HTTP cobre roteamento e separação dos transportes, não renderização ou gravação real; a interface ainda precisa de validação em navegador.

### Ações individuais no canal cifrado

Responder inclui apenas sender e id da mensagem original dentro do conteúdo cifrado. O cliente resolve a referência exclusivamente no histórico do par atual; se não estiver disponível, exibe aviso. Copiar texto exige ação explícita. Apagar para mim substitui o envelope por um marcador local mínimo até a expiração, impedindo que entregas repetidas restaurem a mensagem; não revoga o envio nem apaga outros dispositivos. Limpar todo o histórico também remove marcadores. Denunciar mensagem recebida utiliza o painel de denúncias privadas já existente: motivo, descrição opcional e cópia decifrada somente com autorização explícita e confirmação adicional. O servidor associa a denúncia ao outro participante, mas não autentica a origem do conteúdo voluntário. Não envia chaves privadas, envelope ou histórico completo. O anexo deixa de estar protegido pelo canal cifrado e segue as regras de retenção provisórias da moderação. O teste HTTP cobre autorização e ausência de evidência sem consentimento, não a interação no navegador nem o IndexedDB. A segurança continua experimental, sem auditoria ou sigilo futuro. Encaminhamento cifrado não incluído.

### Notificações e preferência de abertura

GET /api/conversations/sealed-inbox retorna exclusivamente contagens de envelopes pendentes da sessão autenticada; sessões sem chaves retornam zero, e sessões de outra pessoa ou outro dispositivo não recebem contagens do destinatário. A consulta remove entregas expiradas/revogadas/bloqueadas pela manutenção da fila. A lista mostra contadores independentes nos links Comum e Cifrado, total combinado na aba e na entrada Mensagens, e indica indisponibilidade de cada consulta. O aviso sonoro opcional usa os dois contadores (sem prévia do conteúdo) durante consulta em aba visível; não há notificações push, leitura humana ou garantia de aviso a cada mensagem. Preferência local por conta e navegador determina o clique na linha da conversa, mantendo links explícitos para ambos os modos. Se o cifrado estiver indisponível, a rota cifrada permanece selecionada e não abre o chat comum automaticamente. Preferência não significa exigência de criptografia para todas as mensagens, nem é sincronizada. Testes HTTP cobrem contagens por sessão e ACK, além da revogação nos testes da fila. Ainda não houve validação visual ou auditagem criptográfica.

### Validação em navegador e roteiro de teste local

A CI executa os testes Node e um teste de ponta a ponta Chromium via Playwright, usando banco temporário e três contas fictícias isoladas. O fluxo cobre cadastro, nome, anúncio, aprovação, solicitação/aceite, entrega comum, geração e conferência de chaves, consentimento mútuo, entrega cifrada, recibo, reabertura do histórico e verificação de largura móvel. Em falha, a CI tenta anexar capturas de diagnóstico com dados fictícios.

Para executar manualmente, com Node 22.13+:
```sh
npm install
npm test
npx playwright install chromium
npm run test:browser
```

Em Linux pode ser necessário instalar dependências de sistema do Chromium com `npx playwright install --with-deps chromium`. Os testes não substituem auditoria ou validação física de microfone/câmera. Para experimentar o site, use duas janelas com perfis independentes e uma conta moderadora separada; crie um anúncio de amizade, aprove-o conforme a seção Moderação local e aceite a solicitação. O navegador deve usar localhost para as APIs criptográficas e de microfone. Não use dados reais. A base é um protótipo de teste local: as categorias adultas continuam desativadas e a implantação pública não está autorizada por este roteiro.

## PostgreSQL + Redis (modo nativo)

O servidor pode selecionar PostgreSQL com LL_DATABASE=postgres, DATABASE_URL e REDIS_URL no ambiente privado. Consulte [o guia de integração](docs/POSTGRES-REDIS.md). SQLite continua como padrão de testes; não há migração automática nem fallback silencioso. A instalação no aaPanel não exige Docker.
