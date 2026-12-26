#!/usr/bin/env bash
# Instalação nativa privada: Node.js, PostgreSQL e Redis, sem Docker.
set -euo pipefail
cd -- "$(dirname -- "$0")"
umask 077
mode=aapanel
prepare=false
check_platform=false
node_compatible() {
  command -v node >/dev/null && command -v npm >/dev/null &&
    node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)"
}
platform_info() {
  local ID=linux PRETTY_NAME=Linux
  if [[ -r /etc/os-release ]]; then
    # Metadados do sistema operacional, nao o .env do projeto.
    . /etc/os-release
  fi
  echo "Sistema: ${PRETTY_NAME:-$ID} ($(uname -m))"
  local manager
  for manager in apt-get dnf yum apk zypper pacman; do
    if command -v "$manager" >/dev/null; then
      echo "Gerenciador de pacotes: $manager"
      break
    fi
  done
  if [[ -d /run/systemd/system ]] && command -v systemctl >/dev/null; then
    echo "Gerenciador de servicos: systemd"
  elif [[ -d /run/openrc ]] && command -v rc-service >/dev/null; then
    echo "Gerenciador de servicos: OpenRC"
  else
    echo "Gerenciador de servicos: use o supervisor local ou o modo terminal"
  fi
  if node_compatible; then
    echo "Node.js $(node -v) e npm disponiveis."
  else
    echo "Instale Node.js 22.13+ e npm compativeis com sua arquitetura e libc." >&2
    return 1
  fi
}
for arg in "$@"; do
  case "$arg" in
    --aapanel) mode=aapanel ;;
    --vps) mode=vps ;;
    --prepare-only) prepare=true ;;
    --check-platform) check_platform=true ;;
    *) echo "Uso: bash instalar.sh [--aapanel|--vps] [--prepare-only] [--check-platform]" >&2; exit 1 ;;
  esac
done
if [[ "$check_platform" == true ]]; then
  platform_info
  exit $?
fi
if [[ "$(id -u)" == 0 ]]; then
  echo "Execute como usuario dedicado sem privilegios (por exemplo, o usuario do projeto aaPanel), nao como root." >&2
  exit 1
fi
if ! command -v node >/dev/null || ! command -v npm >/dev/null; then
  echo "Instale Node.js 22.13 ou superior e npm pelo aaPanel ou pelo sistema." >&2
  exit 1
fi
if ! node_compatible; then
  echo "Node.js 22.13 ou superior necessario." >&2
  exit 1
fi
# O arquivo .env é interpretado pelo Node, nunca executado como código shell.
if ! node --env-file-if-exists=.env --input-type=module -e "import {requireServices} from './server/runtime-config.mjs';try{requireServices()}catch(e){console.error(e.message);process.exitCode=1}"; then
  echo "Configure as variaveis no ambiente ou em .env privado (veja .env.example)." >&2
  exit 1
fi
mkdir -p data
chmod 700 data
npm install --omit=dev --no-audit --no-fund
if ! node --input-type=module -e "import sharp from 'sharp';import pg from 'pg';import Redis from 'ioredis';console.log('Dependencias disponiveis.')"; then
  echo "Confira dependencias nativas para a arquitetura/libc desta VPS (especialmente sharp)." >&2
  exit 1
fi
npm run services:check
echo "Dependencias preparadas."
if [[ "$mode" == aapanel ]]; then
  echo "No aaPanel, use npm run start:server com a porta configurada (padrao 3080)."
else
  echo "Para iniciar automaticamente na VPS, siga docs/INSTALACAO-VPS.md (systemd, OpenRC ou outro supervisor)."
fi
echo "Com o servidor iniciado, consulte a chave: bash gerenciar.sh chave"
if [[ "$prepare" == true ]]; then exit 0; fi
echo "Iniciando em primeiro plano. Para manter o processo ativo, use apenas um supervisor (aaPanel, systemd, OpenRC ou outro)."
exec bash iniciar.sh
