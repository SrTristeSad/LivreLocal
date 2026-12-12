#!/usr/bin/env bash
# Comandos nativos. O ciclo de vida do processo e gerenciado pelo aaPanel.
set -euo pipefail
cd -- "$(dirname -- "$0")"
umask 077
if [[ "$(id -u)" == 0 ]]; then
  echo "Use o mesmo usuario sem privilegios que executa o projeto." >&2
  exit 1
fi
case "${1:-}" in
  chave) node server/setup-key-cli.mjs ;;
  moderador)
    if [[ $# -ne 3 ]] || [[ "$2" != grant && "$2" != revoke ]]; then
      echo "Uso: bash gerenciar.sh moderador grant|revoke UUID_DA_CONTA"
      exit 1
    fi
    node server/moderator-cli.mjs "$2" "$3"
    ;;
  seguranca) node server/security-check.mjs ;;
  backup)
    if [[ $# -ne 2 ]]; then echo "Uso: bash gerenciar.sh backup DIRETORIO_PRIVADO" >&2; exit 1; fi
    node server/backup-cli.mjs "$2"
    ;;
  status)
    PORT="${PORT:-3080}" node --input-type=module -e "const base='http://127.0.0.1:'+process.env.PORT;try{const r=await fetch(base+'/api/health',{signal:AbortSignal.timeout(3000)});if(!r.ok)throw Error('HTTP '+r.status);const d=await r.json();if(d.status!=='ok'||d.mode!=='prototype'||d.database!=='postgres'||d.redis!==true)throw Error('Servico inesperado');console.log('LivreLocal respondeu em '+base);}catch(e){console.error('Servico indisponivel: '+e.message);process.exitCode=1;}"
    ;;
  *)
    echo "Uso: bash gerenciar.sh chave|moderador|status|backup|seguranca"
    echo "Inicie, pare ou reinicie o processo pelo aaPanel (ou Ctrl+C no terminal)."
    exit 1 ;;
esac
