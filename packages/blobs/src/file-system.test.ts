import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BlobMissing, makeFileSystem } from "./file-system";

let temp = "";
beforeEach(async () => {
  temp = await mkdtemp(join(tmpdir(), "avazal-blobs-"));
});
afterEach(() => rm(temp, { force: true, recursive: true }));

test("bytes and metadata survive a reopen and paginate within an organization", async () => {
  const root = join(temp, "blobs");
  const key = "org/demo/documents/one.bin";
  const bytes = Buffer.from([0, 255, 128, 1]);
  const fs = await makeFileSystem(root);
  const modified = new Date("2026-03-01T00:00:00Z");
  await fs.put(key, {
    bytes,
    size: 3,
    contentType: "text/plain",
    lastModified: modified,
  });

  await fs.upload("org/demo/documents/two.bin", bytes, {
    contentType: "image/png",
  });
  await fs.upload("org/other/documents/three.bin", bytes, {
    contentType: "image/png",
  });
  const reopened = await makeFileSystem(root);
  expect(await reopened.head(key)).toEqual({
    size: 3,
    contentType: "text/plain",
  });
  expect((await reopened.get(key)).bytes).toEqual(bytes);
  const first = await reopened.list({
    prefix: "org/demo/documents/",
    limit: 1,
  });
  expect(first.items.map((item) => item.key)).toEqual([key]);
  expect(first.cursor).toBe(key);
  expect(first.items[0]?.lastModified).toBe(modified.getTime());
  const second = await reopened.list({
    prefix: "org/demo/documents/",
    limit: 1,
    cursor: first.cursor,
  });
  expect(second.items.map((item) => item.key)).toEqual([
    "org/demo/documents/two.bin",
  ]);
  expect(second.cursor).toBeUndefined();
  await reopened.delete(key);
  await expect(reopened.get(key)).rejects.toBeInstanceOf(BlobMissing);
});

test("rejects traversal and never follows object or directory symlinks", async () => {
  const root = join(temp, "blobs");
  const outside = join(temp, "outside");
  await writeFile(outside, "outside");
  const fs = await makeFileSystem(root);
  await symlink(temp, join(root, "link"), "dir");
  await symlink(outside, join(root, "file"));
  for (const key of [
    "../outside",
    "demo/../../outside",
    "/outside",
    "a\\..\\outside",
    "%2e%2e/outside",
    "link/outside",
    "file",
  ]) {
    await expect(fs.get(key)).rejects.toThrow();
  }
  await expect(
    fs.put("link/outside", {
      bytes: Buffer.from("replacement"),
      size: 11,
      contentType: "text/plain",
    })
  ).rejects.toThrow();
  expect(await Bun.file(outside).text()).toBe("outside");
});

test("concurrent replacements publish a complete object with matching metadata", async () => {
  const fs = await makeFileSystem(join(temp, "blobs"));
  const key = "org/demo/file.bin";
  const first = {
    bytes: Buffer.alloc(2048, 1),
    size: 1024,
    contentType: "text/plain",
  };
  const second = {
    bytes: Buffer.alloc(1024, 2),
    size: 512,
    contentType: "image/png",
  };
  await fs.put(key, first);
  await Promise.all([
    fs.put(key, second),
    fs.put(key, first),
    (async () => {
      for (let i = 0; i < 20; i++) {
        const object = await fs.get(key);
        expect(object).toEqual(
          object.contentType === first.contentType ? first : second
        );
      }
    })(),
  ]);
});
