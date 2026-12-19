import { QueueBackend } from "@avazal/jobs/queue-backend";
import { sqsTransportFor } from "@avazal/jobs/sqs-client";
import { testJobQueueConfig } from "@avazal/jobs/test-job-queue";
import {
  makeTestQueue,
  type TestQueueShape,
} from "@avazal/testing/aws/test-queue";
import { Context, Effect, Layer } from "effect";
import { OutboxQueueWith } from "./outbox-queue";

export class TestOutboxQueueResources extends Context.Tag(
  "@avazal/mail/TestOutboxQueueResources"
)<TestOutboxQueueResources, TestQueueShape>() {}

const Resources = Layer.scoped(
  TestOutboxQueueResources,
  makeTestQueue("standard")
);

export const TestOutboxQueue = Layer.unwrapEffect(
  Effect.map(TestOutboxQueueResources, (queue) =>
    OutboxQueueWith(testJobQueueConfig(queue)).pipe(
      Layer.provide(Layer.succeed(QueueBackend, sqsTransportFor(queue.client)))
    )
  )
).pipe(Layer.provideMerge(Resources));
