import { configuredJobQueue, type JobQueueShape } from "@avazal/jobs";
import { dedupHash } from "@avazal/jobs/dedup-hash";
import {
  type JobQueueConfigShape,
  jobQueueConfig,
} from "@avazal/jobs/job-queue-config";
import { Transient } from "@avazal/schema/providers/errors";
import { Array as Arr, Config, Context, Effect, Layer } from "effect";
import {
  type AiJob,
  AiLane,
  encodeAiJob,
  groupOf,
  laneOf,
} from "../../domain/jobs";

export type AiQueueShape = Readonly<Record<AiLane, JobQueueShape>>;

export class AiQueue extends Context.Tag("@avazal/ai/AiQueue")<
  AiQueue,
  AiQueueShape
>() {}

const realtimeUrl = Config.string("AI_QUEUE_URL");

const AiQueueConfig = Config.all({
  realtime: jobQueueConfig({
    queue: "AI",
    queueUrl: realtimeUrl,
    batchSize: 10,
    concurrency: 10,
  }),
  backfill: jobQueueConfig({
    queue: "AI",
    workers: "AI_BACKFILL",
    queueUrl: Config.string("AI_BACKFILL_QUEUE_URL").pipe(
      Config.orElse(() => Config.map(realtimeUrl, (url) => `${url}-backfill`))
    ),
    batchSize: 10,
    concurrency: 1,
  }),
});

export const AiQueueWith = (
  config: Readonly<Record<AiLane, JobQueueConfigShape>>
) =>
  Layer.effect(
    AiQueue,
    Effect.gen(function* () {
      return {
        realtime: yield* configuredJobQueue(config.realtime),
        backfill: yield* configuredJobQueue(config.backfill),
      };
    })
  );

export const AiQueueLive = Layer.unwrapEffect(
  Effect.map(AiQueueConfig, AiQueueWith)
);

const envelopeOf = (job: AiJob) => {
  const body = encodeAiJob(job);
  return {
    groupId: groupOf(job),
    deduplicationId: dedupHash(body),
    body,
  };
};

export const enqueueAiJobs = (jobs: readonly AiJob[]) =>
  Effect.gen(function* () {
    const queue = yield* AiQueue;
    yield* Effect.forEach(
      AiLane.literals,
      (lane) =>
        queue[lane].sendBatch(
          jobs.filter((job) => laneOf(job) === lane).map(envelopeOf)
        ),
      { concurrency: "unbounded", discard: true }
    );
  }).pipe(
    Effect.mapError((error) => new Transient({ reason: error.reason })),
    Effect.withSpan("AiQueue.enqueue"),
    Effect.annotateLogs({
      jobs: jobs.length,
      lanes: Arr.dedupe(jobs.map(laneOf)).join(","),
    })
  );
