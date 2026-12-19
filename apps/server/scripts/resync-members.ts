import { ChatJobs, ChatJobsLive } from "@avazal/chat-sync/services/chat-jobs";
import { Database, DatabaseLive } from "@avazal/db/client";
import { chatMember, chatWorkspace } from "@avazal/db/schema";
import { DatabaseConfigLive } from "@avazal/db-client/database-config";
import { JobQueueLive } from "@avazal/jobs";
import { QueueBackendLive } from "@avazal/jobs/queue-backend";
import { toWorkspaceId } from "@avazal/schema/chat/ids";
import { BunRuntime } from "@effect/platform-bun";
import { and, count, eq, inArray, isNotNull, isNull, or } from "drizzle-orm";
import { Console, Effect, Layer } from "effect";

const DbLive = DatabaseLive.pipe(Layer.provide(DatabaseConfigLive));

const apply = process.argv.includes("--apply");

const staleWorkspaces = Effect.flatMap(Database, (db) =>
  Effect.promise(() =>
    db
      .select({ id: chatWorkspace.id, stale: count() })
      .from(chatMember)
      .innerJoin(chatWorkspace, eq(chatWorkspace.id, chatMember.workspaceId))
      .where(
        and(
          eq(chatWorkspace.status, "live"),
          or(
            and(
              isNotNull(chatMember.avatarUrl),
              isNull(chatMember.avatarImages)
            ),
            and(
              inArray(chatMember.kind, ["bot", "app"]),
              isNull(chatMember.appExternalId)
            )
          )
        )
      )
      .groupBy(chatWorkspace.id)
  )
);

const enqueue = (workspaces: readonly { readonly id: string }[]) =>
  Effect.flatMap(ChatJobs, (jobs) =>
    Effect.forEach(
      workspaces,
      ({ id }) =>
        jobs.enqueue({
          _tag: "ChatWorkspaceSync",
          workspaceId: toWorkspaceId(id),
        }),
      { discard: true }
    )
  );

const program = Effect.gen(function* () {
  const workspaces = yield* staleWorkspaces;
  for (const { id, stale } of workspaces) {
    yield* Console.log(`${id}: ${stale} members without avatar sizes`);
  }
  if (!apply) {
    return yield* Console.log(
      `${workspaces.length} workspaces to resync; pass --apply to queue them`
    );
  }
  yield* enqueue(workspaces);
  yield* Console.log(`queued ${workspaces.length} workspace syncs`);
});

const ScriptLive = Layer.mergeAll(
  DbLive,
  ChatJobsLive.pipe(
    Layer.provide(JobQueueLive),
    Layer.provide(QueueBackendLive.pipe(Layer.provide(DbLive)))
  )
);

BunRuntime.runMain(program.pipe(Effect.provide(ScriptLive)));
