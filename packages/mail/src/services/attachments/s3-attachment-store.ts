import { blobBackend } from "@avazal/blobs/file-system";
import { attachmentsBucket, awsClient } from "@avazal/config";
import type { AttachmentKey } from "@avazal/schema/mail/content/attachment";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  NoSuchKey,
  NotFound,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { Config, Duration, Effect, Layer, Option } from "effect";
import { AttachmentMissing } from "../../domain/attachment";
import { sealedStorage } from "../../repositories/sealing/sealed-objects";
import {
  AttachmentStore,
  makeAttachmentStore,
  type ObjectBackend,
} from "./attachment-store";
import { fsAttachmentStore } from "./fs-attachment-store";

const AttachmentsConfig = Config.all({
  bucket: attachmentsBucket,
  client: awsClient("S3"),
});

const PLAIN_SIZE = "plain-size";
const S3_TIMEOUT = Duration.seconds(30);

const isMissing = (error: unknown) =>
  error instanceof NoSuchKey || error instanceof NotFound;

const s3 = <A>(run: (abortSignal: AbortSignal) => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: (cause) => cause }).pipe(
    Effect.timeout(S3_TIMEOUT)
  );

const missingAs = (key: AttachmentKey) => (cause: unknown) =>
  isMissing(cause)
    ? Effect.fail(new AttachmentMissing({ key }))
    : Effect.die(cause);

export const s3Backend = (client: S3Client, bucket: string): ObjectBackend => ({
  head: (key) =>
    s3((abortSignal) =>
      client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }), {
        abortSignal,
      })
    ).pipe(
      Effect.map((found) =>
        Option.some({
          size: Number(
            found.Metadata?.[PLAIN_SIZE] ?? found.ContentLength ?? 0
          ),
          contentType: found.ContentType ?? "application/octet-stream",
        })
      ),
      Effect.catchAll((cause) =>
        isMissing(cause) ? Effect.succeedNone : Effect.die(cause)
      )
    ),
  get: (key) =>
    s3(async (abortSignal) => {
      const found = await client.send(
        new GetObjectCommand({ Bucket: bucket, Key: key }),
        { abortSignal }
      );
      return (await found.Body?.transformToByteArray()) ?? new Uint8Array();
    }).pipe(Effect.catchAll(missingAs(key))),
  put: (key, object) =>
    s3((abortSignal) =>
      client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: object.bytes,
          ContentType: object.contentType,
          Metadata: { [PLAIN_SIZE]: String(object.size) },
        }),
        { abortSignal }
      )
    ).pipe(Effect.asVoid, Effect.orDie),
  delete: (key) =>
    s3((abortSignal) =>
      client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }), {
        abortSignal,
      })
    ).pipe(Effect.asVoid, Effect.orDie),
});

export const s3AttachmentStore = (client: S3Client, bucket: string) =>
  Effect.map(sealedStorage(s3Backend(client, bucket)), makeAttachmentStore);

export const AttachmentStoreLive = Layer.scoped(
  AttachmentStore,
  Effect.gen(function* () {
    if ((yield* blobBackend) === "fs") {
      return yield* fsAttachmentStore;
    }
    const config = yield* AttachmentsConfig;
    const client = yield* Effect.acquireRelease(
      Effect.sync(() => new S3Client(config.client)),
      (created) => Effect.sync(() => created.destroy())
    );
    return yield* s3AttachmentStore(client, config.bucket);
  })
);
