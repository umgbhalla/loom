import { BlobMissing, fileSystem } from "@avazal/blobs/file-system";
import { makeSignedGrant } from "@avazal/blobs/signed-grant";
import { Config, Effect, Option, Redacted } from "effect";
import { AttachmentMissing } from "../../domain/attachment";
import { sealedStorage } from "../../repositories/sealing/sealed-objects";
import { makeAttachmentStore } from "./attachment-store";

export const fsAttachmentStore = Effect.gen(function* () {
  const files = yield* fileSystem;
  const secret = yield* Config.redacted("BETTER_AUTH_SECRET");
  const grants = makeSignedGrant(Redacted.value(secret));
  const storage = yield* sealedStorage({
    head: (key) =>
      Effect.tryPromise({
        try: () => files.head(key),
        catch: (error) => error,
      }).pipe(
        Effect.map(Option.some),
        Effect.catchAll((error) =>
          error instanceof BlobMissing ? Effect.succeedNone : Effect.die(error)
        )
      ),
    get: (key) =>
      Effect.tryPromise({
        try: async () => (await files.get(key)).bytes,
        catch: (error) => error,
      }).pipe(
        Effect.catchAll((error) =>
          error instanceof BlobMissing
            ? Effect.fail(new AttachmentMissing({ key }))
            : Effect.die(error)
        )
      ),
    put: (key, value) => Effect.promise(() => files.put(key, value)),
    delete: (key) => Effect.promise(() => files.delete(key)),
  });
  const store = makeAttachmentStore({
    objects: storage.objects,
    grants: {
      issue: (key, userId, { contentType, size }) =>
        grants.issue(["PUT", key, userId, contentType, String(size)]),
      verify: (key, userId, grant, { contentType, size }) =>
        grants.verify(grant, ["PUT", key, userId, contentType, String(size)]),
    },
  });
  const uploads = yield* Effect.makeSemaphore(1);
  return {
    ...store,
    upload: (...args: Parameters<typeof store.upload>) =>
      uploads.withPermits(1)(store.upload(...args)),
    downloadGrant: (
      actor: Parameters<typeof store.put>[0],
      messageId: string,
      index: number,
      grant: string | null
    ) => {
      const claims = [
        "GET",
        actor.organizationId,
        actor.userId,
        messageId,
        String(index),
      ];
      return grant === null
        ? grants.issue(claims)
        : grants.verify(grant, claims);
    },
  };
});
