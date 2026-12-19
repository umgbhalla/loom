import { configuredJobQueue, Outcome } from "@avazal/jobs";
import {
  type JobQueueConfigShape,
  jobQueueConfig,
} from "@avazal/jobs/job-queue-config";
import type { OutboxId } from "@avazal/schema/mail/sending/outbox";
import { Transient } from "@avazal/schema/providers/errors";
import { Context, Duration, Effect, Layer, Schema } from "effect";
import { OutboxJob } from "../../domain/outbox/outbox";

export interface OutboxQueueShape {
  readonly consume: <R>(
    deliver: (outboxId: OutboxId) => Effect.Effect<void, never, R>
  ) => Effect.Effect<void, never, R>;
  readonly deliverAfter: (
    outboxId: OutboxId,
    delay: Duration.Duration
  ) => Effect.Effect<void, Transient>;
}

export class OutboxQueue extends Context.Tag("@avazal/mail/OutboxQueue")<
  OutboxQueue,
  OutboxQueueShape
>() {}

const OutboxQueueConfig = jobQueueConfig({
  queue: "OUTBOX",
  batchSize: 10,
  concurrency: 1,
});

const OutboxJobJson = Schema.parseJson(OutboxJob);
const encodeJob = Schema.encodeSync(OutboxJobJson);
const decodeJob = Schema.decodeUnknown(OutboxJobJson);

const make = (config: JobQueueConfigShape) =>
  Effect.gen(function* () {
    const queue = yield* configuredJobQueue(config);

    const deliverAfter = Effect.fn("OutboxQueue.deliverAfter")(
      function* (outboxId: OutboxId, delay: Duration.Duration) {
        yield* queue.send({
          groupId: outboxId,
          deduplicationId: outboxId,
          delaySeconds: Duration.toSeconds(delay),
          body: encodeJob({ _tag: "DeliverOutbox", outboxId }),
        });
      },
      Effect.mapError((error) => new Transient({ reason: error.reason })),
      (effect, outboxId) => Effect.annotateLogs(effect, { outboxId })
    );

    const consume = <R>(
      deliver: (outboxId: OutboxId) => Effect.Effect<void, never, R>
    ) =>
      queue
        .consume((delivery) =>
          Effect.gen(function* () {
            const job = yield* decodeJob(delivery.body);
            yield* deliver(job.outboxId);
            return Outcome.Done();
          })
        )
        .pipe(Effect.withSpan("OutboxQueue.consume"));

    return OutboxQueue.of({ deliverAfter, consume });
  });

export const OutboxQueueWith = (config: JobQueueConfigShape) =>
  Layer.effect(OutboxQueue, make(config));

export const OutboxQueueLive = Layer.unwrapEffect(
  Effect.map(OutboxQueueConfig, OutboxQueueWith)
);
