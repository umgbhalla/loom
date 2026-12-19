import { QueueBackend } from "@avazal/jobs/queue-backend";
import { sqsTransportFor } from "@avazal/jobs/sqs-client";
import { testJobQueueConfig } from "@avazal/jobs/test-job-queue";
import {
  makeTestQueue,
  type TestQueueShape,
} from "@avazal/testing/aws/test-queue";
import { Context, Effect, Layer } from "effect";
import type { AiLane } from "../../domain/jobs";
import { AiQueueWith } from "./ai-queue";

export class TestAiQueueResources extends Context.Tag(
  "@avazal/ai/TestAiQueueResources"
)<TestAiQueueResources, Readonly<Record<AiLane, TestQueueShape>>>() {}

const Resources = Layer.scoped(
  TestAiQueueResources,
  Effect.all({
    realtime: makeTestQueue("standard"),
    backfill: makeTestQueue("standard"),
  })
);

export const TestAiQueue = Layer.unwrapEffect(
  Effect.map(TestAiQueueResources, (queues) =>
    AiQueueWith({
      realtime: testJobQueueConfig(queues.realtime),
      backfill: { ...testJobQueueConfig(queues.backfill), concurrency: 1 },
    }).pipe(
      Layer.provide(
        Layer.succeed(QueueBackend, sqsTransportFor(queues.realtime.client))
      )
    )
  )
).pipe(Layer.provideMerge(Resources));
