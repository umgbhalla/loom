#!/usr/bin/env bash
# Local single-machine Avazal: username sign-in, no Google OAuth, no AWS, no Docker.
# Real, persistent, API-compatible infra under .e2e/local: Postgres, MinIO (S3),
# ElasticMQ (SQS), pinned data master key (KMS). Gmail/GitHub are still fakes.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
source "$ROOT/scripts/e2e/services.sh"
source "$ROOT/scripts/e2e/harness.sh"
source "$ROOT/scripts/e2e/stack-env.sh"

STATE="${LOCAL_STATE_DIR:-$ROOT/.e2e/local}"
DATABASE=avazal_local
QUEUE_PREFIX=avazal_local
PG_PORT="${LOCAL_PG_PORT:-5450}"
SQS_PORT="${LOCAL_SQS_PORT:-4576}"
S3_PORT="${LOCAL_S3_PORT:-4577}"
S3_CONSOLE_PORT="${LOCAL_S3_CONSOLE_PORT:-4578}"
ELASTICMQ_VERSION=1.6.11
BUCKET=avazal-attachments
WEB_HOST=127.0.0.1
WEB_PORT="${LOCAL_WEB_PORT:-3050}"
SERVER_PORT="${LOCAL_SERVER_PORT:-3051}"
GMAIL_PORT="${LOCAL_GMAIL_PORT:-3052}"
GMAIL_CONTROL_PORT="${LOCAL_GMAIL_CONTROL_PORT:-3053}"
GITHUB_PORT="${LOCAL_GITHUB_PORT:-3056}"
PROCESSES=(web server github gmail sqs s3)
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

queue_conf() {
  local data="$STATE/sqs"
  mkdir -p "$data"
  cat >"$STATE/elasticmq.conf" <<CONF
include classpath("application.conf")
node-address { protocol = http, host = 127.0.0.1, port = $SQS_PORT, context-path = "" }
rest-sqs { enabled = true, bind-port = $SQS_PORT, bind-hostname = "127.0.0.1", sqs-limits = strict }
rest-stats { enabled = false }
aws { region = us-east-2, accountId = 000000000000 }
messages-storage { enabled = true, uri = "jdbc:h2:$data/messages" }
queues {
$(bun -e '
const r = require(process.argv[1]);
for (const q of r.queues) {
  const fifo = q.fifo ? "fifo = true, " : "";
  console.log(`  "avazal-${q.dlq}" { ${fifo}defaultVisibilityTimeout = ${r.visibilityTimeout} seconds }`);
  console.log(`  "avazal-${q.name}" { ${fifo}defaultVisibilityTimeout = ${r.visibilityTimeout} seconds, deadLettersQueue { name = "avazal-${q.dlq}", maxReceiveCount = ${r.maxReceiveCount} } }`);
}' "$ROOT/docker/localstack/resources.json")
}
CONF
}

infra_up() {
  local java
  java="$(brew --prefix openjdk 2>/dev/null)/bin/java"
  [ -x "$java" ] || { echo "brew install openjdk" >&2; exit 1; }
  command -v minio >/dev/null || { echo "brew install minio" >&2; exit 1; }
  if [ ! -s "$STATE/bin/elasticmq.jar" ]; then
    mkdir -p "$STATE/bin"
    curl -sfL -o "$STATE/bin/elasticmq.jar" "https://s3-eu-west-1.amazonaws.com/softwaremill-public/elasticmq-server-$ELASTICMQ_VERSION.jar"
  fi
  if ! alive sqs; then
    queue_conf
    "$java" -Dconfig.file="$STATE/elasticmq.conf" -jar "$STATE/bin/elasticmq.jar" >"$STATE/sqs.log" 2>&1 &
    echo $! >"$STATE/sqs.pid"
  fi
  if ! alive s3; then
    mkdir -p "$STATE/s3"
    MINIO_ROOT_USER=avazal-local MINIO_ROOT_PASSWORD="$(cat "$STATE/s3.secret")" \
      minio server "$STATE/s3" --address "127.0.0.1:$S3_PORT" --console-address "127.0.0.1:$S3_CONSOLE_PORT" >"$STATE/s3.log" 2>&1 &
    echo $! >"$STATE/s3.pid"
  fi
  wait_for "sqs" "curl -s -m 5 -o /dev/null 'http://127.0.0.1:$SQS_PORT/?Action=ListQueues'" 60
  wait_for "s3" "curl -sf -m 5 -o /dev/null http://127.0.0.1:$S3_PORT/minio/health/ready" 60
  AWS_ACCESS_KEY_ID=avazal-local AWS_SECRET_ACCESS_KEY="$(cat "$STATE/s3.secret")" \
    bun "$ROOT/packages/testing/scripts/local-s3-bucket.ts" "http://127.0.0.1:$S3_PORT" "$BUCKET"
}

secrets_up() {
  local name
  umask 077
  for name in master.key auth.secret s3.secret; do
    [ -s "$STATE/$name" ] || openssl rand -hex 32 >"$STATE/$name"
  done
}

env_up() {
  LOCALSTACK_URL=""
  stack_env
  stack_ledger_env
  stack_github_env "$STATE"
  local sqs="http://127.0.0.1:$SQS_PORT/000000000000"
  export AWS_ACCESS_KEY_ID=avazal-local AWS_SECRET_ACCESS_KEY="$(cat "$STATE/s3.secret")" AWS_REGION=us-east-2
  export AWS_ENDPOINT_URL_SQS="http://127.0.0.1:$SQS_PORT" AWS_ENDPOINT_URL_S3="http://127.0.0.1:$S3_PORT"
  unset AWS_ENDPOINT_URL_KMS
  export MAIL_QUEUE_URL="$sqs/avazal-sync.fifo" AI_QUEUE_URL="$sqs/avazal-ai"
  export AI_BACKFILL_QUEUE_URL="$sqs/avazal-ai-backfill" OUTBOX_QUEUE_URL="$sqs/avazal-outbox"
  export ATTACHMENTS_BUCKET="$BUCKET" DATA_KMS_KEY_ID=local
  export BETTER_AUTH_SECRET="$(cat "$STATE/auth.secret")"
  export LOCAL_DATA_MASTER_KEY="$(cat "$STATE/master.key")"
  export CHAT_LOCAL=true VITE_LOCAL_SIGN_IN=true
  export MAIL_LOCAL_SCHEDULES=true
}

spawn() { "start_$1" "$STATE"; echo $! >"$STATE/$1.pid"; }
start_gmail() { start_gmail_fake "$@"; }
start_github() { start_github_fake "$@"; }

banner() {
  echo "avazal local ready"
  echo "  open    http://$WEB_HOST:$WEB_PORT/w/chat   (type any username)"
  echo "  server  http://127.0.0.1:$SERVER_PORT"
  echo "  s3      http://127.0.0.1:$S3_PORT (console :$S3_CONSOLE_PORT)   sqs  http://127.0.0.1:$SQS_PORT"
  echo "  data    $STATE   logs $STATE/*.log"
}

cmd_up() {
  mkdir -p "$STATE"
  cd "$ROOT"
  if alive server && alive web; then banner; return; fi
  stop_processes web server github gmail
  secrets_up
  pg_up
  infra_up
  env_up
  bun run db:migrate >"$STATE/migrate.log" 2>&1 || { tail -40 "$STATE/migrate.log" >&2; exit 1; }
  bun --cwd packages/ledger db:migrate >>"$STATE/migrate.log" 2>&1 || { tail -40 "$STATE/migrate.log" >&2; exit 1; }
  spawn gmail; spawn github
  wait_gmail_fake; wait_github_fake
  spawn server; wait_server; wait_ledger_api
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
