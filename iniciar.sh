#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
# Runtime exclusivo criado pelo bootstrap de VPS; nao interfere no aaPanel.
if [[ "$(pwd -P)" == /opt/livrelocal && -x /opt/livrelocal-node/bin/node ]]; then
  export PATH="/opt/livrelocal-node/bin:$PATH"
fi
umask 077
if [[ "$(id -u)" == 0 ]]; then
  echo "Execute o LivreLocal como usuario sem privilegios." >&2
  exit 1
fi
export HOST=127.0.0.1
export LL_DEFAULT_PORT=3080
export NODE_ENV=production
exec node --env-file-if-exists=.env server/index.mjs
