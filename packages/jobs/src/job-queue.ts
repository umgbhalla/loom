import { summarizeCause } from "@avazal/crypto/log-redaction";
import type { Message, SQSClient } from "@aws-sdk/client-sqs";
import {
  Array as Arr,
  Cause,
  Clock,
  Context,
  Duration,
  Effect,
  Either,
  Fiber,
  Layer,
  LogLevel,
  Option,
  Ref,
  Schedule,
  Schema,
} from "effect";
import {
  DEFAULT_JOB_TIMEOUT_SECONDS,
  DEFAULT_MAX_RECEIVES,
  DEFAULT_RETRY_DELAYS_SECONDS,
  type JobQueueConfigShape,
  jobQueueConfig,
} from "./job-queue-config";
import { QueueBackend } from "./queue-backend";
import type { QueueTransport } from "./queue-transport";
import { sqsTransportFor } from "./sqs-client";
import {
  deferUntilOf,
  groupOf,
  isFifoQueue,
  type OutgoingMessage,
  receiveCountOf,
} from "./sqs-messages";

const MAX_VISIBILITY_SECONDS = 43_200;
const MAX_DELAY_SECONDS = 900;
const MIN_DEFER_SECONDS = 1;
const RECEIVE_BACKOFF = Schedule.exponential("1 second").pipe(
  Schedule.union(Schedule.spaced("30 seconds")),
  Schedule.jittered
);
const RESEND_AFTER_RECEIVES = 3;
const SEND_BATCH_SIZE = 10;
const SEND_BATCH_CONCURRENCY = 4;

export interface Envelope {
  readonly body: string;
  readonly deduplicationId: string;
  readonly delaySeconds?: number;
  readonly groupId: string;
}

export interface Delivery {
  readonly body: string;
  readonly groupId: string;
  readonly receiveCount: number;
}

export type Outcome =
  | { readonly _tag: "Done" }
  | { readonly _tag: "Defer"; readonly after: Duration.Duration };

export const Outcome = {
  Done: (): Outcome => ({ _tag: "Done" }),
  Defer: (after: Duration.Duration): Outcome => ({ _tag: "Defer", after }),
};

export class JobQueueError extends Schema.TaggedError<JobQueueError>()(
  "JobQueueError",
  { reason: Schema.String, cause: Schema.Defect }
) {}

export interface JobQueueShape {
  readonly consume: <R>(
    handle: (delivery: Delivery) => Effect.Effect<Outcome, unknown, R>
  ) => Effect.Effect<void, never, R>;
  readonly send: (envelope: Envelope) => Effect.Effect<void, JobQueueError>;
  readonly sendBatch: (
    envelopes: readonly Envelope[]
  ) => Effect.Effect<void, JobQueueError>;
}

export class JobQueue extends Context.Tag("@avazal/jobs/JobQueue")<
  JobQueue,
  JobQueueShape
>() {}

const operation = <A>(
  reason: string,
  run: (signal: AbortSignal) => Promise<A>
) =>
  Effect.tryPromise({
    try: run,
    catch: (cause) => new JobQueueError({ reason, cause }),
  });

export const delaySeconds = (seconds: number) =>
  Math.min(MAX_DELAY_SECONDS, Math.max(0, Math.ceil(seconds)));

const jobTag = Schema.decodeUnknownOption(
  Schema.parseJson(Schema.Struct({ _tag: Schema.String }))
);
const jobOf = (message: Message) =>
  Option.match(jobTag(message.Body), {
    onNone: () => "unknown",
    onSome: ({ _tag }) => _tag,
  });

const visibilitySeconds = (duration: Duration.Duration) =>
  Math.min(
    MAX_VISIBILITY_SECONDS,
    Math.max(MIN_DEFER_SECONDS, Math.ceil(Duration.toSeconds(duration)))
  );

const makeQueue = (
  transport: QueueTransport,
  config: JobQueueConfigShape
): Effect.Effect<JobQueueShape> =>
  Effect.gen(function* () {
    const QueueUrl = config.queueUrl;
    const jobTimeout = config.jobTimeoutSeconds ?? DEFAULT_JOB_TIMEOUT_SECONDS;
    const maxReceives = config.maxReceives ?? DEFAULT_MAX_RECEIVES;
    const retryDelays =
      config.retryDelaysSeconds ?? DEFAULT_RETRY_DELAYS_SECONDS;
    const receiveFailing = yield* Ref.make(false);
    const fifo = isFifoQueue(QueueUrl);
    const groupOfMessage = (message: Message) => groupOf(fifo, message);

    const changeVisibility = (message: Message, seconds: number) =>
      operation("change visibility failed", (signal) =>
        transport.changeVisibility(message, seconds, signal)
      );

    const remove = (message: Message) =>
      operation("delete failed", (signal) => transport.remove(message, signal));

    const send = (message: OutgoingMessage) =>
      operation("send failed", (signal) =>
        transport.send(message, signal)
      ).pipe(Effect.asVoid);

    const outgoing = (envelope: Envelope, now: number): OutgoingMessage => {
      const delay =
        envelope.delaySeconds === undefined
          ? undefined
          : delaySeconds(envelope.delaySeconds);
      return {
        ...envelope,
        delaySeconds: delay,
        deferUntil:
          fifo && delay !== undefined && delay > 0
            ? now + delay * 1000
            : undefined,
      };
    };

    const enqueue = (envelope: Envelope) =>
      Effect.flatMap(Clock.currentTimeMillis, (now) =>
        send(outgoing(envelope, now))
      );

    const sendChunk = (envelopes: readonly Envelope[]) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis;
        const failed = yield* operation("send batch failed", (signal) =>
          transport.sendBatch(
            envelopes.map((envelope) => outgoing(envelope, now)),
            signal
          )
        );
        if (failed.length > 0) {
          return yield* new JobQueueError({
            reason: "send batch failed",
            cause: failed,
          });
        }
      });

    const enqueueBatch = (envelopes: readonly Envelope[]) =>
      Effect.forEach(Arr.chunksOf(envelopes, SEND_BATCH_SIZE), sendChunk, {
        concurrency: transport.batchConcurrency ?? SEND_BATCH_CONCURRENCY,
        discard: true,
      });

    const heartbeat = (message: Message) =>
      changeVisibility(message, config.visibilityTimeoutSeconds).pipe(
        Effect.retry(
          Schedule.spaced("1 second").pipe(Schedule.upTo("5 seconds"))
        ),
        Effect.delay(Duration.seconds(config.visibilityTimeoutSeconds / 3)),
        Effect.forever
      );

    const receive = operation("receive failed", transport.receive).pipe(
      Effect.tap(() =>
        Effect.whenEffect(
          Effect.logInfo("job queue receive recovered"),
          Ref.getAndSet(receiveFailing, false)
        )
      ),
      Effect.tapError((error) =>
        Effect.unlessEffect(
          Effect.logWarning(
            "job queue receive failed, backing off",
            Cause.die(error.cause)
          ),
          Ref.getAndSet(receiveFailing, true)
        )
      ),
      Effect.annotateLogs({ queueUrl: QueueUrl }),
      Effect.retry(RECEIVE_BACKOFF),
      Effect.orDie
    );

    const defer = (message: Message, after: Duration.Duration) =>
      Effect.gen(function* () {
        const receiveCount = receiveCountOf(message);
        if (receiveCount < RESEND_AFTER_RECEIVES) {
          return yield* changeVisibility(message, visibilitySeconds(after));
        }
        const now = yield* Clock.currentTimeMillis;
        yield* send({
          groupId: groupOfMessage(message),
          deduplicationId: `${message.MessageId}:${receiveCount}`,
          body: message.Body ?? "",
          delaySeconds: delaySeconds(Duration.toSeconds(after)),
          deferUntil: now + Duration.toMillis(after),
        });
        yield* remove(message);
      });

    const waitingFor = (message: Message) =>
      Effect.map(Clock.currentTimeMillis, (now) =>
        deferUntilOf(message).pipe(
          Option.map((until) => until - now),
          Option.filter((remaining) => remaining > 0),
          Option.map(Duration.millis)
        )
      );

    const unsettled = (message: Message, cause: Cause.Cause<unknown>) => {
      if (Cause.isInterruptedOnly(cause)) {
        return changeVisibility(message, 0);
      }
      const receiveCount = receiveCountOf(message);
      const deadLetters = receiveCount >= maxReceives;
      const retryIn = deadLetters
        ? 0
        : (retryDelays[Math.min(receiveCount, retryDelays.length) - 1] ?? 0);
      return Effect.logWithLevel(
        deadLetters ? LogLevel.Error : LogLevel.Warning,
        deadLetters ? "job failed, dead-lettering" : "job failed",
        Cause.stripFailures(cause)
      ).pipe(
        Effect.annotateLogs({
          failure: summarizeCause(cause),
          receiveCount,
          retryInSeconds: retryIn,
        }),
        Effect.zipRight(changeVisibility(message, retryIn))
      );
    };

    const consume = <R>(
      handle: (delivery: Delivery) => Effect.Effect<Outcome, unknown, R>
    ) => {
      const settle = (
        message: Message,
        beat: Fiber.RuntimeFiber<never, JobQueueError>
      ) =>
        Effect.gen(function* () {
          const waiting = yield* waitingFor(message);
          if (Option.isSome(waiting)) {
            yield* Fiber.interrupt(beat);
            yield* defer(message, waiting.value);
            return false;
          }
          const delivery = {
            groupId: groupOfMessage(message),
            body: message.Body ?? "",
            receiveCount: receiveCountOf(message),
          };
          const outcome = yield* Effect.interruptible(handle(delivery)).pipe(
            Effect.timeout(Duration.seconds(jobTimeout)),
            Effect.raceFirst(Effect.interruptible(Fiber.join(beat))),
            Effect.sandbox,
            Effect.either
          );
          yield* Fiber.interrupt(beat);
          if (Either.isLeft(outcome)) {
            yield* unsettled(message, outcome.left);
            return false;
          }
          if (outcome.right._tag === "Done") {
            yield* remove(message);
            return true;
          }
          yield* defer(message, outcome.right.after);
          return false;
        }).pipe(
          Effect.annotateLogs({
            groupId: groupOfMessage(message),
            job: jobOf(message),
          })
        );

      const settleGroup = (
        messages: readonly Message[],
        beats: ReadonlyMap<Message, Fiber.RuntimeFiber<never, JobQueueError>>
      ) =>
        Effect.gen(function* () {
          for (const [index, message] of messages.entries()) {
            const beat = beats.get(message);
            if (beat && !(yield* settle(message, beat))) {
              yield* Effect.forEach(messages.slice(index + 1), (rest) => {
                const restBeat = beats.get(rest);
                return Effect.zipRight(
                  restBeat ? Fiber.interrupt(restBeat) : Effect.void,
                  changeVisibility(rest, 0)
                );
              });
              return;
            }
          }
        }).pipe(
          Effect.tapErrorCause((cause) =>
            Effect.logWarning("job settle failed", cause)
          ),
          Effect.ignore
        );

      const settleBatch = (batch: readonly Message[]) =>
        Effect.gen(function* () {
          const beats = new Map(
            yield* Effect.forEach(batch, (message) =>
              Effect.map(
                Effect.forkScoped(Effect.interruptible(heartbeat(message))),
                (beat) => [message, beat] as const
              )
            )
          );
          yield* Effect.forEach(
            Object.values(Arr.groupBy(batch, groupOfMessage)),
            (group) => settleGroup(group, beats),
            { concurrency: "unbounded", discard: true }
          );
        }).pipe(
          Effect.scoped,
          Effect.uninterruptible,
          Effect.withSpan("JobQueue.consume", {
            attributes: { messages: batch.length },
          })
        );

      const poll = receive.pipe(
        Effect.flatMap((batch) =>
          batch.length === 0 ? Effect.void : settleBatch(batch)
        ),
        Effect.forever
      );

      return Effect.forEach(Arr.range(1, config.concurrency), () => poll, {
        concurrency: "unbounded",
        discard: true,
      });
    };

    return JobQueue.of({
      send: (envelope) =>
        enqueue(envelope).pipe(
          Effect.withSpan("JobQueue.send"),
          Effect.annotateLogs({ groupId: envelope.groupId })
        ),
      sendBatch: (envelopes) =>
        enqueueBatch(envelopes).pipe(
          Effect.withSpan("JobQueue.sendBatch"),
          Effect.annotateLogs({ envelopes: envelopes.length })
        ),
      consume,
    });
  });

const MainQueueConfig = jobQueueConfig({
  queue: "MAIL",
  batchSize: 1,
  concurrency: 10,
});

export const makeJobQueue = (client: SQSClient, config: JobQueueConfigShape) =>
  makeQueue(sqsTransportFor(client)(config), config);

export const configuredJobQueue = (config: JobQueueConfigShape) =>
  Effect.flatMap(QueueBackend, (backend) => makeQueue(backend(config), config));

export const JobQueueWith = (config: JobQueueConfigShape) =>
  Layer.effect(JobQueue, configuredJobQueue(config));

export const JobQueueLive = Layer.unwrapEffect(
  Effect.map(MainQueueConfig, JobQueueWith)
);
