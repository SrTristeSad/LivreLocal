#!/usr/bin/env bash
# Instalação nativa privada: Node.js e SQLite, sem Docker.
set -euo pipefail
cd -- "$(dirname -- "$0")"
umask 077
if [[ $# -gt 1 ]] || [[ $# -eq 1 && "$1" != "--prepare-only" ]]; then
  echo "Uso: bash instalar.sh [--prepare-only]" >&2
  exit 1
fi
if [[ "$(id -u)" == 0 ]]; then
  echo "Execute como usuario dedicado sem privilegios (por exemplo, o usuario do projeto aaPanel), nao como root." >&2
  exit 1
fi
if ! command -v node >/dev/null || ! command -v npm >/dev/null; then
  echo "Instale Node.js 22.13 ou superior e npm pelo aaPanel ou pelo sistema." >&2
  exit 1
fi
if ! node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)"; then
  echo "Node.js 22.13 ou superior necessario." >&2
  exit 1
fi
mkdir -p data
chmod 700 data
npm install --omit=dev --no-audit --no-fund
node --input-type=module -e "import sharp from 'sharp';import {DatabaseSync} from 'node:sqlite';const db=new DatabaseSync(':memory:');db.close();console.log('SQLite e Sharp disponiveis.')"
echo "Dependencias preparadas."
echo "No aaPanel, use o comando npm run start:server e configure a porta 3080."
echo "Com o servidor iniciado, consulte a chave: bash gerenciar.sh chave"
if [[ $# -eq 1 ]]; then exit 0; fi
echo "Iniciando em primeiro plano. Para manter o processo ativo, use o gerenciador Node.js do aaPanel."
exec bash iniciar.sh
