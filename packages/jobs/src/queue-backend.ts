import { Config, Context, Effect, Layer, Schema } from "effect";
import { makePostgresTransport } from "./postgres-queue";
import type { QueueTransportFor } from "./queue-transport";
import { acquireSqsTransport } from "./sqs-client";

export class QueueBackend extends Context.Tag("@avazal/jobs/QueueBackend")<
  QueueBackend,
  QueueTransportFor
>() {}

export const QueueBackendLive = Layer.scoped(
  QueueBackend,
  Effect.flatMap(
    Schema.Config("QUEUE_BACKEND", Schema.Literal("sqs", "postgres")).pipe(
      Config.withDefault("sqs")
    ),
    (backend) =>
      backend === "postgres" ? makePostgresTransport : acquireSqsTransport
  )
);
