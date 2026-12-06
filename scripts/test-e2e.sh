#!/usr/bin/env bash
set -euo pipefail
umask 077

ROOT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
MISEBAKO_DIR="$ROOT_DIR/misebako"
NOREN_DIR="$ROOT_DIR/noren"

# Prefer Homebrew PostgreSQL 19 if installed alongside an older default PG
if [[ -d "/opt/homebrew/opt/postgresql@19/bin" ]]; then
  export PATH="/opt/homebrew/opt/postgresql@19/bin:$PATH"
fi

for binary in valkey-server valkey-cli node openssl; do
  command -v "$binary" >/dev/null || { echo "Noren E2E requires $binary" >&2; exit 1; }
done

WORK="$(mktemp -d /tmp/noren-e2e.XXXXXXXX)"
free_port() { node -e "const s=require('node:net').createServer(); s.listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})"; }

PG_PORT="$(free_port)"
REDIS_PORT="$(free_port)"
MAIN_PORT="$(free_port)"
NOREN_PORT="$(free_port)"
NOREN_DEV_PORT="$(free_port)"
PG_PASS="$(openssl rand -hex 24)"
REDIS_PASS="$(openssl rand -hex 24)"

MAIN_PID=""
WORKER_PID=""
NOREN_PID=""
NOREN_DEV_PID=""
VALKEY_PID=""
PG_BIN=""
PG_CONTAINER=""
BACKUP_DEV_VARS=""

cleanup() {
  for pid in "$NOREN_DEV_PID" "$NOREN_PID" "$WORKER_PID" "$MAIN_PID" "$VALKEY_PID"; do
    if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
  done
  if [[ -n "$PG_CONTAINER" ]]; then docker rm -f "$PG_CONTAINER" >/dev/null 2>&1 || true; fi
  if [[ -n "$PG_BIN" && -f "$WORK/pg/postmaster.pid" ]]; then "$PG_BIN/pg_ctl" -D "$WORK/pg" -m fast -w stop >/dev/null 2>&1 || true; fi
  rm -f "$NOREN_DIR/dist/server/.dev.vars"
  if [[ -n "$BACKUP_DEV_VARS" && -f "$BACKUP_DEV_VARS" ]]; then
    mv "$BACKUP_DEV_VARS" "$NOREN_DIR/.dev.vars"
  else
    rm -f "$NOREN_DIR/.dev.vars"
  fi
  rm -rf "$WORK"
}
trap cleanup EXIT

if [[ -f "$NOREN_DIR/.dev.vars" ]]; then
  BACKUP_DEV_VARS="$WORK/orig.dev.vars"
  cp "$NOREN_DIR/.dev.vars" "$BACKUP_DEV_VARS"
fi

if initdb --version 2>/dev/null | grep -Eq 'PostgreSQL\) 19\.'; then
  PG_BIN="$(dirname "$(command -v initdb)")"
  printf '%s\n' "$PG_PASS" > "$WORK/pw"
  "$PG_BIN/initdb" --no-locale --encoding=UTF8 -D "$WORK/pg" -U misebako -A scram-sha-256 --pwfile="$WORK/pw" >/dev/null
  "$PG_BIN/pg_ctl" -D "$WORK/pg" -l "$WORK/pg.log" -o "-p $PG_PORT -h 127.0.0.1 -k $WORK" -w start >/dev/null
  PGPASSWORD="$PG_PASS" "$PG_BIN/createdb" -h 127.0.0.1 -p "$PG_PORT" -U misebako misebako_noren_e2e
else
  command -v docker >/dev/null || { echo "Requires PostgreSQL 19 or Docker" >&2; exit 1; }
  PG_CONTAINER="$(POSTGRES_PASSWORD="$PG_PASS" docker run --detach --rm --publish 127.0.0.1::5432 \
    --tmpfs /var/lib/postgresql -e POSTGRES_PASSWORD -e POSTGRES_USER=misebako -e POSTGRES_DB=misebako_noren_e2e postgres:19)"
  for _ in {1..60}; do
    if docker exec "$PG_CONTAINER" pg_isready -h 127.0.0.1 -U misebako -d misebako_noren_e2e >/dev/null 2>&1; then break; fi
    sleep 1
  done
  binding="$(docker port "$PG_CONTAINER" 5432/tcp)"
  PG_PORT="${binding##*:}"
fi

printf 'requirepass %s\n' "$REDIS_PASS" > "$WORK/valkey.conf"
valkey-server "$WORK/valkey.conf" --bind 127.0.0.1 --port "$REDIS_PORT" --dir "$WORK" --appendonly no --save '' >"$WORK/valkey.log" 2>&1 &
VALKEY_PID=$!
for _ in {1..50}; do
  if VALKEYCLI_AUTH="$REDIS_PASS" valkey-cli -p "$REDIS_PORT" ping 2>/dev/null | grep -q PONG; then break; fi
  sleep 0.1
done

export DATABASE_URL="postgresql://misebako:${PG_PASS}@127.0.0.1:${PG_PORT}/misebako_noren_e2e"
export REDIS_URL="redis://:${REDIS_PASS}@127.0.0.1:${REDIS_PORT}"
export REDIS_DB_FULFILLMENT=0 REDIS_DB_MAIL=1 REDIS_DB_CACHE=3 REDIS_DB_EPHEMERAL=4
export PUBLIC_ORIGIN="http://localhost:${MAIN_PORT}"
export BASE_CURRENCY="USD"
export MAIL_KEY="$(openssl rand -base64 32)"
export IDENTITY_KEY="$(openssl rand -base64 32)"
export SESSION_SIGNING_KEY="$(openssl rand -base64 32)"
export TOTP_KEY="$(openssl rand -base64 32)"
export RISK_KEY="$(openssl rand -base64 32)"
export INVENTORY_KEY="$(openssl rand -base64 32)"
export OPAQUE_SERVER_KEY="$(cd "$MISEBAKO_DIR" && node --input-type=module -e "import { ready, server } from '@serenity-kit/opaque'; await ready; process.stdout.write(server.createSetup())")"
export MEDIA_STORAGE="local" MEDIA_LOCAL_DIR="$WORK/media" NEXT_TELEMETRY_DISABLED="1"
mkdir -p "$MEDIA_LOCAL_DIR"

echo "[noren-e2e] Building @misebako/sdk and @misebako/ui..."
(
  umask 022
  pnpm --dir "$ROOT_DIR/sdk" build >/dev/null
  pnpm --dir "$ROOT_DIR/ui" build >/dev/null
)

echo "[noren-e2e] Migrating & seeding isolated database..."
(
  cd "$MISEBAKO_DIR"
  pnpm db:generate >/dev/null
  pnpm db:migrate >/dev/null
  node --import=tsx scripts/ops/session-signer.ts init-local >/dev/null
  node --import=tsx scripts/ops/mail-key.ts init-local >/dev/null
  node --import=tsx scripts/ops/opaque-setup.ts init-local >/dev/null
  node --import=tsx scripts/ops/totp-key.ts init-local >/dev/null
)

mkdir -p "$WORK/noren/tests/e2e"
cp "$NOREN_DIR/tests/e2e/seed.mts" "$NOREN_DIR/tests/e2e/run-noren-e2e.mts" "$WORK/noren/tests/e2e/"
ln -sfn "$MISEBAKO_DIR" "$WORK/misebako"
ln -sfn "$MISEBAKO_DIR/node_modules" "$WORK/node_modules"

export NOREN_E2E_CREDS="$WORK/creds.json"
(cd "$MISEBAKO_DIR" && node --import=tsx "$WORK/noren/tests/e2e/seed.mts")

API_KEY="$(node -e "console.log(JSON.parse(require('fs').readFileSync(process.env.NOREN_E2E_CREDS,'utf8')).resellerStore.apiKey)")"
cat > "$NOREN_DIR/.dev.vars" <<EOF
UPSTREAM_ORIGIN=http://localhost:${MAIN_PORT}
MIS_API_KEY=${API_KEY}
EOF

wait_http() {
  local url="$1" name="$2"
  for _ in {1..90}; do
    if curl -fsS -o /dev/null "$url" 2>/dev/null; then return 0; fi
    sleep 0.5
  done
  echo "[noren-e2e] Timed out waiting for $name ($url)" >&2
  return 1
}

echo "[noren-e2e] Starting Misebako (:${MAIN_PORT}) and worker..."
(cd "$MISEBAKO_DIR" && exec ./node_modules/.bin/next dev --hostname 127.0.0.1 --port "$MAIN_PORT" >"$WORK/main.log" 2>&1) &
MAIN_PID=$!
(cd "$MISEBAKO_DIR" && exec node --import=tsx scripts/workers/worker.ts >"$WORK/worker.log" 2>&1) &
WORKER_PID=$!
wait_http "http://localhost:${MAIN_PORT}/" "Misebako"

echo "[noren-e2e] Smoke-testing Noren Vite dev (:${NOREN_DEV_PORT}) for duplicate @mantine/core dedupe..."
(cd "$NOREN_DIR" && UPSTREAM_ORIGIN="http://localhost:${MAIN_PORT}" MIS_API_KEY="$API_KEY" exec ./node_modules/.bin/vite dev --host 127.0.0.1 --port "$NOREN_DEV_PORT" --strictPort >"$WORK/noren-dev.log" 2>&1) &
NOREN_DEV_PID=$!
if ! wait_http "http://localhost:${NOREN_DEV_PORT}/" "Noren Vite Dev"; then
  tail -n 40 "$WORK/noren-dev.log" >&2 || true
  exit 1
fi
DEV_HTML="$(curl -fsS "http://localhost:${NOREN_DEV_PORT}/")"
if [[ "$DEV_HTML" != *"Noren Digital"* ]]; then
  echo "[noren-e2e] Noren Vite dev did not render store name Noren Digital" >&2
  tail -n 40 "$WORK/noren-dev.log" >&2 || true
  exit 1
fi
echo "[PASS] Noren Vite dev returns HTTP 200 without MantineProvider crash"
kill "$NOREN_DEV_PID" 2>/dev/null || true
wait "$NOREN_DEV_PID" 2>/dev/null || true
NOREN_DEV_PID=""

echo "[noren-e2e] Building Noren Worker bundle and starting Wrangler (:${NOREN_PORT})..."
pnpm --dir "$NOREN_DIR" build >/dev/null
cp "$NOREN_DIR/.dev.vars" "$NOREN_DIR/dist/server/.dev.vars"
(cd "$NOREN_DIR" && exec ./node_modules/.bin/wrangler dev --ip 127.0.0.1 --port "$NOREN_PORT" --config dist/server/wrangler.json >"$WORK/noren.log" 2>&1) &
NOREN_PID=$!
if ! wait_http "http://localhost:${NOREN_PORT}/" "Noren Worker"; then
  echo "--- [noren-e2e] tail noren.log ---" >&2
  tail -n 60 "$WORK/noren.log" >&2 || true
  exit 1
fi

export NOREN_E2E_MAIN_URL="http://localhost:${MAIN_PORT}"
export NOREN_E2E_URL="http://localhost:${NOREN_PORT}"

echo "[noren-e2e] Running Noren full-stack E2E suite..."
if ! (cd "$MISEBAKO_DIR" && node --import=tsx "$WORK/noren/tests/e2e/run-noren-e2e.mts"); then
  echo "--- [noren-e2e] tail noren.log ---" >&2
  tail -n 40 "$WORK/noren.log" >&2 || true
  echo "--- [noren-e2e] tail main.log ---" >&2
  tail -n 40 "$WORK/main.log" >&2 || true
  exit 1
fi
