import type {
  ChatProviderError,
  ProviderUnavailable,
} from "@avazal/chat/domain/errors";
import {
  type ChatProviderShape,
  ChatProviders,
  type ChatSession,
} from "@avazal/chat/ports/chat-provider";
import { ChatAccounts } from "@avazal/chat/repositories/accounts/chat-accounts";
import type { ChatAccountId, ChatProviderId } from "@avazal/schema/chat/ids";
import type {
  AuthRevoked,
  ProviderNotVisible,
} from "@avazal/schema/providers/errors";
import { Context, Effect, Layer, Option, type Redacted } from "effect";
import type { SyncWorkspace } from "../sync-store";
import { ChatTokens, providerToken } from "./chat-tokens";

export interface ProviderAccessShape {
  readonly asAccount: <A, E extends ChatProviderError | ProviderNotVisible>(
    workspace: Pick<SyncWorkspace, "id" | "provider">,
    accountId: ChatAccountId,
    use: (
      session: ChatSession,
      provider: ChatProviderShape,
      token: Redacted.Redacted
    ) => Effect.Effect<A, E>
  ) => Effect.Effect<
    Option.Option<A>,
    SyncError | Exclude<E, { readonly _tag: "AuthRevoked" }>
  >;
  readonly provider: (
    provider: ChatProviderId
  ) => Effect.Effect<ChatProviderShape, ProviderUnavailable>;
}

export type SyncError = Exclude<ChatProviderError, AuthRevoked>;

export class ProviderAccess extends Context.Tag(
  "@avazal/chat-sync/ProviderAccess"
)<ProviderAccess, ProviderAccessShape>() {}

export const ProviderAccessLive = Layer.effect(
  ProviderAccess,
  Effect.gen(function* () {
    const providers = yield* ChatProviders;
    const tokens = yield* ChatTokens;
    const accounts = yield* ChatAccounts;

    const provider = (id: ChatProviderId) => providers.forProvider(id);

    const asAccount = <A, E extends ChatProviderError | ProviderNotVisible>(
      workspace: Pick<SyncWorkspace, "id" | "provider">,
      accountId: ChatAccountId,
      use: (
        session: ChatSession,
        chatProvider: ChatProviderShape,
        token: Redacted.Redacted
      ) => Effect.Effect<A, E>
    ) =>
      Effect.gen(function* () {
        if (workspace.provider === "local") {
          return Option.none<A>();
        }
        const chatProvider = yield* provider(workspace.provider);
        const token = yield* providerToken(tokens, chatProvider, accountId);
        return Option.some(
          yield* use(chatProvider.session(token), chatProvider, token)
        );
      }).pipe(
        Effect.catchTag("AuthRevoked", () =>
          Effect.as(accounts.requireReconnect(accountId), Option.none<A>())
        ),
        Effect.annotateLogs({ workspaceId: workspace.id, accountId })
      );

    return ProviderAccess.of({ asAccount, provider });
  })
);
