import { expect } from "bun:test";
import { randomUUID } from "node:crypto";
import { TestDatabase } from "@avazal/db/testing/test-database";
import { Listener } from "@avazal/db-client/listener";
import { it } from "@avazal/testing/effect-test";
import { ConfigProvider, Effect, Layer } from "effect";
import { makePostgresTransport } from "../src/postgres-queue";
import { QueueBackend, QueueBackendLive } from "../src/queue-backend";

const provider = ConfigProvider.fromMap(
  new Map([
    ["QUEUE_BACKEND", "postgres"],
    ["LOCAL_DATA_MASTER_KEY", "0123456789abcdef".repeat(4)],
  ])
);

const live = QueueBackendLive.pipe(
  Layer.provide(Layer.setConfigProvider(provider)),
  Layer.provideMerge(TestDatabase)
);

const signal = new AbortController().signal;
const envelope = (body: string, groupId = "one", deduplicationId = body) => ({
  body,
  groupId,
  deduplicationId,
});
const config = (queueUrl: string) => ({
  queueUrl,
  visibilityTimeoutSeconds: 1,
  waitTimeSeconds: 0,
  batchSize: 10,
  concurrency: 2,
});

const only = <A>(items: readonly A[]): A => {
  expect(items).toHaveLength(1);
  return items[0] as A;
};

it.live(live)("Postgres queue", ({ effect }) => {
  effect(
    "extends visibility, redelivers after expiry, and deletes only on current ack",
    () =>
      Effect.gen(function* () {
        const queue = (yield* QueueBackend)(config("visibility"));
        yield* Effect.promise(async () => {
          await queue.send(envelope("keep"), signal);
          const first = only(await queue.receive(signal));
          expect(first.Attributes?.ApproximateReceiveCount).toBe("1");
          await queue.changeVisibility(first, 2, signal);
          await Bun.sleep(1100);
          expect(await queue.receive(signal)).toEqual([]);
          await Bun.sleep(1000);
          const next = only(await queue.receive(signal));
          expect(next.Attributes?.ApproximateReceiveCount).toBe("2");
          expect(next.ReceiptHandle).not.toBe(first.ReceiptHandle);
          await queue.remove(first, signal);
          await queue.changeVisibility(next, 0, signal);
          const third = only(await queue.receive(signal));
          await queue.remove(third, signal);
          expect(await queue.receive(signal)).toEqual([]);
        });
      })
  );

  effect("moves a failed delivery to its DLQ after five receives", () =>
    Effect.gen(function* () {
      const backend = yield* QueueBackend;
      const queue = backend(config("redrive.fifo"));
      const dlq = backend(config("redrive-dlq.fifo"));
      yield* Effect.promise(async () => {
        await queue.sendBatch(
          [envelope("poison"), envelope("following")],
          signal
        );
        for (let count = 1; count <= 5; count++) {
          const message = only(await queue.receive(signal));
          expect(message.Body).toBe("poison");
          expect(message.Attributes?.ApproximateReceiveCount).toBe(
            String(count)
          );
          await queue.changeVisibility(message, 0, signal);
        }
        expect(only(await queue.receive(signal)).Body).toBe("following");
        expect(only(await dlq.receive(signal)).Body).toBe("poison");
      });
    })
  );

  effect("preserves FIFO within each group with two concurrent receivers", () =>
    Effect.gen(function* () {
      const backend = yield* QueueBackend;
      const settings = { ...config("ordered.fifo"), batchSize: 1 };
      const a = backend(settings);
      const b = backend(settings);
      yield* Effect.promise(async () => {
        await a.sendBatch(
          [
            envelope("a1"),
            envelope("a2"),
            envelope("b1", "two"),
            envelope("a3"),
            envelope("b2", "two"),
          ],
          signal
        );
        const first = (
          await Promise.all([a.receive(signal), b.receive(signal)])
        ).map(only);
        expect(first.map((item) => item.Body).sort()).toEqual(["a1", "b1"]);
        expect(await a.receive(signal)).toEqual([]);
        const a1 = first.find((item) => item.Body === "a1");
        if (a1 === undefined) {
          throw new Error("Missing a1");
        }
        await b.remove(a1, signal);
        const second = await Promise.all([
          a.receive(signal),
          b.receive(signal),
        ]);
        expect(only(second.flat()).Body).toBe("a2");
        await a.remove(only(second.flat()), signal);
        expect(only(await b.receive(signal)).Body).toBe("a3");
      });
    })
  );

  effect(
    "deduplicates concurrent sends and retains the id after acknowledgement",
    () =>
      Effect.gen(function* () {
        const queue = (yield* QueueBackend)(config("dedup.fifo"));
        yield* Effect.promise(async () => {
          await Promise.all([
            queue.send(envelope("first", "one", "same"), signal),
            queue.send(envelope("second", "two", "same"), signal),
          ]);
          const message = only(await queue.receive(signal));
          await queue.remove(message, signal);
          await queue.send(envelope("repeat", "three", "same"), signal);
          expect(await queue.receive(signal)).toEqual([]);
        });
      })
  );

  effect("delays jobs and reads ten standard messages in one claim", () =>
    Effect.gen(function* () {
      const queue = (yield* QueueBackend)(config("batch"));
      yield* Effect.promise(async () => {
        const messages = Array.from({ length: 11 }, (_, index) =>
          envelope(String(index))
        );
        await queue.send({ ...envelope("delayed"), delaySeconds: 1 }, signal);
        await queue.sendBatch(messages, signal);
        const first = await queue.receive(signal);
        expect(first).toHaveLength(10);
        await Promise.all(first.map((item) => queue.remove(item, signal)));
        const next = only(await queue.receive(signal));
        expect(next.Body).toBe("10");
        await queue.remove(next, signal);
        await Bun.sleep(1050);
        expect(only(await queue.receive(signal)).Body).toBe("delayed");
      });
    })
  );

  effect(
    "wakes on a committed notification and falls back to polling without the listener",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const queueUrl = randomUUID();
          const settings = { ...config(queueUrl), waitTimeSeconds: 4 };
          const notified = (yield* QueueBackend)(settings);
          const polling = (yield* makePostgresTransport.pipe(
            Effect.provideService(
              Listener,
              Listener.of({ listen: () => Effect.never })
            ),
            Effect.withConfigProvider(provider)
          ))(settings);
          yield* Effect.promise(async () => {
            const start = performance.now();
            const waiting = notified.receive(signal);
            await Bun.sleep(150);
            await notified.send(envelope("notification"), signal);
            const first = only(await waiting);
            expect(first.Body).toBe("notification");
            expect(performance.now() - start).toBeLessThan(950);
            await notified.remove(first, signal);
            const fallback = polling.receive(signal);
            await Bun.sleep(150);
            await notified.send(envelope("fallback"), signal);
            expect(only(await fallback).Body).toBe("fallback");
          });
        })
      )
  );
});
