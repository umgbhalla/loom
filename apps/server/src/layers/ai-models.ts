import {
  DraftModel,
  DraftModelFailed,
  DraftModelLive,
} from "@avazal/ai/services/drafts/draft-model";
import { optionalRedacted } from "@avazal/config";
import { Jev, JevError } from "@avazal/jev/jev";
import { JevLive } from "@avazal/jev/jev-live";
import { Config, Effect, Layer, Option } from "effect";

const missingLocalKey = (key: string) =>
  Config.all({
    local: Config.boolean("LOCAL_APP").pipe(Config.withDefault(false)),
    key: optionalRedacted(key),
  }).pipe(Config.map(({ local, key: value }) => local && Option.isNone(value)));

const noDraftModel = () =>
  Effect.fail(new DraftModelFailed({ reason: "Anthropic is not configured" }));

export const DraftModelConfigured = Layer.unwrapEffect(
  Effect.map(missingLocalKey("ANTHROPIC_API_KEY"), (missing) =>
    missing
      ? Layer.succeed(DraftModel, {
          classifyAcceptance: noDraftModel,
          extractMeeting: noDraftModel,
          generate: noDraftModel,
          object: noDraftModel,
        })
      : DraftModelLive
  )
);

export const JevConfigured = Layer.unwrapEffect(
  Effect.map(missingLocalKey("TYPESAFE_API_KEY"), (missing) =>
    missing
      ? Layer.succeed(Jev, {
          ask: () =>
            Effect.fail(new JevError({ reason: "Typesafe is not configured" })),
        })
      : JevLive
  )
);
