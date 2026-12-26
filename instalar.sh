#!/usr/bin/env bash
# Instalação nativa privada: Node.js, PostgreSQL e Redis, sem Docker.
set -euo pipefail
cd -- "$(dirname -- "$0")"
# Runtime exclusivo criado pelo bootstrap de VPS; nao interfere no aaPanel.
if [[ "$(pwd -P)" == /opt/livrelocal && -x /opt/livrelocal-node/bin/node ]]; then
  export PATH="/opt/livrelocal-node/bin:$PATH"
fi
umask 077
mode=aapanel
prepare=false
check_platform=false
node_compatible() {
  command -v node >/dev/null && command -v npm >/dev/null &&
    node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)"
}
load_platform() {
  local ID=linux PRETTY_NAME=Linux
  if [[ -r /etc/os-release ]]; then
    # Metadados do sistema operacional, nao o .env do projeto.
    . /etc/os-release
  fi
  distro_id="$ID"
  distro_name="${PRETTY_NAME:-$ID}"
}
check_mode() {
  if [[ "$mode" == aapanel ]]; then return 0; fi
  case "$distro_id" in
    debian|ubuntu)
      if [[ "$mode" == vps || "$mode" == "$distro_id" ]]; then return 0; fi
      echo "Modo --$mode nao corresponde ao sistema $distro_name." >&2 ;;
    *) echo "Instalacao direta suportada somente em Debian e Ubuntu Server. Use --aapanel se houver painel." >&2 ;;
  esac
  return 1
}
platform_info() {
  echo "Sistema: $distro_name ($(uname -m))"
  if command -v apt-get >/dev/null; then echo "Gerenciador de pacotes: apt"; fi
  if [[ -d /run/systemd/system ]] && command -v systemctl >/dev/null; then
    echo "Gerenciador de servicos: systemd"
  else
    echo "systemd nao esta ativo neste ambiente; aaPanel pode gerenciar o processo."
  fi
  echo "Modo: $mode"
  check_mode || return 1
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
    --debian) mode=debian ;;
    --ubuntu) mode=ubuntu ;;
    --vps) mode=vps ;; # Alias anterior com deteccao automatica.
    --prepare-only) prepare=true ;;
    --check-platform) check_platform=true ;;
    *) echo "Uso: bash instalar.sh [--debian|--ubuntu|--aapanel|--vps] [--prepare-only] [--check-platform]" >&2; exit 1 ;;
  esac
done
load_platform
if [[ "$check_platform" == true ]]; then
  platform_info
  exit $?
fi
check_mode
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
  echo "Para iniciar automaticamente na VPS, siga docs/INSTALACAO-VPS.md (systemd)."
fi
echo "Com o servidor iniciado, consulte a chave: bash gerenciar.sh chave"
if [[ "$prepare" == true ]]; then exit 0; fi
echo "Iniciando em primeiro plano. Para manter o processo ativo, use aaPanel ou systemd, nunca ambos."
exec bash iniciar.sh
