import {
  TestQueue,
  TestQueueLive,
  type TestQueueShape,
} from "@avazal/testing/aws/test-queue";
import { Effect, Layer } from "effect";
import { JobQueueWith } from "./job-queue";
import type { JobQueueConfigShape } from "./job-queue-config";
import { QueueBackend } from "./queue-backend";
import { sqsTransportFor } from "./sqs-client";

export const testJobQueueConfig = (
  queue: TestQueueShape
): JobQueueConfigShape => ({
  queueUrl: queue.queueUrl,
  waitTimeSeconds: 1,
  visibilityTimeoutSeconds: 2,
  retryDelaysSeconds: [1],
  batchSize: 10,
  concurrency: 4,
});

export const TestJobQueue = Layer.unwrapEffect(
  Effect.map(TestQueue, (queue) =>
    JobQueueWith(testJobQueueConfig(queue)).pipe(
      Layer.provide(Layer.succeed(QueueBackend, sqsTransportFor(queue.client)))
    )
  )
).pipe(Layer.provideMerge(TestQueueLive));
