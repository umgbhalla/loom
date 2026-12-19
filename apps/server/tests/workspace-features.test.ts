import { expect } from "bun:test";
import { Connections } from "@avazal/agents/repositories/connections";
import {
  Billing,
  type BillingCustomer,
  billingOff,
} from "@avazal/billing/ports/billing";
import type { Entitlement } from "@avazal/schema/billing";
import {
  CurrentMember,
  Member,
  MemberId,
  OrganizationId,
  UserId,
} from "@avazal/schema/principal";
import { FEATURES_OFF } from "@avazal/schema/workspace-features";
import { it } from "@avazal/testing/effect-test";
import { ConfigProvider, Effect, Either, Layer, Ref } from "effect";
import { makeFeatureGate } from "../src/workspace-features/feature-gate";
import {
  WorkspaceFeatures,
  WorkspaceFeaturesLive,
} from "../src/workspace-features/workspace-features";

const ORG = OrganizationId.make("org_test");
const USER = UserId.make("user_test");
const MEMBER = Member.make({
  organizationId: ORG,
  userId: USER,
  memberId: MemberId.make("member_test"),
  role: "member",
});

const harness = (allowed = true, env: Record<string, string> = {}) =>
  Effect.gen(function* () {
    const calls = yield* Ref.make<
      readonly {
        readonly customer: BillingCustomer;
        readonly feature: Entitlement;
      }[]
    >([]);
    const features = yield* WorkspaceFeatures.pipe(
      Effect.provide(WorkspaceFeaturesLive),
      Effect.provide(Layer.mock(Connections, { list: () => Effect.succeed([]) })),
      Effect.withConfigProvider(
        ConfigProvider.fromMap(new Map(Object.entries(env)))
      ),
      Effect.provideService(Billing, {
        ...billingOff("test"),
        entitled: (customer, feature) =>
          Ref.update(calls, (previous) => [
            ...previous,
            { customer, feature },
          ]).pipe(Effect.as(allowed)),
      })
    );
    return { calls, features };
  });

it.effect("feature checks forward the user entity to billing", () =>
  Effect.gen(function* () {
    const { calls, features } = yield* harness();
    expect(yield* features.enabled(ORG, "gmail", USER)).toBe(true);
    yield* features.require(ORG, "calendar", USER);
    expect(yield* Ref.get(calls)).toEqual([
      { customer: { id: ORG, entityId: USER }, feature: "gmail" },
      { customer: { id: ORG, entityId: USER }, feature: "calendar" },
    ]);
  })
);

it.effect("current uses the same user entity for every feature", () =>
  Effect.gen(function* () {
    const { calls, features } = yield* harness();
    const current = yield* features.current(ORG, USER);
    expect(Object.values(current).every(Boolean)).toBe(true);
    const checked = yield* Ref.get(calls);
    expect(checked.map(({ feature }) => feature).toSorted()).toEqual([
      "assistant",
      "calendar",
      "gmail",
      "triggers",
    ]);
    expect(checked.every(({ customer }) => customer.entityId === USER)).toBe(
      true
    );
    expect(checked.every(({ customer }) => customer.id === ORG)).toBe(true);
  })
);

it.effect("local defaults leave connectors and billing off", () =>
  Effect.gen(function* () {
    const { calls, features } = yield* harness(true, {
      LOCAL_APP: "true",
      GOOGLE_CLIENT_ID: "only-one-half",
      SLACK_CLIENT_SECRET: " ",
    });
    expect(yield* features.current(ORG, USER)).toEqual(FEATURES_OFF);
    expect(yield* Ref.get(calls)).toEqual([]);
  })
);

const localConnectors = {
  LOCAL_APP: "true",
  GOOGLE_CLIENT_ID: "client-id",
  GOOGLE_CLIENT_SECRET: "client-secret",
  SLACK_CLIENT_ID: "slack-id",
  SLACK_CLIENT_SECRET: "slack-secret",
  TYPESAFE_API_KEY: "typesafe-key",
  HOPLITE_OAUTH_CLIENT_ID: "hoplite-client",
};

it.effect("local features follow connectors with or without billing", () =>
  Effect.gen(function* () {
    const open = yield* harness(false, localConnectors);
    expect(
      Object.values(yield* open.features.current(ORG, USER)).every(Boolean)
    ).toBe(true);
    expect(yield* Ref.get(open.calls)).toEqual([]);

    const limited = yield* harness(false, {
      ...localConnectors,
      AUTUMN_SECRET_KEY: "billing-key",
    });
    expect(yield* limited.features.current(ORG, USER)).toEqual({
      ...FEATURES_OFF,
      slack: true,
      agents: true,
    });

    const unconfigured = yield* harness(true, {
      LOCAL_APP: "true",
      AUTUMN_SECRET_KEY: "billing-key",
    });
    expect(yield* unconfigured.features.current(ORG, USER)).toEqual(
      FEATURES_OFF
    );
    expect(yield* Ref.get(unconfigured.calls)).toEqual([]);
  })
);

it.effect("org-only callers still omit the user entity", () =>
  Effect.gen(function* () {
    const { calls, features } = yield* harness();
    yield* features.enabled(ORG, "gmail");
    yield* features.require(ORG, "calendar");
    yield* features.current(ORG);
    expect(
      (yield* Ref.get(calls)).every(
        ({ customer }) =>
          Object.keys(customer).length === 1 && customer.id === ORG
      )
    ).toBe(true);
  })
);

it.effect("a denied scoped gate fails without running the handler", () =>
  Effect.gen(function* () {
    const { calls, features } = yield* harness(false);
    const ran = yield* Ref.make(false);
    const gate = yield* makeFeatureGate("gmail").pipe(
      Effect.provideService(WorkspaceFeatures, features)
    );
    const result = yield* gate(Ref.set(ran, true)).pipe(
      Effect.provideService(CurrentMember, MEMBER),
      Effect.either
    );
    expect(Either.isLeft(result) && result.left.feature).toBe("gmail");
    expect(yield* Ref.get(ran)).toBe(false);
    expect(yield* Ref.get(calls)).toEqual([
      { customer: { id: ORG, entityId: USER }, feature: "gmail" },
    ]);
  })
);

it.effect("an allowed scoped gate runs the handler", () =>
  Effect.gen(function* () {
    const { features } = yield* harness();
    const gate = yield* makeFeatureGate("assistant").pipe(
      Effect.provideService(WorkspaceFeatures, features)
    );
    expect(
      yield* gate(Effect.succeed("allowed")).pipe(
        Effect.provideService(CurrentMember, MEMBER)
      )
    ).toBe("allowed");
  })
);
