import {
  BlobMissing,
  blobBackend,
  fileSystem,
} from "@avazal/blobs/file-system";
import { attachmentsBucket, awsClient } from "@avazal/config";
import { orgScope } from "@avazal/crypto/scopes/scope";
import { Cipher } from "@avazal/crypto/sealing/cipher";
import {
  DocumentNotFound,
  DocumentStorageFailed,
} from "@avazal/schema/documents/documents";
import {
  Cause,
  Config,
  Context,
  Effect,
  Layer,
  Option,
  Schema,
  Stream,
} from "effect";
import { Files, FilesError } from "files-sdk";
import { s3 } from "files-sdk/s3";

export class DocumentContentStore extends Context.Tag(
  "@avazal/documents/ContentStore"
)<
  DocumentContentStore,
  {
    readonly put: (
      organizationId: string,
      key: string,
      markdown: string
    ) => Effect.Effect<void, DocumentStorageFailed>;
    readonly get: (
      key: string
    ) => Effect.Effect<string, DocumentNotFound | DocumentStorageFailed>;
    readonly remove: (key: string) => Effect.Effect<void>;
    readonly revisionKeys: (
      organizationId: string,
      before: Date
    ) => Stream.Stream<readonly string[], DocumentStorageFailed>;
  }
>() {}
export const revisionObjectKey = (revision: {
  readonly documentId: string;
  readonly id: string;
  readonly organizationId: string;
}) =>
  `org/${revision.organizationId}/documents/${revision.documentId}/revisions/${revision.id}/body.enc`;
const REVISION_BODY = /\/revisions\/([^/]+)\/body\.enc$/;
export const revisionIdOfKey = (key: string) =>
  REVISION_BODY.exec(key)?.[1] ?? null;
export const planObjectKey = (op: {
  readonly documentId: string;
  readonly id: string;
  readonly organizationId: string;
}) =>
  `org/${op.organizationId}/documents/${op.documentId}/operations/${op.id}/plan.enc`;
const LIST_PAGE_SIZE = 1000;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
const failed = () =>
  new DocumentStorageFailed({
    reason: "Document content could not be stored or read",
  });
const missingOrFailed = (cause: unknown) =>
  cause instanceof BlobMissing ||
  (cause instanceof FilesError && cause.code === "NotFound")
    ? new DocumentNotFound()
    : failed();
const aad = (key: string) => `document_content:${key}`;
const s3Failure = Schema.decodeUnknownOption(
  Schema.Struct({
    name: Schema.String,
    $metadata: Schema.Struct({ httpStatusCode: Schema.Number }),
  })
);
const storageFields = (error: unknown) =>
  error instanceof FilesError
    ? Option.match(s3Failure(error.cause), {
        onNone: () => ({ storageCode: error.code }),
        onSome: (s3) => ({
          storageCode: error.code,
          s3Error: s3.name,
          s3Status: s3.$metadata.httpStatusCode,
        }),
      })
    : {};
const logFailure = (message: string) => (cause: Cause.Cause<unknown>) =>
  Effect.logWarning(message, cause).pipe(
    Effect.annotateLogs(storageFields(Cause.squash(cause)))
  );
interface ContentFiles {
  readonly delete: (
    key: string,
    options: { readonly retries: number; readonly signal: AbortSignal }
  ) => Promise<void>;
  readonly download: (
    key: string,
    options: {
      readonly signal: AbortSignal;
      readonly retries: number;
    }
  ) => Promise<{ readonly arrayBuffer: () => Promise<ArrayBuffer> }>;
  readonly list: (options: {
    readonly prefix: string;
    readonly cursor?: string;
    readonly limit: number;
    readonly signal: AbortSignal;
  }) => Promise<{
    readonly items: readonly {
      readonly key: string;
      readonly lastModified?: number;
    }[];
    readonly cursor?: string;
  }>;
  readonly upload: (
    key: string,
    bytes: Uint8Array,
    options: {
      readonly contentType: string;
      readonly signal: AbortSignal;
      readonly retries: number;
    }
  ) => Promise<unknown>;
}

export const makeDocumentContentStore = (files: ContentFiles) =>
  Effect.gen(function* () {
    const cipher = yield* Cipher;
    return DocumentContentStore.of({
      put: (organizationId, key, markdown) =>
        Effect.gen(function* () {
          const bytes = yield* cipher.seal(
            orgScope(organizationId),
            aad(key),
            encoder.encode(markdown)
          );
          yield* Effect.tryPromise({
            try: (signal) =>
              files.upload(key, bytes, {
                contentType: "application/octet-stream",
                retries: 0,
                signal,
              }),
            catch: (cause) => cause,
          });
        }).pipe(
          Effect.tapErrorCause(
            logFailure("Document content could not be stored")
          ),
          Effect.mapError(failed),
          Effect.withSpan("DocumentContentStore.put")
        ),
      get: (key) =>
        Effect.gen(function* () {
          const bytes = yield* Effect.tryPromise({
            try: async (signal) =>
              new Uint8Array(
                await (
                  await files.download(key, { signal, retries: 0 })
                ).arrayBuffer()
              ),
            catch: (cause) => cause,
          });
          const plain = yield* cipher.open(aad(key), bytes);
          return yield* Effect.try({
            try: () => decoder.decode(plain),
            catch: (cause) => cause,
          });
        }).pipe(
          Effect.tapErrorCause(
            logFailure("Document content could not be read")
          ),
          Effect.mapError(missingOrFailed),
          Effect.withSpan("DocumentContentStore.get")
        ),
      remove: (key) =>
        Effect.tryPromise({
          try: (signal) => files.delete(key, { signal, retries: 0 }),
          catch: (cause) => cause,
        }).pipe(
          Effect.catchAllCause(
            logFailure("Document content could not be deleted")
          ),
          Effect.withSpan("DocumentContentStore.remove")
        ),
      revisionKeys: (organizationId, before) =>
        Stream.paginateEffect(undefined as string | undefined, (cursor) =>
          Effect.tryPromise({
            try: (signal) =>
              files.list({
                prefix: `org/${organizationId}/documents/`,
                cursor,
                limit: LIST_PAGE_SIZE,
                signal,
              }),
            catch: (cause) => cause,
          }).pipe(
            Effect.map(
              (page) =>
                [
                  page.items
                    .filter(
                      (file) =>
                        revisionIdOfKey(file.key) !== null &&
                        (file.lastModified ?? Number.POSITIVE_INFINITY) <
                          before.getTime()
                    )
                    .map((file) => file.key),
                  Option.fromNullable(page.cursor),
                ] as const
            ),
            Effect.tapErrorCause(
              logFailure("Document content could not be listed")
            ),
            Effect.mapError(failed)
          )
        ).pipe(Stream.withSpan("DocumentContentStore.revisionKeys")),
    });
  });
export const DocumentContentStoreLive = Layer.scoped(
  DocumentContentStore,
  Effect.gen(function* () {
    if ((yield* blobBackend) === "fs") {
      return yield* makeDocumentContentStore(yield* fileSystem);
    }
    const bucket = yield* Config.string("DOCUMENTS_BUCKET").pipe(
      Config.orElse(() => attachmentsBucket)
    );
    const options = yield* awsClient("S3");
    const files = yield* Effect.acquireRelease(
      Effect.sync(
        () =>
          new Files({
            adapter: s3({ bucket, ...options }),
            retries: 0,
            timeout: 15_000,
          })
      ),
      (value) => Effect.sync(() => value.raw.destroy())
    );
    return yield* makeDocumentContentStore(files);
  })
);
