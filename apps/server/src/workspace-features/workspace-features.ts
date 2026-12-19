import { Connections } from "@avazal/agents/repositories/connections";
import { Billing } from "@avazal/billing/ports/billing";
import { optionalRedacted, optionalString } from "@avazal/config";
import type { OrganizationId, UserId } from "@avazal/schema/principal";
import {
  FEATURES_OFF,
  FEATURES_ON,
  FeatureOff,
  type WorkspaceFeature,
  type WorkspaceFeatures as WorkspaceFeatureFlags,
} from "@avazal/schema/workspace-features";
import { Config, Context, Effect, Layer, Option, Record } from "effect";

export interface WorkspaceFeaturesShape {
  readonly current: (
    organizationId: OrganizationId,
    userId?: UserId
  ) => Effect.Effect<WorkspaceFeatureFlags>;
  readonly enabled: (
    organizationId: OrganizationId,
    feature: WorkspaceFeature,
    userId?: UserId
  ) => Effect.Effect<boolean>;
  readonly require: (
    organizationId: OrganizationId,
    feature: WorkspaceFeature,
    userId?: UserId
  ) => Effect.Effect<void, FeatureOff>;
}

export class WorkspaceFeatures extends Context.Tag(
  "@avazal/server/WorkspaceFeatures"
)<WorkspaceFeatures, WorkspaceFeaturesShape>() {}

const configured = Config.all({
  googleId: optionalString("GOOGLE_CLIENT_ID"),
  googleSecret: optionalRedacted("GOOGLE_CLIENT_SECRET"),
  slackId: optionalString("SLACK_CLIENT_ID"),
  slackSecret: optionalRedacted("SLACK_CLIENT_SECRET"),
  anthropic: optionalRedacted("ANTHROPIC_API_KEY"),
  typesafe: optionalRedacted("TYPESAFE_API_KEY"),
  hoplite: optionalString("HOPLITE_OAUTH_CLIENT_ID"),
  scripted: Config.boolean("AGENTS_SCRIPTED_HARNESS").pipe(
    Config.withDefault(false)
  ),
  autumn: optionalRedacted("AUTUMN_SECRET_KEY"),
});

export const WorkspaceFeaturesLive = Layer.effect(
  WorkspaceFeatures,
  Effect.gen(function* () {
    const billing = yield* Billing;
    const connections = yield* Connections;
    const local = yield* Config.boolean("LOCAL_APP").pipe(
      Config.withDefault(false)
    );
    const connectors = local ? yield* configured : null;
    const google =
      connectors !== null &&
      Option.isSome(connectors.googleId) &&
      Option.isSome(connectors.googleSecret);
    const agents =
      connectors !== null &&
      (Option.isSome(connectors.hoplite) || connectors.scripted);
    const availability: WorkspaceFeatureFlags = connectors === null ? FEATURES_ON : {
      gmail: google,
      calendar: google,
      assistant:
        connectors !== null &&
        (Option.isSome(connectors.anthropic) ||
          Option.isSome(connectors.typesafe)),
      slack:
        connectors !== null &&
        Option.isSome(connectors.slackId) &&
        Option.isSome(connectors.slackSecret),
      agents,
      triggers: agents,
    };

    const agentsFor = (organizationId: OrganizationId, userId?: UserId) =>
      availability.agents || userId === undefined
        ? Effect.succeed(availability.agents)
        : connections.list({ organizationId, userId }).pipe(
            Effect.map((rows) => rows.some(({ status, harness }) => status === "ok" && harness !== "fake"))
          );

    const needsHarness = (feature: WorkspaceFeature) => feature === "agents" || feature === "triggers";

    const check = (
      organizationId: OrganizationId,
      feature: WorkspaceFeature,
      userId: UserId | undefined,
      available: boolean
    ) =>
      Effect.gen(function* () {
        if (!available) {
          return false;
        }
        if (
          feature === "slack" ||
          feature === "agents" ||
          (connectors !== null && Option.isNone(connectors.autumn))
        ) {
          return true;
        }
        return yield* billing.entitled(
          userId === undefined
            ? { id: organizationId }
            : { id: organizationId, entityId: userId },
          feature
        );
      });

    const enabled = (
      organizationId: OrganizationId,
      feature: WorkspaceFeature,
      userId?: UserId
    ) =>
      Effect.gen(function* () {
        const available = needsHarness(feature)
          ? yield* agentsFor(organizationId, userId)
          : availability[feature];
        return yield* check(organizationId, feature, userId, available);
      }).pipe(Effect.withSpan("WorkspaceFeatures.enabled"));

    const current = (organizationId: OrganizationId, userId?: UserId) =>
      Effect.gen(function* () {
        const hasAgents = yield* agentsFor(organizationId, userId);
        return yield* Effect.all(
          Record.map(availability, (on, feature) =>
            check(organizationId, feature, userId, needsHarness(feature) ? hasAgents : on)
          ),
          { concurrency: "unbounded" }
        );
      }).pipe(
        Effect.withSpan("WorkspaceFeatures.current"),
        Effect.annotateLogs({ organizationId })
      );

    const require = (
      organizationId: OrganizationId,
      feature: WorkspaceFeature,
      userId?: UserId
    ) =>
      enabled(organizationId, feature, userId).pipe(
        Effect.flatMap((on) =>
          on ? Effect.void : Effect.fail(new FeatureOff({ feature }))
        ),
        Effect.withSpan("WorkspaceFeatures.require"),
        Effect.annotateLogs({ organizationId, feature })
      );

    return WorkspaceFeatures.of({ current, enabled, require });
  })
);
