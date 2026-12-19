import { DatabaseLive } from "@avazal/db/client";
import { DatabaseConfigLive } from "@avazal/db-client/database-config";
import { type Envelope, JobQueue, JobQueueLive } from "@avazal/jobs";
import { QueueBackendLive } from "@avazal/jobs/queue-backend";
import { Effect, Layer } from "effect";

const mailQueue = JobQueueLive.pipe(
  Layer.provide(QueueBackendLive),
  Layer.provide(DatabaseLive),
  Layer.provide(DatabaseConfigLive)
);

export const enqueueMailJob = (envelope: Envelope) =>
  Effect.runPromise(
    Effect.flatMap(JobQueue, (queue) => queue.send(envelope)).pipe(
      Effect.provide(mailQueue)
    )
  );

if (import.meta.main) {
  const [body, groupId, deduplicationId] = process.argv.slice(2);
  if (!(body && groupId && deduplicationId)) {
    throw new Error("usage: enqueue-mail-job.ts <body> <groupId> <dedupId>");
  }
  await enqueueMailJob({ body, groupId, deduplicationId });
}
