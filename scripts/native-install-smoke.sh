#!/usr/bin/env bash
# Apenas para CI: use PostgreSQL e Redis descartaveis.
set -euo pipefail
mode="${1:?modo de teste obrigatorio}"
[[ "$mode" == vps || "$mode" == aapanel || "$mode" == debian || "$mode" == ubuntu ]]
[[ "${LL_TEST_NATIVE_DISPOSABLE:-}" == 1 ]] || { echo "Use somente bancos descartaveis de CI." >&2; exit 1; }
export PORT=3080
if [[ "$mode" != aapanel ]]; then export PORT=3081; fi
export LL_INSTALL_KEY_PATH="$RUNNER_TEMP/ll-native-smoke/postgres.install-key"
mkdir -p "$(dirname "$LL_INSTALL_KEY_PATH")"
export TEST_PORT="$PORT"
if [[ "$mode" != aapanel ]]; then
  umask 077
  printf 'DATABASE_URL=%s\nREDIS_URL=%s\nPORT=%s\nLL_INSTALL_KEY_PATH=%s\n' "$DATABASE_URL" "$REDIS_URL" "$PORT" "$LL_INSTALL_KEY_PATH" > .env
  unset DATABASE_URL REDIS_URL PORT LL_INSTALL_KEY_PATH
fi
bash instalar.sh "--$mode" --check-platform
if [[ "$mode" != aapanel ]]; then bash instalar.sh --vps --check-platform; fi
bash instalar.sh "--$mode" --prepare-only
start() {
  bash iniciar.sh >"$RUNNER_TEMP/ll-native.log" 2>&1 &
  pid=$!
  for n in $(seq 1 40); do
    if bash gerenciar.sh status >/dev/null 2>&1; then return; fi
    if ! kill -0 "$pid" 2>/dev/null; then cat "$RUNNER_TEMP/ll-native.log"; return 1; fi
    sleep 0.5
  done
  cat "$RUNNER_TEMP/ll-native.log"
  return 1
}
trap 'if [[ -n "${pid:-}" ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" || true; fi' EXIT
start
export TEST_SETUP_KEY="$(bash gerenciar.sh chave 2>/dev/null)"
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
const base='http://127.0.0.1:'+process.env.TEST_PORT;
const r=await fetch(base+'/api/install',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({key:process.env.TEST_SETUP_KEY.trim().split('\n').at(-1),name:'Native Admin',email:'native@example.test',password:'native-test-password'})});
assert.equal(r.status,201);
JS
unset TEST_SETUP_KEY
kill "$pid"
wait "$pid"
pid=
start
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
const base='http://127.0.0.1:'+process.env.TEST_PORT;
const r=await fetch(base+'/api/auth/login',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({email:'native@example.test',password:'native-test-password'})});
assert.equal(r.status,200);
assert.equal((await r.json()).moderator,true);
assert.equal((await fetch(base+'/api/install').then(r=>r.json())).required,false);
JS
