#!/usr/bin/env bash
# Comandos nativos. Use aaPanel ou systemd para gerenciar o processo.
set -euo pipefail
cd -- "$(dirname -- "$0")"
# Runtime exclusivo criado pelo bootstrap de VPS; nao interfere no aaPanel.
if [[ "$(pwd -P)" == /opt/livrelocal && -x /opt/livrelocal-node/bin/node ]]; then
  export PATH="/opt/livrelocal-node/bin:$PATH"
fi
umask 077
if [[ "$(id -u)" == 0 ]]; then
  echo "Use o mesmo usuario sem privilegios que executa o projeto." >&2
  exit 1
fi
case "${1:-}" in
  chave) node --env-file-if-exists=.env server/setup-key-cli.mjs ;;
  moderador)
    if [[ $# -ne 3 ]] || [[ "$2" != grant && "$2" != revoke ]]; then
      echo "Uso: bash gerenciar.sh moderador grant|revoke UUID_DA_CONTA"
      exit 1
    fi
    node --env-file-if-exists=.env server/moderator-cli.mjs "$2" "$3"
    ;;
  seguranca) node --env-file-if-exists=.env server/security-check.mjs ;;
  backup)
    if [[ $# -ne 2 ]]; then echo "Uso: bash gerenciar.sh backup DIRETORIO_PRIVADO" >&2; exit 1; fi
    node --env-file-if-exists=.env server/backup-cli.mjs "$2"
    ;;
  status)
    node --env-file-if-exists=.env --input-type=module -e "const base='http://127.0.0.1:'+(process.env.PORT||3080);try{const r=await fetch(base+'/api/health',{signal:AbortSignal.timeout(3000)});if(!r.ok)throw Error('HTTP '+r.status);const d=await r.json();if(d.status!=='ok'||d.mode!=='prototype'||d.database!=='postgres'||d.redis!==true)throw Error('Servico inesperado');console.log('LivreLocal respondeu em '+base);}catch(e){console.error('Servico indisponivel: '+e.message);process.exitCode=1;}"
    ;;
  *)
    echo "Uso: bash gerenciar.sh chave|moderador|status|backup|seguranca"
    echo "Inicie, pare ou reinicie o processo pelo aaPanel ou systemd (ou Ctrl+C no terminal)."
    exit 1 ;;
esac
