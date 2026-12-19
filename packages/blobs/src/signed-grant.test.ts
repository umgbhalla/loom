import { expect } from "bun:test";
import { it } from "@avazal/testing/effect-test";
import { Effect, TestClock } from "effect";
import { makeSignedGrant } from "./signed-grant";

it.effect("rejects invalid, expired, and differently scoped signed URLs", () =>
  Effect.gen(function* () {
    const signer = makeSignedGrant("local-test-secret");
    const put = ["PUT", "org/a/file", "user", "text/plain", "42"];
    const get = ["GET", "org/a/file", "user"];
    const upload = yield* signer.issue(put);
    const download = yield* signer.issue(get);
    expect(yield* signer.verify(upload, put)).toBe(true);
    expect(yield* signer.verify(download, get)).toBe(true);
    expect(yield* signer.verify(download, put)).toBe(false);
    expect(yield* signer.verify(upload, [...put.slice(0, -1), "41"])).toBe(
      false
    );
    expect(
      yield* signer.verify(upload, ["PUT", "org/b/file", ...put.slice(2)])
    ).toBe(false);
    const suffix = upload.endsWith("a") ? "b" : "a";
    expect(yield* signer.verify(upload.slice(0, -1) + suffix, put)).toBe(false);
    yield* TestClock.adjust("5 minutes");
    expect(yield* signer.verify(upload, put)).toBe(false);
    expect(yield* signer.verify(download, get)).toBe(false);
  })
);
