import { type ChatWriteError, Rejected } from "@avazal/chat/domain/errors";
import type {
  ChatProviderShape,
  ChatSession,
} from "@avazal/chat/ports/chat-provider";
import { ChatBotGrants } from "@avazal/chat/repositories/accounts/chat-bot-grants";
import type { Viewer } from "@avazal/chat/repositories/db/viewer";
import type { ActingIdentity } from "@avazal/schema/agents/identity";
import {
  botCapabilities,
  type PostingPlan,
  type PostingRefusal,
  type PostingRung,
  planPosting,
} from "@avazal/schema/agents/identity-posting";
import { toWorkspaceId } from "@avazal/schema/chat/ids";
import { Effect, Either, Option } from "effect";
import { makeBotCredentials } from "../connections/bot-token";
import { ChatTokens, providerToken } from "../connections/chat-tokens";
import { makeWorkspaceBot } from "../connections/workspace-bot";

const STALE_GRANT = new Set([
  "missing_scope",
  "not_allowed_token_type",
  "invalid_auth",
]);

const refused = (refusal: PostingRefusal) =>
  refusal === "install"
    ? new Rejected({
        reason:
          "Install the Avazal bot in this Slack workspace so agents can post",
        recovery: "installSlackConnect",
      })
    : new Rejected({
        reason: "Reinstall the Avazal bot so agents can post here",
        recovery: "reconnectSlackConnect",
      });

const isStale = (error: ChatWriteError) =>
  error._tag === "Rejected" &&
  error.code !== undefined &&
  STALE_GRANT.has(error.code);

export const makeIdentityPosting = Effect.gen(function* () {
  const grants = yield* ChatBotGrants;
  const tokens = yield* ChatTokens;
  const botCredentials = yield* makeBotCredentials;
  const { inspect } = yield* makeWorkspaceBot;

  const plan = (
    viewer: Viewer,
    identity: ActingIdentity,
    below?: PostingRung
  ) =>
    Effect.gen(function* () {
      const grant = yield* grants.find(viewer);
      const capabilities = Option.match(grant, {
        onNone: () => null,
        onSome: ({ scopes }) => botCapabilities(scopes),
      });
      return yield* Either.match(
        planPosting(identity, capabilities, viewer.memberId, below),
        {
          onLeft: (refusal) => Effect.fail(refused(refusal)),
          onRight: Effect.succeed,
        }
      );
    });

  const sessionOf = (
    provider: ChatProviderShape,
    viewer: Viewer,
    posting: PostingPlan
  ): Effect.Effect<ChatSession, ChatWriteError> =>
    posting._tag === "AsOwner"
      ? Effect.map(
          providerToken(tokens, provider, viewer.accountId),
          (token) =>
            provider.provider === "local"
              ? provider.session(token, viewer.memberId, posting, {
                  organizationId: viewer.workspace.organizationId,
                  workspaceId: toWorkspaceId(viewer.workspace.id),
                })
              : provider.session(token, viewer.memberId, posting)
        )
      : Effect.map(botCredentials(viewer), ({ token }) =>
          provider.session(token, undefined, posting)
        );

  const refresh = (viewer: Viewer) =>
    Effect.flatMap(
      grants.find(viewer),
      Option.match({
        onNone: () => Effect.void,
        onSome: (grant) => inspect(grant.authAccountId),
      })
    );

  const attempt = <A>(
    provider: ChatProviderShape,
    viewer: Viewer,
    identity: ActingIdentity,
    use: (session: ChatSession) => Effect.Effect<A, ChatWriteError>,
    below?: PostingRung
  ) =>
    Effect.flatMap(plan(viewer, identity, below), (posting) =>
      sessionOf(provider, viewer, posting).pipe(
        Effect.flatMap(use),
        Effect.map((result) => ({ result, posting })),
        Effect.annotateLogs({ rung: posting._tag })
      )
    );

  const run = <A>(
    provider: ChatProviderShape,
    viewer: Viewer,
    identity: ActingIdentity,
    use: (session: ChatSession) => Effect.Effect<A, ChatWriteError>
  ): Effect.Effect<A, ChatWriteError> =>
    Effect.flatMap(plan(viewer, identity), (first) =>
      sessionOf(provider, viewer, first).pipe(
        Effect.flatMap(use),
        Effect.catchIf(
          (error) => first._tag !== "AsOwner" && isStale(error),
          () =>
            refresh(viewer).pipe(
              Effect.zipRight(
                attempt(provider, viewer, identity, use, first._tag)
              ),
              Effect.tap(({ posting }) =>
                Effect.logInfo("posted on a lower rung").pipe(
                  Effect.annotateLogs({ from: first._tag, to: posting._tag })
                )
              ),
              Effect.map(({ result }) => result)
            )
        ),
        Effect.annotateLogs({
          identityId: identity.persona.identityId,
          rung: first._tag,
        })
      )
    ).pipe(Effect.withSpan("IdentityPosting.run"));

  return { run };
});
