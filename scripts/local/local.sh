#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
source "$ROOT/scripts/e2e/services.sh"
source "$ROOT/scripts/e2e/harness.sh"
source "$ROOT/scripts/e2e/stack-env.sh"

STATE="${LOCAL_STATE_DIR:-$ROOT/.e2e/local}"
DATABASE=avazal_local
PG_PORT="${LOCAL_PG_PORT:-5450}"
WEB_HOST=127.0.0.1
WEB_PORT="${LOCAL_WEB_PORT:-3050}"
SERVER_PORT="${LOCAL_SERVER_PORT:-3051}"
GMAIL_PORT="${LOCAL_GMAIL_PORT:-3052}"
GMAIL_CONTROL_PORT="${LOCAL_GMAIL_CONTROL_PORT:-3053}"
GITHUB_PORT="${LOCAL_GITHUB_PORT:-3056}"
PROCESSES=(web server github gmail)
ADMIN_URL="postgres://postgres:postgres@127.0.0.1:$PG_PORT/postgres"
DB_URL="postgres://postgres:postgres@127.0.0.1:$PG_PORT/$DATABASE"
export PGOPTIONS="-c client_min_messages=warning"

alive() { [ -f "$STATE/$1.pid" ] && kill -0 "$(cat "$STATE/$1.pid")" 2>/dev/null; }

tree() {
  local child
  echo "$1"
  for child in $(pgrep -P "$1" 2>/dev/null); do tree "$child"; done
}

stop_processes() {
  local name pids=()
  for name in "$@"; do
    if alive "$name"; then pids+=($(tree "$(cat "$STATE/$name.pid")")); fi
    rm -f "$STATE/$name.pid"
  done
  [ ${#pids[@]} -gt 0 ] || return 0
  kill -TERM "${pids[@]}" 2>/dev/null || true
  sleep 1
  kill -KILL "${pids[@]}" 2>/dev/null || true
}

pg_up() {
  local bin
  bin="$(postgres_bin)"
  [ -n "$bin" ] || { echo "install Postgres (brew install postgresql@18)" >&2; exit 1; }
  if [ ! -f "$STATE/pgdata/PG_VERSION" ]; then
    mkdir -p "$STATE/pgdata"
    LC_ALL=C "$bin/initdb" -D "$STATE/pgdata" -U postgres --auth=trust -E UTF8 >"$STATE/initdb.log" 2>&1
  fi
  if ! postgres_ready "$ADMIN_URL"; then
    LC_ALL=C "$bin/pg_ctl" -D "$STATE/pgdata" -l "$STATE/postgres.log" -w -t 60 \
      -o "-p $PG_PORT -k $STATE -c listen_addresses=127.0.0.1" start >/dev/null
  fi
  if [ -z "$(psql "$ADMIN_URL" -qAtc "SELECT 1 FROM pg_database WHERE datname = '$DATABASE'")" ]; then
    psql "$ADMIN_URL" -qc "CREATE DATABASE $DATABASE"
  fi
}

pg_down() {
  local bin
  bin="$(postgres_bin)"
  [ -f "$STATE/pgdata/postmaster.pid" ] && "$bin/pg_ctl" -D "$STATE/pgdata" -m fast stop >/dev/null 2>&1 || true
}

secrets_up() {
  local name
  umask 077
  for name in master.key auth.secret; do
    [ -s "$STATE/$name" ] || openssl rand -hex 32 >"$STATE/$name"
  done
}

env_up() {
  LOCALSTACK_URL=""
  stack_env
  stack_ledger_env
  stack_github_env "$STATE"
  unset AWS_ENDPOINT_URL_KMS AWS_ENDPOINT_URL_SQS AWS_ENDPOINT_URL_S3
  unset AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY
  export QUEUE_BACKEND=postgres
  export MAIL_QUEUE_URL=avazal-sync.fifo AI_QUEUE_URL=avazal-ai
  export AI_BACKFILL_QUEUE_URL=avazal-ai-backfill OUTBOX_QUEUE_URL=avazal-outbox
  export BLOB_BACKEND=fs BLOB_DIR="$STATE/blobs" DATA_KMS_KEY_ID=local
  export BETTER_AUTH_SECRET="$(cat "$STATE/auth.secret")"
  export LOCAL_DATA_MASTER_KEY="$(cat "$STATE/master.key")"
  export VITE_LOCAL_SIGN_IN=true
  export MAIL_LOCAL_SCHEDULES=true
}

spawn() { "start_$1" "$STATE"; echo $! >"$STATE/$1.pid"; }
start_gmail() { start_gmail_fake "$@"; }
start_github() { start_github_fake "$@"; }

banner() {
  echo "avazal local ready"
  echo "  open    http://$WEB_HOST:$WEB_PORT/w/chat   (type any username)"
  echo "  server  http://127.0.0.1:$SERVER_PORT"
  echo "  blobs   $STATE/blobs"
  echo "  data    $STATE   logs $STATE/*.log"
}

cmd_up() {
  mkdir -p "$STATE"
  cd "$ROOT"
  if alive server && alive web; then banner; return; fi
  stop_processes web server github gmail
  secrets_up
  pg_up
  env_up
  bun run db:migrate >"$STATE/migrate.log" 2>&1 || { tail -40 "$STATE/migrate.log" >&2; exit 1; }
  bun --cwd packages/ledger db:migrate >>"$STATE/migrate.log" 2>&1 || { tail -40 "$STATE/migrate.log" >&2; exit 1; }
  spawn gmail; spawn github
  wait_gmail_fake; wait_github_fake
  spawn server; wait_server 180; wait_ledger_api
  spawn web; wait_web
  banner
}

cmd_down() {
  stop_processes "${PROCESSES[@]}"
  pg_down
  echo "avazal local stopped (data kept in $STATE)"
}

cmd_status() {
  local name
  for name in "${PROCESSES[@]}"; do
    if alive "$name"; then printf '  %-7s running pid %s\n' "$name" "$(cat "$STATE/$name.pid")"
    else printf '  %-7s stopped\n' "$name"; fi
  done
  postgres_ready "$ADMIN_URL" && echo "  db      $DB_URL" || echo "  db      stopped"
}

trap '' HUP
case "${1:-}" in
  up) cmd_up ;;
  down) cmd_down ;;
  status) cmd_status ;;
  *) echo "usage: local.sh up|down|status" >&2; exit 1 ;;
esac
