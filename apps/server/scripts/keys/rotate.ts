import { DatabaseLive } from "@avazal/db/client";
import { WorkspaceCryptoLive } from "@avazal/db/keys/workspace-crypto";
import { DatabaseConfigLive } from "@avazal/db-client/database-config";
import { JobQueueLive } from "@avazal/jobs";
import { QueueBackendLive } from "@avazal/jobs/queue-backend";
import { BunRuntime } from "@effect/platform-bun";
import { Effect, Layer } from "effect";
import { KeyLifecycle } from "../../src/keys/key-lifecycle";
import { KeyLifecycleLive } from "../../src/keys/repositories/key-lifecycle-live";

const DbLive = DatabaseLive.pipe(Layer.provide(DatabaseConfigLive));

const scope = process.argv[2];

const RotateLive = KeyLifecycleLive.pipe(
  Layer.provide(
    Layer.mergeAll(
      WorkspaceCryptoLive.pipe(Layer.provideMerge(DbLive)),
      JobQueueLive.pipe(
        Layer.provide(QueueBackendLive.pipe(Layer.provide(DbLive)))
      )
    )
  )
);

BunRuntime.runMain(
  scope === undefined
    ? Effect.dieMessage("usage: rotate.ts <chat:id | mail:id | org:id>")
    : Effect.flatMap(KeyLifecycle, (keys) => keys.rotate(scope)).pipe(
        Effect.provide(RotateLive)
      )
);
