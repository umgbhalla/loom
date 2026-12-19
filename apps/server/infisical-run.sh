#!/bin/sh
set -eu

: "${INFISICAL_MACHINE_IDENTITY_ID:?INFISICAL_MACHINE_IDENTITY_ID is not set; the deploy sets it to the Infisical AWS Auth identity for the server}"
project="$(sed -n 's/.*"workspaceId": *"\([^"]*\)".*/\1/p' "${INFISICAL_PROJECT_FILE:-.infisical.json}")"
[ -n "$project" ] || { echo "infisical: no workspaceId in .infisical.json" >&2; exit 1; }

INFISICAL_TOKEN="$(infisical login --method=aws-iam --machine-identity-id="$INFISICAL_MACHINE_IDENTITY_ID" --plain --silent)" \
  || { echo "infisical: AWS IAM login failed for identity $INFISICAL_MACHINE_IDENTITY_ID" >&2; exit 1; }
export INFISICAL_TOKEN

for name in BUILD_REVISION DATA_KMS_KEY_ID HOST LEDGER_DATA_KMS_ROLE_ARN NODE_ENV PORT WORKER_ENABLED; do
  eval "[ -z \"\${$name+set}\" ] || set -- \"$name=\$$name\" \"\$@\""
done

exec infisical run --projectId="$project" --env="${INFISICAL_ENV:-prod}" --recursive --silent -- \
  env -u INFISICAL_TOKEN -u AWS_ACCESS_KEY_ID -u AWS_SECRET_ACCESS_KEY -u AWS_SESSION_TOKEN -u AWS_PROFILE \
  -u AWS_ENDPOINT_URL -u AWS_ENDPOINT_URL_KMS -u AWS_ENDPOINT_URL_S3 -u AWS_ENDPOINT_URL_SQS \
  -u LEDGER_MIGRATOR_DATABASE_URL "$@"
