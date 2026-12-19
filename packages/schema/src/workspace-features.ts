import { HttpApiSchema } from "@effect/platform";
import { Array as Arr, Record, Schema } from "effect";

export const WorkspaceFeature = Schema.Literal(
  "gmail",
  "calendar",
  "assistant",
  "triggers",
  "slack",
  "agents"
);
export type WorkspaceFeature = typeof WorkspaceFeature.Type;

export const WorkspaceFeatures = Schema.Record({
  key: WorkspaceFeature,
  value: Schema.Boolean,
});
export type WorkspaceFeatures = typeof WorkspaceFeatures.Type;

const allFeatures = (on: boolean) =>
  Schema.decodeUnknownSync(WorkspaceFeatures)(
    Record.fromEntries(
      Arr.map(WorkspaceFeature.literals, (feature) => [feature, on] as const)
    )
  );

export const FEATURES_OFF = allFeatures(false);

export const FEATURES_ON = allFeatures(true);

export class FeatureOff extends Schema.TaggedError<FeatureOff>()(
  "FeatureOff",
  {
    feature: WorkspaceFeature,
    message: Schema.optionalWith(Schema.String, {
      default: () => "This feature is not enabled for this workspace",
    }),
  },
  [HttpApiSchema.annotations({ status: 403 }), { identifier: "FeatureOff" }]
) {}
