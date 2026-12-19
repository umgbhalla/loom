# Lane A: queues on Postgres, files on local disk

## Goal
`bun run local:up` runs on Postgres plus a folder only. Delete MinIO, ElasticMQ and the
openjdk requirement from scripts/local/local.sh. AWS SQS/S3 stay the default
implementations; local ones are chosen by env.

## Where
- Queues: packages/jobs (job-queue.ts, sqs-client.ts) and every consumer of MAIL_QUEUE_URL,
  AI_QUEUE_URL, AI_BACKFILL_QUEUE_URL, OUTBOX_QUEUE_URL. Queue definitions:
  docker/localstack/resources.json (FIFO sync queue, DLQs, visibility 60s, maxReceiveCount 5).
- Files: packages/mail/src/services/attachments/s3-attachment-store.ts and every other S3
  use (grep S3Client, getSignedUrl, ATTACHMENTS_BUCKET; documents package uses presigned URLs).
- Health: /healthz/deep on server and ledger must still report ok.

## Requirements
R1 `QUEUE_BACKEND=postgres` selects a Postgres queue (drizzle table + migration via the
   normal db:migrate). Semantics must match what the code relies on from SQS: visibility
   timeout and extension, delete on ack, receive count with dead-letter move at
   maxReceiveCount, FIFO ordering per message group plus deduplication id for the .fifo
   queue, delayed messages if used, batch receive sizes used today. Use
   `FOR UPDATE SKIP LOCKED`; wake waiting consumers with LISTEN/NOTIFY, polling fallback.
R2 `BLOB_BACKEND=fs` with `BLOB_DIR` selects a filesystem store for every S3 use. Browser
   presigned PUT/GET become server URLs signed with HMAC (BETTER_AUTH_SECRET-derived key),
   same expiry and size/content-type limits as today; path traversal impossible; atomic
   writes (tmp + rename).
R3 scripts/local/local.sh: only Postgres + the app processes; sets QUEUE_BACKEND=postgres,
   BLOB_BACKEND=fs, BLOB_DIR=.e2e/local/blobs. Remove minio/elasticmq/openjdk code and
   packages/testing/scripts/local-s3-bucket.ts. Existing .e2e/local data must keep working.
R3b local.sh gets its OWN minimal env and stops sourcing scripts/e2e/stack-env.sh
   stack_env/stack_ledger_env/stack_github_env. Remove the Gmail and GitHub fakes, Ledger
   (its migrate, env, wait), DEV_SANDBOX, AGENTS_SCRIPTED_HARNESS, fake ANTHROPIC_*,
   GOOGLE_*, GMAIL_*, SLACK_*, LINEAR_*, test values like MAIL_UNDO_SECONDS=5. Unset means
   off; nothing is faked. Processes: postgres, server, web. Polling (1s) is enough;
   LISTEN/NOTIFY optional.
R4 No behaviour change when the env vars are unset (cloud path untouched).

## Acceptance (all must pass, show the evidence)
A1 Unit/integration tests for the Postgres queue: visibility expiry redelivers, ack deletes,
   DLQ after maxReceiveCount, FIFO order within a group under 2 concurrent consumers,
   dedup id drops a duplicate within the window. Tests for the fs store incl. bad signature,
   expired URL, traversal attempt.
A2 `bun run local:up` on a fresh LOCAL_STATE_DIR and on the existing one; deep health ok.
A3 Playwright (headless, in the repo's style) on the local stack: sign in with a username,
   upload an attachment or document through the UI, reload, download it byte-identical;
   `bun run local:down && bun run local:up`, download again.
A4 A queued job flows end to end on the local stack (e.g. outbox or AI job) with no
   errors in .e2e/local/server.log.
A5 `bun run typecheck`, `bunx ultracite check`, `bun run check:comments`, knip, and the
   tests of every package you touched pass.
Use your own LOCAL_STATE_DIR and LOCAL_* ports (6xxx range) so you never disturb the
owner's stack on 3050/3051/5450.

## Order
You merge first. Your migration keeps number 0154; lane chat rebases after you.

## Deliverable
Commits on branch local/store (worktree ~/hub/hearthloom.wt/store), pushed to origin.
End with `REPORT:` and a table of R1-R4/A1-A5 with pass/fail and the command or file that
proves each.
