#!/usr/bin/env bash
# Instalador local de testes. Nao instala Docker, nao altera firewall.
set -euo pipefail
cd -- "$(dirname -- "$0")"
if ! command -v docker >/dev/null 2>&1; then
  echo "Instale Docker Engine e Docker Compose v2 pelo aaPanel ou pelo sistema."
  exit 1
fi
if ! docker compose version >/dev/null 2>&1; then
  echo "Docker Compose v2 necessario."
  exit 1
fi
if ! docker info >/dev/null 2>&1; then
  echo "Docker indisponivel ou sem permissao. Use um operador autorizado."
  exit 1
fi
if [[ ! -f .env ]]; then
  (umask 077; set -o noclobber; cp .env.example .env) || { echo "Nao foi possivel criar .env."; exit 1; }
fi
docker compose config --quiet
echo "Construindo e iniciando LivreLocal (somente loopback)..."
if ! docker compose up -d --build --wait --wait-timeout 120; then
  docker compose ps
  docker compose logs --tail=50 app
  echo "Instalacao nao confirmada. Revise os erros acima."
  exit 1
fi
docker compose ps
echo "Porta privada publicada:"
docker compose port app 3000
echo "Acesse /install via tunel SSH. Leia docs/INSTALACAO-DOCKER.md."
echo "Para consultar a chave inicial: bash gerenciar-docker.sh chave"
echo "Banco persistente; nao execute docker compose down -v."
