import { AuthConfig } from "@avazal/auth/config";
import { InvalidSignature, Rejected } from "@avazal/chat/domain/errors";
import type {
  ChatProviderShape,
  ChatSession,
  ChatSessionScope,
} from "@avazal/chat/ports/chat-provider";
import { ChatStore } from "@avazal/chat/repositories/chat-store";
import { SealedTables } from "@avazal/crypto/sealing/sealed-tables";
import { Database } from "@avazal/db/client";
import { chatMessage } from "@avazal/db/schema";
import { AttachmentStore } from "@avazal/mail/services/attachments/attachment-store";
import { ExternalId } from "@avazal/schema/chat/ids";
import { Transient } from "@avazal/schema/providers/errors";
import { WORKSPACE_PATHS } from "@avazal/schema/public/workspace-path";
import { and, eq, isNull } from "drizzle-orm";
import { Effect, Option } from "effect";
import { localNow, message, page } from "./local-changes";
import { localChannels } from "./local-channels";
import { localFiles } from "./local-files";

const unavailable = Effect.fail(
  new Rejected({ reason: "Unavailable in local chat" })
);
const noRemoteChanges = () => Effect.succeed(page());
const invalidDelivery = () => Effect.fail(new InvalidSignature());
const newMessageId = () => ExternalId.make(Bun.randomUUIDv7());

export const makeLocalProvider = Effect.gen(function* () {
  const db = yield* Database;
  const sealed = yield* SealedTables;
  const store = yield* ChatStore;
  const attachments = yield* AttachmentStore;
  const config = yield* AuthConfig;

  const chatUrl = (params: Record<string, string> = {}) =>
    new URL(
      `${WORKSPACE_PATHS.chat}?${new URLSearchParams(params)}`,
      config.url
    ).href;

  const session = (scope: ChatSessionScope, self: ExternalId): ChatSession => {
    const { find, ...channels } = localChannels(db, sealed, scope, self);
    const files = localFiles(db, store, attachments, scope, self);
    const send: ChatSession["send"] = (conversationId, request) =>
      Effect.gen(function* () {
        const current = yield* find(conversationId);
        if (!current || current.archived || current.readOnly) {
          return yield* new Rejected({
            reason: "This conversation cannot receive messages",
          });
        }
        const root = request.threadRootId;
        if (root !== undefined) {
          const [parent] = yield* Effect.promise(() =>
            db
              .select({
                rootId: chatMessage.threadRootId,
                locked: chatMessage.isLocked,
              })
              .from(chatMessage)
              .where(
                and(
                  eq(chatMessage.conversationId, current.id),
                  eq(chatMessage.externalId, root),
                  isNull(chatMessage.deletedAt)
                )
              )
          );
          if (
            !parent ||
            parent.locked ||
            (parent.rootId !== null && parent.rootId !== root)
          ) {
            return yield* new Rejected({
              reason: "This thread cannot receive replies",
            });
          }
        }
        const fileIds = yield* files.validate(request.fileIds);
        const id = newMessageId();
        const at = yield* localNow;
        return {
          messageId: id,
          changes: [
            {
              _tag: "MessageUpserted",
              conversationId,
              message: message(id, self, request.content, at, {
                fileIds,
                thread:
                  root === undefined
                    ? null
                    : {
                        rootId: root,
                        replyCount: 0,
                        replyMemberIds: [],
                        latestReplyAt: null,
                        broadcast: request.broadcast,
                        locked: false,
                      },
              }),
            },
          ],
        };
      });

    return {
      ...channels,
      send,
      edit: (conversationId, id, content) =>
        Effect.map(localNow, (at) => [
          {
            _tag: "MessageUpserted",
            conversationId,
            message: message(id, self, content, at, { editedAt: at }),
          },
        ]),
      permalink: (id, messageId) =>
        Effect.map(find(id), (found) =>
          chatUrl(found ? { conversation: found.id, message: messageId } : {})
        ),
      upload: files.upload,
      fileStream: files.fileStream,
      remove: () => Effect.void,
      react: () => Effect.void,
      unreact: () => Effect.void,
      pin: () => Effect.void,
      unpin: () => Effect.void,
      markRead: () => Effect.void,
      listChannels: () =>
        Effect.succeed({ ...page(), memberCounts: new Map() }),
      conversationMembers: noRemoteChanges,
      fileInfo: noRemoteChanges,
      history: noRemoteChanges,
      listConversations: noRemoteChanges,
      listEmoji: noRemoteChanges,
      listMembers: noRemoteChanges,
      listUsergroups: noRemoteChanges,
      memberInfo: noRemoteChanges,
      pins: noRemoteChanges,
      presence: noRemoteChanges,
      reactions: noRemoteChanges,
      replies: noRemoteChanges,
      teamInfo: noRemoteChanges,
      recentMessages: () =>
        Effect.succeed({ changes: [], matches: [], pages: 0 }),
      searchMessages: () => Effect.succeed({ matches: [], total: 0 }),
      scheduled: () => Effect.succeed([]),
      addBookmark: () => unavailable,
      bookmarks: () => Effect.succeed([]),
      canvas: () => unavailable,
      createSurface: () => unavailable,
      createTask: () => unavailable,
      deleteTask: () => unavailable,
      editBookmark: () => unavailable,
      removeBookmark: () => unavailable,
      schedule: () => unavailable,
      sentMessage: () => unavailable,
      setDnd: () => unavailable,
      setPresence: () => unavailable,
      setProfile: () => unavailable,
      setStatus: () => unavailable,
      tasks: () => unavailable,
      unschedule: () => unavailable,
      updateTask: () => unavailable,
    };
  };

  return {
    provider: "local",
    historyThrottled: false,
    tokenless: true,
    importedHistory: () => ({
      changes: () => [],
      compare: (a, b) => a.localeCompare(b),
      messages: [],
    }),
    connectionOf: () => Option.none(),
    verify: invalidDelivery,
    decode: invalidDelivery,
    describeWorkspace: () =>
      Effect.fail(
        new Transient({ reason: "Local workspaces have no remote connection" })
      ),
    revoke: () => Effect.void,
    session: (_token, self, _plan, scope) => {
      if (self === undefined || scope === undefined) {
        throw new Error("Local chat requires a workspace and member");
      }
      return session(scope, self);
    },
    linkOut: () => ({ appUrl: chatUrl(), webUrl: chatUrl() }),
    act: () => unavailable,
  } satisfies ChatProviderShape;
});
