import { randomUUID } from "node:crypto";
import { Database } from "@avazal/db/client";
import { WorkspaceCryptoLive } from "@avazal/db/keys/workspace-crypto";
import { queueDeduplication, queueMessage } from "@avazal/db/schema";
import { Listener } from "@avazal/db-client/listener";
import type { Message } from "@aws-sdk/client-sqs";
import { and, eq, gt, lte, sql } from "drizzle-orm";
import { Effect, PubSub, Runtime } from "effect";
import { DEFAULT_MAX_RECEIVES } from "./job-queue-config";
import { queueBody } from "./queue-body";
import type { QueueTransportFor } from "./queue-transport";
import { isFifoQueue, type OutgoingMessage } from "./sqs-messages";

const CHANNEL = "job_queue_ready";
const DEDUP_SECONDS = 300;
const POLL_MILLIS = 1000;
const now = sql<Date>`statement_timestamp()`;

const notify = (queue: string) => sql`select pg_notify(${CHANNEL}, ${queue})`;

const deadLetterQueue = (queue: string) =>
  isFifoQueue(queue) ? `${queue.slice(0, -5)}-dlq.fifo` : `${queue}-dlq`;

interface Claimed extends Record<string, unknown> {
  body: Uint8Array;
  group_id: string;
  id: string;
  queue: string;
  receipt: string | null;
  receive_count: number;
}

const toMessage = (row: Claimed, body: string): Message => ({
  MessageId: row.id,
  Body: body,
  ReceiptHandle: row.receipt ?? undefined,
  Attributes: {
    MessageGroupId: row.group_id,
    ApproximateReceiveCount: String(row.receive_count),
  },
});

const valuesOf = (
  queue: string,
  message: OutgoingMessage,
  body: Uint8Array
) => ({
  queue,
  body,
  groupId: message.groupId,
  availableAt: sql<Date>`greatest(
    ${now} + make_interval(secs => ${message.delaySeconds ?? 0}),
    to_timestamp(${(message.deferUntil ?? 0) / 1000})
  )`,
});

export const makePostgresTransport = Effect.gen(function* () {
  const db = yield* Database;
  const bodies = yield* queueBody;
  const listener = yield* Listener;
  const runtime = yield* Effect.runtime<never>();
  const notifications = yield* PubSub.sliding<string>(256);
  const publish = (queue: string) => PubSub.publish(notifications, queue);
  yield* Effect.forkScoped(
    listener.listen({
      channels: [CHANNEL],
      onNotification: (_, queue) =>
        Runtime.runSync(runtime)(publish(queue ?? "")),
      onReconnect: Effect.asVoid(publish("")),
    })
  );

  const transportFor: QueueTransportFor = (config) => {
    const queue = config.queueUrl;
    const fifo = isFifoQueue(queue);
    const dlq = deadLetterQueue(queue);
    const max = config.maxReceives ?? DEFAULT_MAX_RECEIVES;
    const redrive = !(queue.endsWith("-dlq") || queue.endsWith("-dlq.fifo"));
    const atLimit = sql`${redrive} and q.receive_count >= ${max}`;

    const sendBatch = async (
      messages: readonly OutgoingMessage[],
      signal: AbortSignal
    ) => {
      const sealed = await Runtime.runPromise(runtime)(
        Effect.forEach(messages, (message) => {
          const id = randomUUID();
          return Effect.map(bodies.seal(id, message.body), (body) => ({
            ...valuesOf(queue, message, body),
            id,
            deduplicationId: message.deduplicationId,
          }));
        }),
        { signal }
      );
      return db.transaction(async (tx) => {
        signal.throwIfAborted();
        if (fifo) {
          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtextextended(${`job_queue:${queue}`}, 0))`
          );
          await tx
            .delete(queueDeduplication)
            .where(
              and(
                eq(queueDeduplication.queue, queue),
                lte(queueDeduplication.expiresAt, now)
              )
            );
          for (const { deduplicationId, ...message } of sealed) {
            signal.throwIfAborted();
            const seen = await tx
              .insert(queueDeduplication)
              .values({
                queue,
                deduplicationId,
                expiresAt: sql`${now} + make_interval(secs => ${DEDUP_SECONDS})`,
              })
              .onConflictDoNothing()
              .returning({ id: queueDeduplication.deduplicationId });
            if (seen.length > 0) {
              await tx.insert(queueMessage).values(message);
            }
          }
        } else if (sealed.length > 0) {
          await tx.insert(queueMessage).values(sealed);
        }
        await tx.execute(notify(queue));
        return [];
      });
    };

    const claim = () =>
      db.transaction(async (tx) => {
        const { rows } = await tx.execute<Claimed>(sql`
          with ready as (
            select m.id from queue_messages m
            where m.queue = ${queue} and m.available_at <= ${now}
            and (not ${fifo} or not exists (
              select 1 from queue_messages earlier
              where earlier.queue = m.queue and earlier.group_id = m.group_id
              and earlier.sequence < m.sequence
            ))
            order by m.sequence
            limit ${config.batchSize}
            for update of m skip locked
          )
          update queue_messages q set
            queue = case when ${atLimit} then ${dlq} else q.queue end,
            receipt = case when ${atLimit} then null else gen_random_uuid() end,
            receive_count = case when ${atLimit} then q.receive_count else q.receive_count + 1 end,
            available_at = case when ${atLimit} then ${now}
              else ${now} + make_interval(secs => ${config.visibilityTimeoutSeconds}) end
          from ready where q.id = ready.id
          returning q.id, q.queue, q.body, q.group_id, q.receipt, q.receive_count
        `);
        if (rows.some((row) => row.queue === dlq)) {
          await tx.execute(notify(queue));
          await tx.execute(notify(dlq));
        }
        return rows;
      });

    const receive = (signal: AbortSignal) =>
      Runtime.runPromise(runtime)(
        Effect.gen(function* () {
          const subscription = yield* PubSub.subscribe(notifications);
          const until = performance.now() + config.waitTimeSeconds * 1000;
          const wake = Effect.filterOrElse(
            subscription.take,
            (name) => name === queue || name === "",
            () => Effect.fail(undefined)
          ).pipe(Effect.retry({ while: () => true }));
          while (true) {
            const rows = yield* Effect.tryPromise(claim);
            const messages = rows.filter((row) => row.queue === queue);
            if (messages.length > 0) {
              return yield* Effect.forEach(messages, (message) =>
                Effect.map(bodies.open(message.id, message.body), (body) =>
                  toMessage(message, body)
                )
              );
            }
            if (rows.length > 0) {
              continue;
            }
            const remaining = until - performance.now();
            if (remaining <= 0) {
              return [];
            }
            yield* Effect.timeoutOption(wake, Math.min(remaining, POLL_MILLIS));
          }
        }).pipe(Effect.scoped),
        { signal }
      );

    const held = (message: Message) =>
      message.MessageId && message.ReceiptHandle
        ? and(
            eq(queueMessage.queue, queue),
            eq(queueMessage.id, message.MessageId),
            eq(queueMessage.receipt, message.ReceiptHandle),
            gt(queueMessage.availableAt, now)
          )
        : sql`false`;

    return {
      batchConcurrency: fifo ? 1 : undefined,
      send: (message, signal) => sendBatch([message], signal),
      sendBatch,
      receive,
      remove: (message) =>
        db.transaction(async (tx) => {
          const deleted = await tx
            .delete(queueMessage)
            .where(held(message))
            .returning({ id: queueMessage.id });
          if (deleted.length > 0 && fifo) {
            await tx.execute(notify(queue));
          }
        }),
      changeVisibility: (message, seconds) =>
        db.transaction(async (tx) => {
          const changed = await tx
            .update(queueMessage)
            .set({
              availableAt: sql`${now} + make_interval(secs => ${seconds})`,
              ...(seconds === 0 ? { receipt: null } : {}),
            })
            .where(held(message))
            .returning({ id: queueMessage.id });
          if (changed.length > 0 && seconds === 0) {
            await tx.execute(notify(queue));
          }
        }),
    };
  };

  return transportFor;
}).pipe(Effect.provide(WorkspaceCryptoLive));
