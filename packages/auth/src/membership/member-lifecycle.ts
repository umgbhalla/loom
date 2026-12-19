import { Database } from "@avazal/db/client";
import { invitation, member, memberDeparture } from "@avazal/db/schema";
import { APIError } from "better-auth/api";
import { and, eq } from "drizzle-orm";
import { Clock, Context, Effect, Layer, Runtime } from "effect";
import { transferOrgIdentities } from "../repositories/identity-transfer";
import { deleteMemberCredentials } from "./member-credentials";

export interface MemberRef {
  readonly organizationId: string;
  readonly userId: string;
}

export interface PendingInvitation {
  readonly id: string;
  readonly organizationId: string;
}

export interface MemberAccountsShape {
  readonly deactivate: (member: MemberRef) => Effect.Effect<void>;
  readonly provision?: (member: MemberRef) => Effect.Effect<void>;
}

export class MemberAccounts extends Context.Tag("@avazal/auth/MemberAccounts")<
  MemberAccounts,
  MemberAccountsShape
>() {}

export interface MemberLifecycleShape {
  readonly gone: (member: MemberRef) => Promise<void>;
  readonly joined: (member: MemberRef) => Promise<void>;
  readonly leaving: (
    member: MemberRef,
    actorUserId: string | null
  ) => Promise<void>;
  readonly refuseExisting: (
    pending: PendingInvitation,
    user: { readonly id: string }
  ) => Promise<void>;
}

export class MemberLifecycle extends Context.Tag(
  "@avazal/auth/MemberLifecycle"
)<MemberLifecycle, MemberLifecycleShape>() {}

const alreadyMember = () =>
  new APIError("CONFLICT", {
    code: "ALREADY_A_MEMBER",
    message: "You're already a member of this workspace",
  });

export const MemberLifecycleLive = Layer.effect(
  MemberLifecycle,
  Effect.gen(function* () {
    const db = yield* Database;
    const accounts = yield* MemberAccounts;
    const runtime = yield* Effect.runtime<never>();
    const run = Runtime.runPromise(runtime);

    const joined = Effect.fn("MemberLifecycle.joined")(
      function* (joining: MemberRef) {
        yield* Effect.promise(() =>
          db
            .delete(memberDeparture)
            .where(
              and(
                eq(memberDeparture.organizationId, joining.organizationId),
                eq(memberDeparture.userId, joining.userId)
              )
            )
        );
        yield* accounts.provision?.(joining) ?? Effect.void;
      },
      (effect, joining) =>
        Effect.annotateLogs(effect, {
          organizationId: joining.organizationId,
          userId: joining.userId,
        })
    );

    const gone = Effect.fn("MemberLifecycle.gone")(
      function* (leaving: MemberRef) {
        const departedAt = new Date(yield* Clock.currentTimeMillis);
        yield* Effect.promise(() =>
          db
            .insert(memberDeparture)
            .values({ ...leaving, departedAt })
            .onConflictDoUpdate({
              target: [memberDeparture.organizationId, memberDeparture.userId],
              set: { departedAt },
            })
        );
        yield* Effect.promise(() => deleteMemberCredentials(db, leaving));
        yield* accounts.deactivate(leaving);
        yield* Effect.logInfo("member departed");
      },
      (effect, leaving) =>
        Effect.annotateLogs(effect, {
          organizationId: leaving.organizationId,
          userId: leaving.userId,
        })
    );

    const refuseExisting = Effect.fn("MemberLifecycle.refuseExisting")(
      function* (pending: PendingInvitation, user: { readonly id: string }) {
        const [existing] = yield* Effect.promise(() =>
          db
            .select({ id: member.id })
            .from(member)
            .where(
              and(
                eq(member.organizationId, pending.organizationId),
                eq(member.userId, user.id)
              )
            )
            .limit(1)
        );
        if (existing === undefined) {
          return false;
        }
        yield* Effect.promise(() =>
          db
            .update(invitation)
            .set({ status: "accepted" })
            .where(eq(invitation.id, pending.id))
        );
        return true;
      },
      (effect, pending) =>
        Effect.annotateLogs(effect, {
          organizationId: pending.organizationId,
          invitationId: pending.id,
        })
    );

    return MemberLifecycle.of({
      joined: (joining) => run(joined(joining)),
      leaving: (leaving, actorUserId) =>
        run(
          transferOrgIdentities(leaving, actorUserId).pipe(
            Effect.provideService(Database, db),
            Effect.asVoid
          )
        ),
      gone: (leaving) => run(gone(leaving)),
      refuseExisting: async (pending, user) => {
        if (await run(refuseExisting(pending, user))) {
          throw alreadyMember();
        }
      },
    });
  })
);
