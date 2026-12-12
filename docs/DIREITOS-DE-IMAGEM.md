# Política de direitos de imagem — versão 2026-12-11

A política exibida ao usuário está em shared/image-policy.mjs e acessível pelo rodapé. Este texto e o procedimento são uma proposta de regras para homologação, não parecer jurídico ou garantia de ausência de responsabilidade.

## Regras de publicação e envio

Exija direitos sobre a fotografia e autorização das pessoas identificáveis para o uso específico. Proíba falsidade de identidade, fotos de menores, nudez, conteúdo sexual, exposição íntima sem consentimento, montagens íntimas, perseguição e compartilhamento indevido. Não considere imagem pública na internet como licença automática. O remetente responde por suas declarações; isso não exclui deveres da plataforma.

Nos anúncios com foto, o servidor exige a versão da declaração e registra versão e instante da submissão no PostgreSQL. Fotos preexistentes não recebem aceite retroativo; revise-as antes do lançamento. Todos os anúncios continuam sujeitos a moderação. No chat comum o servidor exige a versão no envio de fotos; não mantém histórico permanente da declaração nem da mensagem. No canal cifrado o cliente apresenta a confirmação antes de cifrar a foto; o servidor não pode confirmar o tipo de conteúdo nem fiscalizar clientes modificados. Não implemente inspeção oculta de conversas.

## Recebimento de notificação

O rodapé contém Solicitar retirada; cartões com foto incluem link direto preenchido com o ID do anúncio. Não é exigida conta para enviar o formulário (a autenticação externa do beta privado continua restringindo o acesso ao ambiente). Receba contato, referência específica, relação declarada com a imagem, motivo, descrição e declaração de boa-fé. Entregue protocolo. Não solicite documento ou foto íntima no formulário inicial. O e-mail não é verificado automaticamente; confirme a legitimidade por canal seguro antes de decisões sensíveis. Há limitação de requisições e fila prioritária para intimidade e menores.

## Procedimento da equipe

1. Consulte Direitos de imagem na moderação regularmente; estabeleça responsável, plantão, prazo interno proporcional ao risco e canal de retorno antes do lançamento. Não trate protocolo como prova.
2. Identifique o material, confirme legitimidade quando necessário e avalie risco/urgência. Conteúdo íntimo não autorizado, exploração de menores ou risco imediato exigem tratamento diligente e prioritário. Não espere ordem judicial indiscriminadamente. Não peça reenvio de material ilegal ou íntimo.
3. Para anúncio identificado, Retirar anúncio e foto muda o estado para rejeitado, apaga a foto publicada e registra decisão e data na mesma transação. O conteúdo deixa de ser servido inclusive ao anunciante. Evidências de denúncias anteriores e backups podem conservar cópias restritas conforme finalidade e base legal; não as exponha. Para conteúdo privado ou referência não localizada, investigue e use as medidas disponíveis (bloqueio, denúncia privada, medidas legais e contato). Não prometa apagar cópias já entregues ou descriptografar conteúdo.
4. Informe ao titular o resultado por canal seguro e ao responsável pela publicação os motivos da restrição, sem revelar dados do denunciante indevidamente. Providencie contestação e análise independente, salvo impedimento legal. O sistema atual registra decisão, mas contato, contestação, verificação de identidade e escalonamento são manuais. Não arquive um pedido urgente sem efetiva providência.
5. Defina retenção mínima necessária para dados de contato, justificativas, decisões e evidências, com exceções legais documentadas e eliminação segura. Não reutilize esses dados para marketing. Ainda não há expurgo automático dos pedidos nem ferramenta de recurso.

## Base legal para revisão

- Código Civil (Lei 10.406/2002), arts. 20 e 21: imagem e privacidade — https://www.planalto.gov.br/ccivil_03/leis/2002/l10406compilada.htm
- Marco Civil (Lei 12.965/2014), arts. 19 a 21 e interpretação do STF (Tema 987, decisão de junho de 2025 e embargos concluídos em 17/06/2026) — https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2014/lei/l12965.htm ; https://portal.stf.jus.br/jurisprudenciaRepercussao/verAndamentoProcesso.asp?incidente=5160549&numeroTema=987
- LGPD (Lei 13.709/2018), arts. 6, 16, 18: necessidade, retenção e direitos — https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm

Antes de abrir o serviço, um advogado brasileiro deve revisar os termos, política de privacidade, identificação do responsável, canal de contato externo acessível inclusive a não usuários, regras de notificação/contestação, proteção de crianças e adolescentes e retenção. O formulário em homologação não resolve sozinho todas as obrigações; não é cláusula de isenção de responsabilidade.
