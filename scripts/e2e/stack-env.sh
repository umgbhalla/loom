#!/usr/bin/env bash

STACK_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
STACK_GUARD="$STACK_ROOT/scripts/e2e/offline-guard.mjs"
OFFLINE_ENV=()
if [ "${E2E_OFFLINE:-1}" = 1 ]; then
  OFFLINE_ENV=("BUN_OPTIONS=--preload=$STACK_GUARD ${BUN_OPTIONS:-}" "NODE_OPTIONS=--import file://$STACK_GUARD ${NODE_OPTIONS:-}")
fi

offline() {
  env ${OFFLINE_ENV[@]+"${OFFLINE_ENV[@]}"} "$@"
}

stack_env() {
  export DATABASE_URL="$DB_URL"
  export BETTER_AUTH_SECRET="e2e-secret-e2e-secret-e2e-secret-e2e"
  export BETTER_AUTH_URL="http://$WEB_HOST:$WEB_PORT"
  export AUTH_SERVER_URL="http://${API_HOST:-127.0.0.1}:$SERVER_PORT"
  export E2E_DESKTOP_API_URL="http://127.0.0.1:$SERVER_PORT"
  export AUTH_TRUSTED_ORIGINS="http://$WEB_HOST:$WEB_PORT"
  export AUTH_PASSWORD_SIGN_IN=true
  if [ "${AVAZAL_PREVIEW:-false}" = true ]; then
    export AUTH_TRUSTED_ORIGINS="$AUTH_TRUSTED_ORIGINS,http://localhost:$WEB_PORT"
  fi
  if [ "${LOCAL_APP:-false}" != true ]; then
    export GOOGLE_CLIENT_ID=e2e GOOGLE_CLIENT_SECRET=e2e
    export ANTHROPIC_API_KEY=e2e-unused TYPESAFE_API_KEY=e2e-unused
    export TYPESAFE_API_URL="http://127.0.0.1:$GMAIL_CONTROL_PORT/jev/v1/systemone"
    export AGENTS_SCRIPTED_HARNESS=true
  fi
  export GMAIL_PUBSUB_TOPIC=projects/e2e/topics/gmail
  export AWS_ACCESS_KEY_ID=test AWS_SECRET_ACCESS_KEY=test AWS_REGION=us-east-2
  export AWS_ENDPOINT_URL_SQS="$LOCALSTACK_URL" MAIL_QUEUE_URL AI_QUEUE_URL
  export AI_BACKFILL_QUEUE_URL OUTBOX_QUEUE_URL
  export AWS_ENDPOINT_URL_S3="$LOCALSTACK_URL" ATTACHMENTS_BUCKET
  export DATA_KMS_KEY_ID AWS_ENDPOINT_URL_KMS="$LOCALSTACK_URL"
  export MAIL_QUEUE_WAIT_SECONDS=1 OUTBOX_QUEUE_WAIT_SECONDS=1 AI_QUEUE_WAIT_SECONDS=1
  export MAIL_UNDO_SECONDS="${E2E_UNDO_SECONDS:-5}"
  export MAIL_SEND_RETRY_BASE="${E2E_SEND_RETRY_BASE:-2 seconds}"
  export WORKER_ENABLED=true DEV_SANDBOX=true
  export MAIL_LOCAL_SCHEDULES="${E2E_LOCAL_SCHEDULES:-false}"
  export VITE_WEB_TABS="${VITE_WEB_TABS:-true}"
  export SLACK_REDIRECT_URL="${SLACK_REDIRECT_URL:-}"
  export CHAT_MEMBERSHIP_CHECK_EVERY="${E2E_MEMBERSHIP_CHECK_EVERY:-15 seconds}"
  export HOST=127.0.0.1 PORT="$SERVER_PORT"
  export E2E_WEB_URL="http://$WEB_HOST:$WEB_PORT"
  if [ "${LOCAL_APP:-false}" = true ]; then return; fi
  local gmail="http://127.0.0.1:$GMAIL_PORT"
  export GMAIL_API_URL="$gmail" GMAIL_TOKEN_URL="$gmail/token"
  export GOOGLE_REVOKE_URL="$gmail/revoke"
  export GMAIL_AUTHORIZATION_URL="$gmail/o/oauth2/v2/auth"
  export GMAIL_USERINFO_URL="$gmail/userinfo"
  export GOOGLE_CALENDAR_API_URL="$gmail"
  export GOOGLE_CALENDAR_WEBHOOK_URL="http://127.0.0.1:$SERVER_PORT/webhooks/calendar"
  export E2E_GMAIL_CONTROL_URL="http://127.0.0.1:$GMAIL_CONTROL_PORT"
  export ANTHROPIC_API_URL="$E2E_GMAIL_CONTROL_URL/anthropic"
}

stack_ledger_env() {
  export LEDGER_API_URL="http://${API_HOST:-127.0.0.1}:$SERVER_PORT"
  export LEDGER_DATABASE_URL="$DATABASE_URL" LEDGER_CURSOR_KEY=e2e-ledger-cursor-key
  export LEDGER_IDENTITY_MATCH_EVERY="2 seconds"
  export LEDGER_BETTER_AUTH_URL="$BETTER_AUTH_URL" LEDGER_AUTH_TRUSTED_ORIGINS="$AUTH_TRUSTED_ORIGINS"
  export LEDGER_SITE_ORIGIN="$E2E_WEB_URL" LEDGER_TYPESAFE_API_URL="$TYPESAFE_API_URL"
  export LEDGER_LINEAR_CLIENT_ID=e2e-linear LEDGER_LINEAR_CLIENT_SECRET=e2e-linear-secret
  export LEDGER_LINEAR_WEBHOOK_SECRET=e2e-linear-webhook-secret
  if [ "${E2E_LEDGER_LIVE:-}" = 1 ]; then
    export VITE_LEDGER_API_URL=/api/ledger
  fi
}

wait_ledger_api() {
  wait_for "ledger api" "curl -sf -m 10 $LEDGER_API_URL/v1/openapi.json >/dev/null" 60
}

stack_slack_env() {
  local slack="http://127.0.0.1:$SLACK_PORT"
  export SLACK_SIGNING_SECRET=e2e-slack-signing-secret
  export SLACK_APP_LISTED=true
  export SLACK_EVENTS_URL="http://127.0.0.1:$SERVER_PORT/webhooks/slack/events"
  export SLACK_CLIENT_ID=fake-client-id SLACK_CLIENT_SECRET=fake-client-secret
  export SLACK_API_URL="$slack/api" SLACK_TOKEN_URL="$slack/api/oauth.v2.access"
  export SLACK_AUTHORIZATION_URL="$slack/oauth/v2/authorize"
  export SLACK_OPENID_DISCOVERY_URL="$slack/.well-known/openid-configuration"
  export E2E_SLACK_CONTROL_URL="http://127.0.0.1:$SLACK_CONTROL_PORT"
  export LEDGER_SLACK_CLIENT_ID="$SLACK_CLIENT_ID" LEDGER_SLACK_CLIENT_SECRET="$SLACK_CLIENT_SECRET"
  export LEDGER_SLACK_SIGNING_SECRET="$SLACK_SIGNING_SECRET" LEDGER_SLACK_API_URL="$SLACK_API_URL"
}

stack_github_env() {
  local key="$1/github-key.pem"
  [ -s "$key" ] || openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out "$key" 2>/dev/null
  export GITHUB_API_ORIGIN="http://127.0.0.1:$GITHUB_PORT"
  export E2E_GITHUB_CONTROL_URL="$GITHUB_API_ORIGIN"
  export E2E_GITHUB_WEBHOOK_URL="http://127.0.0.1:$SERVER_PORT/webhooks/github/events"
  export GITHUB_APP_ID=99 GITHUB_APP_SLUG=e2e-app
  export GITHUB_WEBHOOK_SECRET=e2e-github-webhook-secret
  GITHUB_APP_PRIVATE_KEY="$(cat "$key")"
  export GITHUB_APP_PRIVATE_KEY
  export LEDGER_GITHUB_CLIENT_ID=e2e-ledger-github LEDGER_GITHUB_CLIENT_SECRET=e2e-ledger-github-secret
  export LEDGER_GITHUB_API_ORIGIN="$GITHUB_API_ORIGIN" LEDGER_GITHUB_WEB_ORIGIN="$GITHUB_API_ORIGIN" LEDGER_GITHUB_APP_ID="$GITHUB_APP_ID"
  export LEDGER_GITHUB_APP_SLUG="$GITHUB_APP_SLUG" LEDGER_GITHUB_APP_PRIVATE_KEY="$GITHUB_APP_PRIVATE_KEY"
  export LEDGER_GITHUB_WEBHOOK_SECRET="$GITHUB_WEBHOOK_SECRET"
}

stack_linear_env() {
  export E2E_LINEAR_URL="http://127.0.0.1:$LINEAR_PORT"
  export LEDGER_LINEAR_WEB_ORIGIN="$E2E_LINEAR_URL" LEDGER_LINEAR_API_ORIGIN="$E2E_LINEAR_URL"
  export LEDGER_LINEAR_CLIENT_ID=fake-linear-client LEDGER_LINEAR_CLIENT_SECRET=fake-linear-secret
}

start_linear_fake() {
  offline bun run "$STACK_ROOT/apps/server/scripts/e2e/stack-linear-fake.ts" "$LINEAR_PORT" </dev/null >"$1/linear.log" 2>&1 &
}

wait_linear_fake() {
  wait_for "linear fake" "curl -s -m 10 -o /dev/null $E2E_LINEAR_URL/" 30
}

start_github_fake() {
  offline bun run "$STACK_ROOT/apps/server/scripts/e2e/stack-github-fake.ts" "$GITHUB_PORT" </dev/null >"$1/github.log" 2>&1 &
}

wait_github_fake() {
  wait_for "github fake" "curl -sf -m 10 $E2E_GITHUB_CONTROL_URL/healthz >/dev/null" 30
}

start_gmail_fake() {
  GOOGLE_FAKE_LOG_REQUESTS=true offline bun run "$STACK_ROOT/apps/server/scripts/e2e/stack-gmail-fake.ts" "$GMAIL_PORT" "$GMAIL_CONTROL_PORT" </dev/null >"$1/gmail.log" 2>&1 &
}

start_slack_fake() {
  offline bun run "$STACK_ROOT/apps/server/scripts/e2e/stack-slack-fake.ts" "$SLACK_PORT" "$SLACK_CONTROL_PORT" </dev/null >"$1/slack.log" 2>&1 &
}

start_server() {
  offline bun run --preload "$STACK_ROOT/scripts/e2e/server-fetch.mjs" \
    "$STACK_ROOT/apps/server/src/server.ts" </dev/null >"$1/server.log" 2>&1 &
}

start_web() {
  if [ "${E2E_WEB_MODE:-dev}" = "production" ]; then
    (cd "$STACK_ROOT/apps/web" && bun x vite build >"$1/build.log" 2>&1)
    # Production runs the build on Node; Bun never emits "close" on a node:http response, so proxied event streams would leak.
    local runtime
    runtime="$(command -v node || command -v bun)"
    (cd "$STACK_ROOT/apps/web" && HOST=127.0.0.1 PORT="$WEB_PORT" exec env ${OFFLINE_ENV[@]+"${OFFLINE_ENV[@]}"} "$runtime" .output/server/index.mjs </dev/null >"$1/web.log" 2>&1) &
  else
    (cd "$STACK_ROOT/apps/web" && PORT="$WEB_PORT" exec env ${OFFLINE_ENV[@]+"${OFFLINE_ENV[@]}"} bun x vite dev --host "${E2E_WEB_BIND_HOST:-127.0.0.1}" --port "$WEB_PORT" --strictPort </dev/null >"$1/web.log" 2>&1) &
  fi
}

wait_gmail_fake() {
  wait_for "gmail fake" "curl -sf -m 10 $E2E_GMAIL_CONTROL_URL/healthz >/dev/null" 30
}

stack_autumn_env() {
  export AUTUMN_API_URL="http://127.0.0.1:$AUTUMN_PORT"
  export AUTUMN_SECRET_KEY=am_sk_e2e
  export E2E_AUTUMN_URL="$AUTUMN_API_URL"
}

start_autumn_fake() {
  offline bun run "$STACK_ROOT/apps/server/scripts/e2e/stack-autumn-fake.ts" "$AUTUMN_PORT" </dev/null >"$1/autumn.log" 2>&1 &
}

wait_autumn_fake() {
  wait_for "autumn fake" "curl -sf -m 10 $E2E_AUTUMN_URL/healthz >/dev/null" 30
}

wait_slack_fake() {
  wait_for "slack fake" "curl -sf -m 10 $E2E_SLACK_CONTROL_URL/healthz >/dev/null" 30
}

wait_server() {
  wait_for "server" "curl -sf -m 10 $AUTH_SERVER_URL/healthz >/dev/null" 60
}

wait_web() {
  wait_for "web" "curl -sf -m 10 $E2E_WEB_URL/ >/dev/null" 120
}
