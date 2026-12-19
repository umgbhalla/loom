import { blobBackend, fileSystem } from "@avazal/blobs/file-system";
import { attachmentsBucket, awsClient } from "@avazal/config";
import { orgScope } from "@avazal/crypto/scopes/scope";
import { Cipher } from "@avazal/crypto/sealing/cipher";
import type { SealedBlobs } from "@avazal/crypto/sealing/sealed-registry";
import type { ArtifactId } from "@avazal/schema/agents/runs/artifacts";
import { Context, Effect, Layer } from "effect";
import { Files } from "files-sdk";
import { s3 } from "files-sdk/s3";

export const ArtifactObjects: SealedBlobs = {
  name: "agent_artifacts",
  scope: orgScope,
};

export interface ArtifactBlob {
  readonly id: ArtifactId;
  readonly index: number;
  readonly organizationId: string;
}

export class ArtifactContent extends Context.Tag(
  "@avazal/agents/ArtifactContent"
)<
  ArtifactContent,
  {
    readonly put: (
      blob: ArtifactBlob,
      bytes: Uint8Array
    ) => Effect.Effect<void>;
    readonly get: (blob: ArtifactBlob) => Effect.Effect<Uint8Array>;
  }
>() {}

const keyOf = ({ id, index, organizationId }: ArtifactBlob) =>
  `org/${organizationId}/artifacts/${id}/${index}.enc`;

const aad = (key: string) => `${ArtifactObjects.name}:${key}`;

interface ArtifactFiles {
  readonly download: (
    key: string,
    options: {
      readonly signal: AbortSignal;
      readonly retries: number;
    }
  ) => Promise<{ readonly arrayBuffer: () => Promise<ArrayBuffer> }>;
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

export const makeArtifactContent = (files: ArtifactFiles) =>
  Effect.map(Cipher, (cipher) =>
    ArtifactContent.of({
      put: (blob, bytes) => {
        const key = keyOf(blob);
        return cipher.seal(orgScope(blob.organizationId), aad(key), bytes).pipe(
          Effect.flatMap((sealed) =>
            Effect.tryPromise((signal) =>
              files.upload(key, sealed, {
                contentType: "application/octet-stream",
                retries: 0,
                signal,
              })
            )
          ),
          Effect.asVoid,
          Effect.orDie,
          Effect.withSpan("ArtifactContent.put")
        );
      },
      get: (blob) => {
        const key = keyOf(blob);
        return Effect.tryPromise(
          async (signal) =>
            new Uint8Array(
              await (
                await files.download(key, { signal, retries: 0 })
              ).arrayBuffer()
            )
        ).pipe(
          Effect.flatMap((sealed) => cipher.open(aad(key), sealed)),
          Effect.orDie,
          Effect.withSpan("ArtifactContent.get")
        );
      },
    })
  );

export const ArtifactContentLive = Layer.scoped(
  ArtifactContent,
  Effect.gen(function* () {
    if ((yield* blobBackend) === "fs") {
      return yield* makeArtifactContent(yield* fileSystem);
    }
    const bucket = yield* attachmentsBucket;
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
    return yield* makeArtifactContent(files);
  })
);
