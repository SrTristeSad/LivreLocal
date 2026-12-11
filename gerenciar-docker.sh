#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
case "${1:-}" in
  iniciar) docker compose up -d --wait --wait-timeout 120 ;;
  parar) docker compose stop ;;
  reiniciar) docker compose restart; docker compose up -d --wait --wait-timeout 120 ;;
  status) docker compose ps ;;
  logs) docker compose logs --tail=100 -f app ;;
  chave) docker compose exec -T app node server/setup-key-cli.mjs ;;
  moderador)
    if [[ $# -ne 3 ]] || [[ "$2" != grant && "$2" != revoke ]]; then
      echo "Uso: bash gerenciar-docker.sh moderador grant|revoke UUID_DA_CONTA"
      exit 1
    fi
    docker compose exec -T app node server/moderator-cli.mjs "$2" "$3"
    ;;
  *)
    echo "Uso: bash gerenciar-docker.sh iniciar|parar|reiniciar|status|logs|chave|moderador"
    exit 1 ;;
esac
