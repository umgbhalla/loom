import { Auth } from "@avazal/auth";
import { AuthConfig } from "@avazal/auth/config";
import { connectableChatProviders } from "@avazal/auth/connections/chat-providers";
import {
  type AuthLink,
  ChatAccounts,
} from "@avazal/chat/repositories/accounts/chat-accounts";
import { ChatReads } from "@avazal/chat/repositories/chat-reads";
import { ChatAccountControl } from "@avazal/chat-sync/services/connections/account-control";
import { ChatDisconnect } from "@avazal/chat-sync/services/connections/chat-disconnect";
import { ChatImportSettings } from "@avazal/chat-sync/services/imports/import-settings";
import { ChatImportSettingsStore } from "@avazal/chat-sync/services/imports/import-settings-store";
import { AvazalApi } from "@avazal/schema/api/avazal-api";
import type { WorkspaceConnection } from "@avazal/schema/chat/api/workspaces";
import type { ChatWorkspaceId } from "@avazal/schema/chat/ids";
import { CurrentMember } from "@avazal/schema/principal";
import { HttpApiBuilder, HttpServerRequest } from "@effect/platform";
import { Effect, Option } from "effect";
import { makeLocalMembers } from "../../chat/local/local-members";
import { found, notFound } from "../../http/api-errors";
import { requirePermission } from "../../http/permit";
import { importChatEmoji } from "./import-chat-emoji";

export const ChatWorkspacesApiLive = HttpApiBuilder.group(
  AvazalApi,
  "chatWorkspaces",
  (handlers) =>
    Effect.gen(function* () {
      const auth = yield* Auth;
      const authConfig = yield* AuthConfig;
      const reads = yield* ChatReads;
      const control = yield* ChatAccountControl;
      const accounts = yield* ChatAccounts;
      const disconnects = yield* ChatDisconnect;
      const importSettings = yield* ChatImportSettings;
      const importStore = yield* ChatImportSettingsStore;

      const local = authConfig.chatLocal ? yield* makeLocalMembers : undefined;
      const connections = Effect.gen(function* () {
        const member = yield* CurrentMember;
        const connected = yield* reads.workspaces(member);
        if (
          local === undefined ||
          connected.some(({ workspace }) => workspace.provider === "local")
        ) {
          return connected;
        }
        yield* local(member);
        return yield* reads.workspaces(member);
      });

      const ownConnection = (
        matches: (connection: WorkspaceConnection) => boolean
      ) =>
        connections.pipe(
          Effect.map((all) => Option.fromNullable(all.find(matches))),
          found
        );

      const ownWorkspace = (workspaceId: ChatWorkspaceId) =>
        ownConnection((connection) => connection.workspace.id === workspaceId);

      const manageImport = (workspaceId: ChatWorkspaceId) =>
        Effect.zipRight(
          requirePermission({ chatImport: ["manage"] }),
          ownWorkspace(workspaceId)
        );

      const unlink = (link: AuthLink) =>
        Effect.gen(function* () {
          const request = yield* HttpServerRequest.HttpServerRequest;
          yield* Effect.tryPromise(() =>
            auth.api.unlinkAccount({
              headers: new Headers(request.headers),
              body: link,
            })
          );
        }).pipe(
          Effect.catchAll((error) =>
            Effect.logError("chat auth account not unlinked").pipe(
              Effect.annotateLogs({ reason: String(error.error) })
            )
          )
        );

      return handlers
        .handle("list", () =>
          connections.pipe(Effect.withSpan("ChatWorkspacesApi.list"))
        )
        .handle("providers", () =>
          Effect.succeed({
            connectable: connectableChatProviders(authConfig),
            ...(authConfig.chatLocal ? { local: true } : {}),
          }).pipe(Effect.withSpan("ChatWorkspacesApi.providers"))
        )
        .handle("reimport", ({ path }) =>
          ownWorkspace(path.workspaceId).pipe(
            Effect.zipRight(
              control.reimport(path.workspaceId).pipe(Effect.orDie)
            ),
            Effect.withSpan("ChatWorkspacesApi.reimport"),
            Effect.annotateLogs(path)
          )
        )
        .handle("setHistory", ({ path, payload }) =>
          ownConnection(
            (connection) =>
              connection.workspace.id === path.workspaceId &&
              connection.account.status === "active"
          ).pipe(
            Effect.zipRight(
              control
                .setHistoryDays(path.workspaceId, payload.historyDays)
                .pipe(Effect.orDie)
            ),
            Effect.withSpan("ChatWorkspacesApi.setHistory"),
            Effect.annotateLogs(path)
          )
        )
        .handle("importSettings", ({ path }) =>
          manageImport(path.workspaceId).pipe(
            Effect.flatMap((connection) =>
              found(
                importStore.settings(path.workspaceId, connection.account.id)
              )
            ),
            Effect.withSpan("ChatWorkspacesApi.importSettings"),
            Effect.annotateLogs(path)
          )
        )
        .handle("setImportMode", ({ path, payload }) =>
          manageImport(path.workspaceId).pipe(
            Effect.zipRight(
              importSettings.setMode(path.workspaceId, payload.mode)
            ),
            Effect.catchTag("ChatImportTargetMissing", notFound),
            Effect.withSpan("ChatWorkspacesApi.setImportMode"),
            Effect.annotateLogs(path)
          )
        )
        .handle("setChannelImport", ({ path, payload }) =>
          manageImport(path.workspaceId).pipe(
            Effect.flatMap((connection) =>
              importSettings.setChannel(
                path.workspaceId,
                path.conversationId,
                payload.enabled,
                connection.account.id
              )
            ),
            Effect.catchTag("ChatImportTargetMissing", notFound),
            Effect.withSpan("ChatWorkspacesApi.setChannelImport"),
            Effect.annotateLogs(path)
          )
        )
        .handle("importEmoji", ({ path, payload }) =>
          manageImport(path.workspaceId).pipe(
            Effect.flatMap((connection) => importChatEmoji(connection, payload))
          )
        )
        .handle("disconnect", ({ path }) =>
          Effect.gen(function* () {
            yield* ownConnection(
              (connection) =>
                connection.account.id === path.accountId &&
                connection.workspace.provider !== "local"
            );
            const link = yield* accounts.authLinkOf(path.accountId);
            const disconnected = yield* disconnects.disconnect(path.accountId);
            if (Option.isSome(link)) {
              yield* unlink(link.value);
            }
            return disconnected;
          }).pipe(
            Effect.withSpan("ChatWorkspacesApi.disconnect"),
            Effect.annotateLogs(path)
          )
        );
    })
);
