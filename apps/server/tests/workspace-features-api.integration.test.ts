import { expect } from "bun:test";
import { Auth } from "@avazal/auth";
import type { WorkspaceFeature } from "@avazal/schema/workspace-features";
import { FEATURES_ON } from "@avazal/schema/workspace-features";
import { it } from "@avazal/testing/effect-test";
import { Effect, Option } from "effect";
import { apiClient, apiWithoutWorker } from "./api-client";
import { grantUser, withhold } from "./test-billing";
import { authSession, signUpAndOpen } from "./worker/worker-harness";

const memberWithout = (slug: string, features: readonly WorkspaceFeature[]) =>
  Effect.gen(function* () {
    const session = yield* authSession;
    const opened = yield* signUpAndOpen(session, `${slug}@${slug}.test`);
    const organizationId = Option.match(opened, {
      onNone: () => "",
      onSome: (found) => found.organizationId,
    });
    yield* Effect.forEach(features, (feature) =>
      withhold(organizationId, feature)
    );
    return yield* apiClient(session);
  });

const AI_SETTINGS = "/v1/mail/settings/ai";

const statusOf = (response: { readonly status: number }) => response.status;

it.live(apiWithoutWorker(), 60_000)("workspace features api", (it) => {
  it.effect(
    "a user-only grant enables the feature response and route without enabling a teammate",
    () =>
      Effect.gen(function* () {
        const auth = yield* Auth;
        const aliceSession = yield* authSession;
        const alice = yield* Effect.flatten(
          signUpAndOpen(aliceSession, "alice@user-grants.test")
        );
        const bobSession = yield* authSession;
        const bob = yield* Effect.flatten(
          signUpAndOpen(bobSession, "bob@user-grants.test")
        );
        yield* Effect.promise(() =>
          auth.api.addMember({
            body: {
              userId: bob.userId,
              organizationId: alice.organizationId,
              role: "member",
            },
          })
        );
        const active = yield* Effect.promise(() =>
          bobSession.post("/api/auth/organization/set-active", {
            organizationId: alice.organizationId,
          })
        );
        expect(active.status).toBe(200);
        yield* withhold(alice.organizationId, "gmail");
        yield* grantUser(alice.organizationId, alice.userId, "gmail");
        const aliceCall = yield* apiClient(aliceSession);
        const bobCall = yield* apiClient(bobSession);
        expect(yield* aliceCall("/v1/features")).toEqual({
          status: 200,
          body: FEATURES_ON,
        });
        expect(statusOf(yield* aliceCall(AI_SETTINGS))).toBe(200);
        expect(yield* bobCall("/v1/features")).toEqual({
          status: 200,
          body: {
            ...FEATURES_ON,
            gmail: false,
          },
        });
        const refused = yield* bobCall(AI_SETTINGS);
        expect(refused.status).toBe(403);
        expect(refused.body).toMatchObject({
          _tag: "FeatureOff",
          feature: "gmail",
        });
        expect(statusOf(yield* aliceCall(AI_SETTINGS))).toBe(200);
      }).pipe(Effect.scoped)
  );

  it.effect("reports Gmail and Calendar on and serves both", () =>
    Effect.gen(function* () {
      const call = yield* memberWithout("granted", []);

      expect(yield* call("/v1/features")).toEqual({
        status: 200,
        body: FEATURES_ON,
      });
      expect(statusOf(yield* call(AI_SETTINGS))).toBe(200);
    }).pipe(Effect.scoped)
  );

  it.effect("refuses mail routes when Gmail is off", () =>
    Effect.gen(function* () {
      const call = yield* memberWithout("no-gmail", ["gmail"]);

      expect(yield* call("/v1/features")).toEqual({
        status: 200,
        body: { ...FEATURES_ON, gmail: false },
      });
      const settings = yield* call(AI_SETTINGS);
      expect(settings.status).toBe(403);
      expect(settings.body._tag).toBe("FeatureOff");
      expect(settings.body.feature).toBe("gmail");
    }).pipe(Effect.scoped)
  );

  it.effect("refuses calendar routes when Calendar is off", () =>
    Effect.gen(function* () {
      const call = yield* memberWithout("no-calendar", ["calendar"]);

      expect(yield* call("/v1/features")).toEqual({
        status: 200,
        body: { ...FEATURES_ON, calendar: false },
      });
      const event = yield* call("/v1/calendar/events/missing");
      expect(event.status).toBe(403);
      expect(event.body._tag).toBe("FeatureOff");
      expect(event.body.feature).toBe("calendar");
      expect(statusOf(yield* call(AI_SETTINGS))).toBe(200);
    }).pipe(Effect.scoped)
  );

  it.effect("refuses assistant routes when the assistant is off", () =>
    Effect.gen(function* () {
      const call = yield* memberWithout("no-assistant", ["assistant"]);

      const owed = yield* call("/v1/assistant/owed");
      expect(owed.status).toBe(403);
      expect(owed.body._tag).toBe("FeatureOff");
      expect(owed.body.feature).toBe("assistant");
      expect(statusOf(yield* call("/v1/triggers"))).toBe(200);
      expect(statusOf(yield* call(AI_SETTINGS))).toBe(200);
    }).pipe(Effect.scoped)
  );

  it.effect("refuses trigger routes when triggers are off", () =>
    Effect.gen(function* () {
      const call = yield* memberWithout("no-triggers", ["triggers"]);

      const triggers = yield* call("/v1/triggers");
      expect(triggers.status).toBe(403);
      expect(triggers.body._tag).toBe("FeatureOff");
      expect(triggers.body.feature).toBe("triggers");
      expect(statusOf(yield* call("/v1/assistant/owed"))).toBe(200);
    }).pipe(Effect.scoped)
  );
});
