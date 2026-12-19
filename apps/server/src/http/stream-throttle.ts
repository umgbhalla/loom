import { ErrorResponseSchema } from "@avazal/schema/api/api";
import {
  HttpMiddleware,
  HttpServerRequest,
  HttpServerResponse,
} from "@effect/platform";
import { Clock, Config, Duration, Effect, Option, Ref, Schema } from "effect";

export interface StreamThrottleOptions {
  readonly opens: number;
  readonly retryAfterSeconds: number;
  readonly window: Duration.DurationInput;
}

const STREAM_THROTTLE: StreamThrottleOptions = {
  opens: 12,
  window: "1 minute",
  retryAfterSeconds: 10,
};

interface Window {
  readonly count: number;
  readonly startedAt: number;
}

const isStreamOpen = (request: HttpServerRequest.HttpServerRequest) =>
  request.method === "GET" &&
  (request.headers.accept ?? "").includes("text/event-stream");

const callerOf = (request: HttpServerRequest.HttpServerRequest) =>
  `${request.url.split("?", 1)[0]} ${
    request.headers.authorization ??
    request.headers.cookie ??
    Option.getOrElse(request.remoteAddress, () => "")
  }`;

export const makeStreamThrottle = ({
  opens,
  retryAfterSeconds,
  window,
}: StreamThrottleOptions = STREAM_THROTTLE) =>
  Effect.gen(function* () {
    const windowMs = Duration.toMillis(window);
    const windows = yield* Ref.make(new Map<string, Window>());
    const busy = HttpServerResponse.unsafeJson(
      Schema.encodeSync(ErrorResponseSchema)({
        error: "Reconnecting too fast",
      }),
      {
        status: 429,
        headers: { "retry-after": String(retryAfterSeconds) },
      }
    );

    const admit = (caller: string) =>
      Effect.flatMap(Clock.currentTimeMillis, (now) =>
        Ref.modify(windows, (current) => {
          const open = current.get(caller);
          const next =
            open === undefined || now - open.startedAt >= windowMs
              ? { startedAt: now, count: 1 }
              : { startedAt: open.startedAt, count: open.count + 1 };
          const kept = new Map(
            [...current].filter(([, seen]) => now - seen.startedAt < windowMs)
          );
          return [next.count <= opens, kept.set(caller, next)] as const;
        })
      );

    return HttpMiddleware.make((app) =>
      Effect.flatMap(HttpServerRequest.HttpServerRequest, (request) =>
        isStreamOpen(request)
          ? Effect.flatMap(admit(callerOf(request)), (admitted) =>
              admitted ? app : Effect.succeed(busy)
            )
          : app
      )
    );
  });

export const streamThrottleFromConfig = Effect.gen(function* () {
  const local = yield* Config.boolean("LOCAL_APP").pipe(
    Config.withDefault(false)
  );
  const opens = yield* Config.integer("STREAM_THROTTLE_LIMIT").pipe(
    Config.withDefault(local ? 0 : STREAM_THROTTLE.opens),
    Config.validate({
      message: "STREAM_THROTTLE_LIMIT must be zero or greater",
      validation: (limit) => limit >= 0,
    })
  );
  return opens === 0
    ? HttpMiddleware.make((app) => app)
    : yield* makeStreamThrottle({ ...STREAM_THROTTLE, opens });
});
