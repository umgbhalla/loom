import { Rejected } from "@avazal/chat/domain/errors";
import type {
  ChatSession,
  ChatSessionScope,
} from "@avazal/chat/ports/chat-provider";
import type { ChatStoreShape } from "@avazal/chat/repositories/chat-store";
import type { Database } from "@avazal/db/client";
import { chatFile } from "@avazal/db/schema";
import type { AttachmentStoreShape } from "@avazal/mail/services/attachments/attachment-store";
import { ExternalId } from "@avazal/schema/chat/ids";
import {
  AttachmentKey,
  belongsTo,
} from "@avazal/schema/mail/content/attachment";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { Effect, Option, Schema, Stream } from "effect";

const missingFile = () => new Rejected({ reason: "File unavailable" });
const parseKey = Schema.decodeUnknownOption(AttachmentKey);

export const localFiles = (
  db: typeof Database.Service,
  store: ChatStoreShape,
  attachments: AttachmentStoreShape,
  scope: ChatSessionScope,
  self: ExternalId
) => {
  const prefix = `${self}:`;
  const upload: ChatSession["upload"] = (request) =>
    Effect.gen(function* () {
      const object = yield* attachments.put(
        { organizationId: scope.organizationId, userId: self },
        {
          bytes: request.bytes,
          contentType: request.mimeType,
          filename: request.name,
        }
      );
      const id = ExternalId.make(`${prefix}${object.key.split("/").at(-1)}`);
      yield* store.apply(scope.workspaceId, [
        {
          _tag: "FileUpserted",
          file: {
            id,
            name: request.name,
            title: request.title ?? null,
            mimeType: request.mimeType,
            fileType: request.snippetType ?? null,
            mode: request.snippetType === undefined ? "hosted" : "snippet",
            size: object.size,
            imageSize: null,
            access: "ok",
            deletedAt: null,
          },
          source: { url: object.key, thumbUrl: null },
        },
      ]);
      return id;
    });

  const validate = (ids: readonly ExternalId[]) =>
    Effect.gen(function* () {
      const wanted = [...new Set(ids)];
      if (wanted.length === 0) {
        return wanted;
      }
      if (!wanted.every((id) => id.startsWith(prefix))) {
        return yield* missingFile();
      }
      const rows = yield* Effect.promise(() =>
        db
          .select({ id: chatFile.externalId })
          .from(chatFile)
          .where(
            and(
              eq(chatFile.workspaceId, scope.workspaceId),
              isNull(chatFile.deletedAt),
              inArray(chatFile.externalId, wanted)
            )
          )
      );
      return rows.length === wanted.length ? wanted : yield* missingFile();
    });

  const fileStream: ChatSession["fileStream"] = (fileId, _variant, options) =>
    Effect.gen(function* () {
      const key = parseKey(options.source?.url);
      if (
        Option.isNone(key) ||
        !belongsTo(scope.organizationId, key.value) ||
        !fileId.endsWith(`:${key.value.split("/").at(-1)}`)
      ) {
        return yield* missingFile();
      }
      const bytes = yield* attachments
        .get(key.value)
        .pipe(Effect.mapError(missingFile));
      return {
        bytes: Stream.make(bytes),
        contentLength: bytes.byteLength,
        contentRange: null,
        contentType: options.mimeType ?? "application/octet-stream",
      };
    });
  return { upload, validate, fileStream };
};
