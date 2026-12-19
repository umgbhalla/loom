import { randomUUID } from "node:crypto";
import { BlobMissing, fileSystem } from "@avazal/blobs/file-system";
import { Database, DatabaseLive } from "@avazal/db/client";
import { WorkspaceCryptoLive } from "@avazal/db/keys/workspace-crypto";
import { queueDeduplication, queueMessage } from "@avazal/db/schema";
import { DatabaseConfigLive } from "@avazal/db-client/database-config";
import { queueBody } from "@avazal/jobs/queue-body";
import { localstackSqs } from "@avazal/testing/aws/localstack";
import { requiredEnv } from "@avazal/testing/lane-probe";
import {
  GetObjectCommand,
  paginateListObjectsV2,
  S3Client,
} from "@aws-sdk/client-s3";
import {
  DeleteMessageCommand,
  GetQueueAttributesCommand,
  ReceiveMessageCommand,
} from "@aws-sdk/client-sqs";
import { sql } from "drizzle-orm";
import { Effect, Layer } from "effect";
import resources from "../../../docker/localstack/resources.json";

const loopback = (env: string) => {
  const url = new URL(requiredEnv(env));
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1") {
    throw new Error(`${env} must point to a copied local service on 127.0.0.1`);
  }
  return url.origin;
};

const awsRegion = "us-east-2";
const bucket = "avazal-attachments";
const queueNames = resources.queues.flatMap(({ name, dlq }) => [name, dlq]);

const importBlobs = async (files: Effect.Effect.Success<typeof fileSystem>) => {
  const s3 = new S3Client({
    endpoint: loopback("LEGACY_S3_ENDPOINT"),
    region: awsRegion,
    forcePathStyle: true,
    credentials: {
      accessKeyId: "avazal-local",
      secretAccessKey: requiredEnv("LEGACY_S3_SECRET"),
    },
  });
  let imported = 0;
  try {
    for await (const page of paginateListObjectsV2(
      { client: s3 },
      { Bucket: bucket }
    )) {
      for (const { Key } of page.Contents ?? []) {
        if (Key === undefined) {
          continue;
        }
        if (
          await files.head(Key).catch((error: unknown) => {
            if (!(error instanceof BlobMissing)) {
              throw error;
            }
            return null;
          })
        ) {
          continue;
        }
        const object = await s3.send(
          new GetObjectCommand({ Bucket: bucket, Key })
        );
        if (object.Body === undefined) {
          throw new Error("Legacy blob response had no body");
        }
        const bytes = await object.Body.transformToByteArray();
        await files.put(Key, {
          bytes,
          lastModified: object.LastModified,
          size: Number(object.Metadata?.["plain-size"] ?? bytes.length),
          contentType: object.ContentType ?? "application/octet-stream",
        });
        imported++;
      }
    }
  } finally {
    s3.destroy();
  }
  return imported;
};

const importQueue = async (
  db: typeof Database.Service,
  sqs: ReturnType<typeof localstackSqs>,
  endpoint: string,
  queue: string,
  seal: (id: string, body: string) => Promise<Uint8Array>
) => {
  const QueueUrl = `${endpoint}/000000000000/${queue}`;
  let imported = 0;
  while (true) {
    const { Messages } = await sqs.send(
      new ReceiveMessageCommand({
        QueueUrl,
        MaxNumberOfMessages: 10,
        WaitTimeSeconds: 1,
        VisibilityTimeout: 30,
        MessageSystemAttributeNames: [
          "ApproximateReceiveCount",
          "MessageGroupId",
          "MessageDeduplicationId",
        ],
        MessageAttributeNames: ["deferUntil"],
      })
    );
    if (!Messages?.length) {
      const { Attributes } = await sqs.send(
        new GetQueueAttributesCommand({
          QueueUrl,
          AttributeNames: [
            "ApproximateNumberOfMessages",
            "ApproximateNumberOfMessagesDelayed",
            "ApproximateNumberOfMessagesNotVisible",
          ],
        })
      );
      if (Object.values(Attributes ?? {}).some((value) => Number(value) > 0)) {
        throw new Error(
          `${queue} still has pending deliveries. Run the import again after they become visible.`
        );
      }
      return imported;
    }
    for (const message of Messages) {
      const { MessageId, Body, ReceiptHandle, Attributes, MessageAttributes } =
        message;
      if (
        MessageId === undefined ||
        Body === undefined ||
        ReceiptHandle === undefined
      ) {
        throw new Error("Legacy queue returned an incomplete delivery");
      }
      const deferred = Number(MessageAttributes?.deferUntil?.StringValue ?? 0);
      const groupId = Attributes?.MessageGroupId ?? MessageId;
      const id = randomUUID();
      const body = await seal(id, Body);
      const copied = await db.transaction(async (tx) => {
        const marker = await tx
          .insert(queueDeduplication)
          .values({
            queue: `legacy-import:${queue}`,
            deduplicationId: MessageId,
            expiresAt: sql`'infinity'::timestamptz`,
          })
          .onConflictDoNothing()
          .returning({ id: queueDeduplication.deduplicationId });
        if (marker.length === 0) {
          return false;
        }
        await tx.insert(queueMessage).values({
          id,
          queue,
          body,
          groupId,
          receiveCount: Math.max(
            0,
            Number(Attributes?.ApproximateReceiveCount ?? 1) - 1
          ),
          availableAt: new Date(Math.max(Date.now(), deferred)),
        });
        const deduplicationId = Attributes?.MessageDeduplicationId;
        if (deduplicationId !== undefined) {
          await tx
            .insert(queueDeduplication)
            .values({
              queue,
              deduplicationId,
              expiresAt: new Date(Date.now() + 300_000),
            })
            .onConflictDoNothing();
        }
        return true;
      });
      imported += Number(copied);
      await sqs.send(new DeleteMessageCommand({ QueueUrl, ReceiptHandle }));
    }
  }
};

const program = Effect.gen(function* () {
  const endpoint = loopback("LEGACY_SQS_ENDPOINT");
  const dbUrl = new URL(requiredEnv("DATABASE_URL"));
  if (dbUrl.hostname !== "127.0.0.1") {
    throw new Error("Use a local database on 127.0.0.1");
  }
  const db = yield* Database;
  const bodies = yield* queueBody;
  const files = yield* fileSystem;
  const blobs = yield* Effect.promise(() => importBlobs(files));
  const sqs = localstackSqs(endpoint);
  try {
    for (const name of queueNames) {
      const queue = `avazal-${name}`;
      const imported = yield* Effect.promise(() =>
        importQueue(db, sqs, endpoint, queue, (groupId, body) =>
          Effect.runPromise(bodies.seal(groupId, body))
        )
      );
      console.log(`${queue}: ${imported} imported`);
    }
  } finally {
    sqs.destroy();
  }
  console.log(`${blobs} blobs imported`);
});

await Effect.runPromise(
  program.pipe(
    Effect.provide(
      WorkspaceCryptoLive.pipe(
        Layer.provideMerge(DatabaseLive),
        Layer.provide(DatabaseConfigLive)
      )
    )
  )
);
