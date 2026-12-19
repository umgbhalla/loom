import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
  lstat,
  mkdir,
  open,
  readdir,
  realpath,
  rename,
  rm,
  utimes,
  writeFile,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { Config, Effect, Schema } from "effect";

const SEGMENT = /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/;
const HEADER_LENGTH_BYTES = 4;
const MAX_HEADER_BYTES = 4096;
const Metadata = Schema.Struct({
  contentType: Schema.String,
  size: Schema.Int.pipe(Schema.nonNegative()),
});
const decodeMetadata = Schema.decodeUnknownSync(Schema.parseJson(Metadata));

type Metadata = typeof Metadata.Type;

interface BlobObject extends Metadata {
  readonly bytes: Uint8Array;
  readonly lastModified?: Date;
}

export class BlobMissing extends Error {}

export const blobBackend = Schema.Config(
  "BLOB_BACKEND",
  Schema.Literal("s3", "fs")
).pipe(Config.withDefault("s3"));

const segmentsOf = (key: string) => {
  const segments = key.split("/");
  if (!segments.every((segment) => SEGMENT.test(segment))) {
    throw new Error("Invalid blob key");
  }
  return segments;
};

const isMissing = (cause: unknown) =>
  cause instanceof Error && "code" in cause && cause.code === "ENOENT";

const missingAs = (key: string, cause: unknown): never => {
  if (isMissing(cause)) {
    throw new BlobMissing(key);
  }
  throw cause;
};

export const makeFileSystem = async (directory: string) => {
  const dir = resolve(directory);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const root = await realpath(dir);

  const parentOf = async (segments: readonly string[], create: boolean) => {
    let parent = root;
    for (const segment of segments) {
      parent = join(parent, segment);
      if (create) {
        await mkdir(parent, { mode: 0o700 }).catch((cause: unknown) => {
          if (
            !(
              cause instanceof Error &&
              "code" in cause &&
              cause.code === "EEXIST"
            )
          ) {
            throw cause;
          }
        });
      }
      if (!(await lstat(parent)).isDirectory()) {
        throw new Error("Invalid blob directory");
      }
    }
    return parent;
  };

  const pathOf = async (key: string, create = false) => {
    const parts = segmentsOf(key);
    const leaf = parts.pop() ?? "";
    return join(await parentOf(parts, create), leaf);
  };

  const inspect = async <A>(
    key: string,
    read: (
      file: Awaited<ReturnType<typeof open>>,
      data: Metadata,
      offset: number
    ) => Promise<A>
  ) => {
    try {
      const file = await open(await pathOf(key), constants.O_NOFOLLOW);
      try {
        const length = Buffer.alloc(HEADER_LENGTH_BYTES);
        const frame = await file.read(length, 0, length.length, 0);
        const size = length.readUInt32BE(0);
        if (frame.bytesRead !== length.length || size > MAX_HEADER_BYTES) {
          throw new Error("Invalid blob header");
        }
        const header = Buffer.alloc(size);
        const result = await file.read(header, 0, size, length.length);
        if (result.bytesRead !== size) {
          throw new Error("Incomplete blob header");
        }
        return await read(
          file,
          decodeMetadata(header.toString()),
          length.length + size
        );
      } finally {
        await file.close();
      }
    } catch (cause) {
      return missingAs(key, cause);
    }
  };

  const head = (key: string) =>
    inspect(key, (_, info) => Promise.resolve(info));

  const get = (key: string) =>
    inspect(key, async (file, info, offset) => {
      const length = (await file.stat()).size - offset;
      const bytes = Buffer.alloc(length);
      let cursor = 0;
      while (cursor < length) {
        const { bytesRead } = await file.read(
          bytes,
          cursor,
          length - cursor,
          offset + cursor
        );
        if (bytesRead === 0) {
          throw new Error("Incomplete blob body");
        }
        cursor += bytesRead;
      }
      return { ...info, bytes };
    });

  const put = async (
    key: string,
    { bytes, contentType, size, lastModified }: BlobObject
  ) => {
    const target = await pathOf(key, true);
    const temp = join(target, "..", `.tmp-${randomUUID()}`);
    const header = Buffer.from(JSON.stringify({ contentType, size }));
    if (header.length > MAX_HEADER_BYTES) {
      throw new Error("Blob metadata is too large");
    }
    const length = Buffer.alloc(HEADER_LENGTH_BYTES);
    length.writeUInt32BE(header.length);
    try {
      await writeFile(temp, Buffer.concat([length, header, bytes]), {
        flag: "wx",
        mode: 0o600,
        flush: true,
      });
      if (lastModified) {
        await utimes(temp, lastModified, lastModified);
      }
      await rename(temp, target);
    } finally {
      await rm(temp, { force: true });
    }
  };

  const remove = async (key: string) => {
    try {
      await rm(await pathOf(key), { force: true });
    } catch (cause) {
      if (!isMissing(cause)) {
        throw cause;
      }
    }
  };

  const statIfPresent = (path: string) =>
    lstat(path).catch((cause: unknown) => {
      if (!isMissing(cause)) {
        throw cause;
      }
      return;
    });

  const listEntries = async (parts: readonly string[]) => {
    try {
      const parent = await parentOf(parts, false);
      return await readdir(parent, { recursive: true, withFileTypes: true });
    } catch (cause) {
      if (isMissing(cause)) {
        return [];
      }
      throw cause;
    }
  };

  const list = async ({
    prefix,
    cursor,
    limit,
  }: {
    readonly prefix: string;
    readonly cursor?: string;
    readonly limit: number;
  }) => {
    const parts = segmentsOf(
      prefix.endsWith("/") ? prefix.slice(0, -1) : prefix
    );
    const items: { key: string; lastModified: number }[] = [];
    for (const entry of await listEntries(parts)) {
      if (!(entry.isFile() && SEGMENT.test(entry.name))) {
        continue;
      }
      const path = join(entry.parentPath, entry.name);
      const key = path.slice(root.length + 1);
      if (cursor !== undefined && key <= cursor) {
        continue;
      }
      const file = await statIfPresent(path);
      if (file?.isFile()) {
        items.push({ key, lastModified: file.mtimeMs });
      }
    }
    items.sort((left, right) =>
      left.key < right.key ? -1 : Number(left.key > right.key)
    );
    return {
      items: items.slice(0, limit),
      cursor: items.length > limit ? items[limit - 1]?.key : undefined,
    };
  };

  return {
    get,
    head,
    list,
    put,
    delete: remove,
    upload: (
      key: string,
      bytes: Uint8Array,
      options: { readonly contentType: string }
    ) =>
      put(key, {
        bytes,
        size: bytes.byteLength,
        contentType: options.contentType,
      }),
    download: async (key: string) => {
      const { bytes } = await get(key);
      return { arrayBuffer: () => Promise.resolve(bytes.buffer) };
    },
  };
};

export const fileSystem = Effect.flatMap(
  Config.string("BLOB_DIR").pipe(
    Config.validate({
      message: "BLOB_DIR must name a directory",
      validation: (directory) => directory.trim().length > 0,
    })
  ),
  (directory) => Effect.promise(() => makeFileSystem(directory))
);
