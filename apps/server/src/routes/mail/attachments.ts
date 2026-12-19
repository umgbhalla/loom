import {
  AttachmentStore,
  type AttachmentStoreShape,
} from "@avazal/mail/services/attachments/attachment-store";
import { ReceivedAttachments } from "@avazal/mail/services/attachments/received-attachments";
import { AvazalApi } from "@avazal/schema/api/avazal-api";
import { attachmentKey } from "@avazal/schema/mail/content/attachment";
import { CurrentMember, type Session } from "@avazal/schema/principal";
import {
  HttpApiBuilder,
  HttpApiError,
  HttpServerRequest,
  HttpServerResponse,
} from "@effect/platform";
import { Effect, Option } from "effect";
import { notFound } from "../../http/api-errors";
import {
  contentDisposition,
  SANDBOXED_FILE_HEADERS,
} from "../../http/content-disposition";
import { attachmentsTooLarge, gmailFailures } from "./provider-errors";

const OCTET_STREAM = "application/octet-stream";

const signedDownload = (
  grant: NonNullable<AttachmentStoreShape["downloadGrant"]>,
  member: Session,
  messageId: string,
  index: number
) =>
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const url = new URL(request.url, "http://localhost");
    const result = yield* grant(
      member,
      messageId,
      index,
      url.searchParams.get("grant")
    );
    if (typeof result === "string") {
      url.searchParams.set("grant", result);
      return HttpServerResponse.empty({
        status: 307,
        headers: {
          location: `${url.pathname}${url.search}`,
          "cache-control": "private, no-store",
        },
      });
    }
    if (!result) {
      return yield* new HttpApiError.NotFound();
    }
    return;
  });

export const AttachmentsApiLive = HttpApiBuilder.group(
  AvazalApi,
  "attachments",
  (handlers) =>
    Effect.gen(function* () {
      const store = yield* AttachmentStore;
      const received = yield* ReceivedAttachments;

      return handlers
        .handle("upload", ({ payload }) =>
          Effect.flatMap(CurrentMember, (member) =>
            store.presignUpload(member, payload)
          ).pipe(
            Effect.catchTag("AttachmentsOverLimit", attachmentsTooLarge),
            Effect.withSpan("AttachmentsApi.upload")
          )
        )
        .handle("content", ({ path, urlParams }) =>
          Effect.gen(function* () {
            const request = yield* HttpServerRequest.HttpServerRequest;
            const body = yield* request.arrayBuffer.pipe(Effect.orDie);
            yield* store.upload(
              yield* CurrentMember,
              path.attachmentId,
              urlParams.grant,
              {
                bytes: new Uint8Array(body),
                contentType: request.headers["content-type"] ?? OCTET_STREAM,
              }
            );
          }).pipe(
            Effect.catchTag("AttachmentsOverLimit", attachmentsTooLarge),
            Effect.catchTag("UploadRefused", (refused) =>
              Effect.logWarning("attachment upload refused").pipe(
                Effect.annotateLogs({ reason: refused.reason }),
                Effect.zipRight(Effect.fail(new HttpApiError.Forbidden()))
              )
            ),
            Effect.withSpan("AttachmentsApi.content"),
            Effect.annotateLogs({ attachmentId: path.attachmentId })
          )
        )
        .handle("remove", ({ path }) =>
          Effect.flatMap(CurrentMember, (member) =>
            store.delete(
              member,
              attachmentKey(member.organizationId, path.attachmentId)
            )
          ).pipe(
            Effect.catchTag("ForeignAttachment", notFound),
            Effect.withSpan("AttachmentsApi.remove"),
            Effect.annotateLogs({ attachmentId: path.attachmentId })
          )
        )
        .handle("download", ({ path }) =>
          Effect.gen(function* () {
            const member = yield* CurrentMember;
            const redirect = store.downloadGrant
              ? yield* signedDownload(
                  store.downloadGrant,
                  member,
                  path.messageId,
                  path.index
                )
              : undefined;
            if (redirect) {
              return redirect;
            }
            const found = yield* received.download(
              member,
              path.messageId,
              path.index
            );
            if (Option.isNone(found)) {
              return yield* new HttpApiError.NotFound();
            }
            const { bytes, contentType, filename } = found.value;
            return HttpServerResponse.uint8Array(bytes, {
              contentType,
              headers: {
                "cache-control": store.downloadGrant
                  ? "private, no-store"
                  : "private, max-age=300",
                "content-disposition": contentDisposition(
                  "attachment",
                  filename
                ),
                ...SANDBOXED_FILE_HEADERS,
              },
            });
          }).pipe(
            Effect.catchTags(gmailFailures),
            Effect.withSpan("AttachmentsApi.download"),
            Effect.annotateLogs({
              messageId: path.messageId,
              index: path.index,
            })
          )
        );
    })
);
