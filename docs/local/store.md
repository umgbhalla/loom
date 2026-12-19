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

## Deliverable
Commits on branch local/store (worktree ~/hub/hearthloom.wt/store), pushed to origin.
End with `REPORT:` and a table of R1-R4/A1-A5 with pass/fail and the command or file that
proves each.

## Move data from an earlier local stack

Keep the existing Postgres database, `master.key`, and `auth.secret`. The normal
migration adds the queue tables. Local queue URLs identify queues in Postgres,
and `BLOB_DIR` defaults to `$LOCAL_STATE_DIR/blobs`.

If the earlier stack has stored objects or pending jobs, stop its app workers
and copy its legacy storage before switching. Start only the old S3 and SQS
endpoints against the copies. With the target Postgres running and its app
workers stopped, set these variables and run the one-time import.

| Variable | Value |
|---|---|
| `DATABASE_URL` | Target local Postgres database |
| `LOCAL_DATA_MASTER_KEY` | Contents of the target state's existing `master.key` |
| `BLOB_DIR` | Target state's `blobs` directory |
| `LEGACY_S3_ENDPOINT` | Copied S3 service on loopback |
| `LEGACY_S3_SECRET` | Contents of the earlier state's `s3.secret` |
| `LEGACY_SQS_ENDPOINT` | Copied SQS service on loopback |

```sh
bun run db:migrate
bun --cwd apps/server local:import-store
```

The import copies stored object bytes and metadata. It commits each queue
delivery before removing it from the copied source. If delays or visibility
leases leave pending deliveries, rerun after they expire. The import skips
objects and message IDs already copied. Stop the copied endpoints before
starting the new local stack with `bun run local:up`.
