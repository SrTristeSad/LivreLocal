#!/usr/bin/env bash
# Instalacao NOVA em Debian/Ubuntu: nao atualiza nem reinstala uma instancia existente.
set -euo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin:/usr/local/bin
source_dir="$(cd -- "$(dirname -- "$0")" && pwd -P)"
mode=vps
action=plan
fail() { echo "LivreLocal: $*" >&2; exit 1; }
usage() {
  echo "Uso: bash instalar-vps.sh [--debian|--ubuntu|--vps] [--plan|--install]"
  echo "--plan apenas mostra o plano; --install prepara uma NOVA instalacao privada."
}
for arg in "$@"; do
  case "$arg" in
    --debian|--ubuntu|--vps) mode="${arg#--}" ;;
    --plan) action=plan ;;
    --install) action=install ;;
    --help|-h) usage; exit 0 ;;
    *) usage >&2; exit 1 ;;
  esac
done
# Metadados do sistema, nunca o .env.
ID=unknown
[[ -r /etc/os-release ]] && . /etc/os-release
case "$ID" in debian|ubuntu) ;; *) fail "Instalacao direta exclusiva de Debian e Ubuntu Server." ;; esac
[[ "$mode" == vps || "$mode" == "$ID" ]] || fail "Modo --$mode nao corresponde a $ID."
case "$(uname -m)" in
  x86_64) arch=x64 ;;
  aarch64|arm64) arch=arm64 ;;
  *) fail "Bootstrap automatico disponivel para x64 e arm64." ;;
esac
if [[ "$action" == plan ]]; then
  printf '%s\n' "LivreLocal | $ID | $arch | plano (sem alteracoes)" \
    "1. Verificar conflitos com aaPanel, instalacao anterior e portas locais 3080/6380." \
    "2. Instalar somente pacotes APT ausentes e, se necessario, Node.js 22 privado." \
    "3. Criar conta sem privilegios, banco PostgreSQL dedicado e Redis local autenticado." \
    "4. Copiar revisao Git, preparar dependencias e iniciar pelo systemd." \
    "5. Concluir a primeira conta pelo assistente privado /install via SSH."
  exit 0
fi
[[ "$(id -u)" == 0 ]] || fail "Use sudo somente para --install."
[[ -d /run/systemd/system ]] && command -v systemctl >/dev/null || fail "systemd ativo e obrigatorio."
[[ ! -e /www/server/panel && ! -e /www/server/panel/BTPanel ]] || fail "aaPanel detectado: use o guia do painel."
app=/opt/livrelocal
runtime=/opt/livrelocal-node
redis_config=/etc/livrelocal-redis
unit=/etc/systemd/system/livrelocal.service
redis_unit=/etc/systemd/system/livrelocal-redis.service
dropin=/etc/systemd/system/livrelocal.service.d
# Recusar colisao, inclusive links simbolicos; nunca apagar ou reutilizar estes caminhos automaticamente.
for target in "$app" "$runtime" "$redis_config" "$unit" "$redis_unit" "$dropin" /var/lib/livrelocal /var/lib/livrelocal-redis; do
  [[ ! -e "$target" && ! -L "$target" ]] || fail "Ja existe $target. Use o guia manual e preserve os dados."
done
if getent passwd livrelocal >/dev/null || getent group livrelocal >/dev/null; then
  fail "Conta ou grupo livrelocal ja existente. Use o guia manual."
fi
command -v git >/dev/null || fail "Instale git e clone o repositorio antes de executar."
git -C "$source_dir" rev-parse --verify HEAD >/dev/null || fail "Execute a partir do clone Git do projeto."
for name in livrelocal.service livrelocal-redis.service; do
  if systemctl cat "$name" >/dev/null 2>&1; then fail "Servico $name ja existente."; fi
done
check_ports() {
  local port
  for port in 3080 6380; do
    [[ -z "$(ss -H -ltn "sport = :$port")" ]] || fail "Porta $port ocupada; nenhuma substituicao automatica."
  done
}
if command -v ss >/dev/null; then check_ports; fi
packages=(ca-certificates curl xz-utils openssl iproute2 postgresql postgresql-client redis-server redis-tools)
missing=()
pg_was_installed=false
if command -v postgres >/dev/null || systemctl cat postgresql.service >/dev/null 2>&1; then pg_was_installed=true; fi
for pkg in "${packages[@]}"; do
  if [[ "$(dpkg-query -W -f='${Status}' "$pkg" 2>/dev/null || true)" == "install ok installed" ]]; then
    [[ "$pkg" != postgresql ]] || pg_was_installed=true
  else
    missing+=("$pkg")
  fi
done
if (( ${#missing[@]} )); then
  apt-get update
  DEBIAN_FRONTEND=noninteractive apt-get install -y --no-upgrade -- "${missing[@]}"
fi
check_ports
if ! pg_isready -h 127.0.0.1 -p 5432 -q; then
  [[ "$pg_was_installed" == false ]] || fail "PostgreSQL existente esta indisponivel na porta 5432; configure-o manualmente."
  systemctl enable --now postgresql.service
  pg_isready -h 127.0.0.1 -p 5432 -q || fail "PostgreSQL indisponivel."
fi
psql_admin() { runuser -u postgres -- env -i HOME=/var/lib/postgresql PATH=/usr/bin:/bin psql -X -v ON_ERROR_STOP=1 -d postgres "$@"; }
# Nenhuma alteracao a roles/bancos existentes.
existing="$(psql_admin -Atqc "SELECT (EXISTS(SELECT 1 FROM pg_roles WHERE rolname='livrelocal') OR EXISTS(SELECT 1 FROM pg_database WHERE datname='livrelocal'))::int;")"
[[ "$existing" == 0 ]] || fail "Role ou banco livrelocal ja existe. Use configuracao manual."
node_ready() {
  command -v node >/dev/null && command -v npm >/dev/null &&
    node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)'
}
tmp="$(mktemp -d /opt/.livrelocal-bootstrap.XXXXXXXX)"
trap 'rm -rf -- "$tmp"' EXIT
if ! node_ready; then
  echo "Obtendo Node.js 22 da distribuicao oficial, sem substituir o Node do sistema."
  url=https://nodejs.org/dist
  curl -fsSL --proto '=https' --tlsv1.2 "$url/latest-v22.x/SHASUMS256.txt" -o "$tmp/SHASUMS256.txt"
  mapfile -t matches < <(awk -v arch="$arch" '$2 ~ ("^node-v22\\.[0-9]+\\.[0-9]+-linux-" arch "\\.tar\\.xz$") && length($1)==64 && $1 ~ /^[a-f0-9]+$/ {print $1 "  " $2}' "$tmp/SHASUMS256.txt")
  [[ "${#matches[@]}" == 1 ]] || fail "Checksum oficial de Node.js ausente ou ambiguo."
  read -r digest archive <<< "${matches[0]}"
  version="${archive%-linux-*}"
  version="${version#node-}"
  curl -fsSL --proto '=https' --tlsv1.2 "$url/$version/$archive" -o "$tmp/$archive"
  (cd "$tmp"; printf '%s  %s\n' "$digest" "$archive" | sha256sum -c -)
  mkdir -m 755 "$tmp/node"
  tar -xJf "$tmp/$archive" --no-same-owner --strip-components=1 -C "$tmp/node"
  mv -- "$tmp/node" "$runtime"
fi
export PATH="$runtime/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
node_ready || fail "Node.js ou npm incompatível."
# A partir deste ponto, falha parcial exige revisao manual. Nao apagar dados na tentativa de desfazer.
useradd --system --user-group --create-home --home-dir /var/lib/livrelocal --shell /bin/false livrelocal
install -d -m 750 "$app"
git -C "$source_dir" archive --format=tar HEAD | tar -xf - --no-same-owner -C "$app"
[[ ! -e "$app/.env" && ! -L "$app/.env" ]] || fail "A revisao contem .env; use uma revisao limpa."
pgpass="$(openssl rand -hex 32)"
redispass="$(openssl rand -hex 32)"
# Credenciais entram por stdin ou arquivo privado, nao por argumentos de processo.
printf "CREATE ROLE livrelocal LOGIN PASSWORD '%s';\nCREATE DATABASE livrelocal OWNER livrelocal;\n" "$pgpass" | psql_admin >/dev/null
install -d -m 750 -o root -g redis "$redis_config"
cat > "$redis_config/redis.conf" <<REDIS
bind 127.0.0.1
protected-mode yes
port 6380
daemonize no
requirepass $redispass
save ""
appendonly no
dir /var/lib/livrelocal-redis
logfile ""
REDIS
chown root:redis "$redis_config/redis.conf"
chmod 640 "$redis_config/redis.conf"
# Escreva a configuracao antes de entregar a propriedade ao usuario da aplicacao.
cat > "$app/.env" <<ENV
DATABASE_URL=postgresql://livrelocal:$pgpass@127.0.0.1:5432/livrelocal
REDIS_URL=redis://:$redispass@127.0.0.1:6380/0
PORT=3080
LL_REDIS_PREFIX=livrelocal:presence:v1
ENV
chmod 600 "$app/.env"
chown -R livrelocal:livrelocal "$app"
chmod 750 "$app"
unset pgpass redispass
# Arquivos de unidades vem da revisao Git inspecionada, nao do diretorio gravavel pela aplicacao.
git -C "$source_dir" show HEAD:deploy/systemd/livrelocal-redis.service > "$tmp/redis.service"
git -C "$source_dir" show HEAD:deploy/systemd/livrelocal.service > "$tmp/app.service"
install -m 644 "$tmp/redis.service" "$redis_unit"
systemctl daemon-reload
systemctl enable --now livrelocal-redis.service
as_app() { runuser -u livrelocal -- env -i HOME=/var/lib/livrelocal PATH="$PATH" "$@"; }
(cd "$app"; as_app bash instalar.sh "--$ID" --prepare-only)
install -m 644 "$tmp/app.service" "$unit"
install -d -m 755 "$dropin"
printf '[Unit]\nRequires=livrelocal-redis.service\nAfter=livrelocal-redis.service\n' > "$dropin/redis.conf"
chmod 644 "$dropin/redis.conf"
systemctl daemon-reload
systemctl enable --now livrelocal.service
for ((attempt=1; attempt<=40; attempt++)); do
  if (cd "$app"; as_app bash gerenciar.sh status >/dev/null 2>&1); then
    echo "LivreLocal instalado. Acesse /install usando o tunel SSH privado."
    echo "Chave: sudo -u livrelocal -H bash /opt/livrelocal/gerenciar.sh chave"
    exit 0
  fi
  sleep 1
done
fail "Servico instalado, mas sem resposta saudavel. Consulte journalctl -u livrelocal.service; nao execute --install novamente."
