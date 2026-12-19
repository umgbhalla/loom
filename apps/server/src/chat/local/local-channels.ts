import type { ChatChange } from "@avazal/chat/domain/changes";
import { Rejected } from "@avazal/chat/domain/errors";
import type {
  ChatSession,
  ChatSessionScope,
} from "@avazal/chat/ports/chat-provider";
import { conversationFromRow } from "@avazal/chat/repositories/db/rows";
import { ChatConversations } from "@avazal/chat/repositories/sealing/sealed-tables";
import type { SealedTables } from "@avazal/crypto/sealing/sealed-tables";
import type { Database } from "@avazal/db/client";
import { chatAccount, chatConversation } from "@avazal/db/schema";
import { ExternalId } from "@avazal/schema/chat/ids";
import { ProviderNotVisible } from "@avazal/schema/providers/errors";
import { and, eq, inArray } from "drizzle-orm";
import { Effect } from "effect";
import { conversation, localNow, membership, page } from "./local-changes";

export const localChannels = (
  db: typeof Database.Service,
  sealed: typeof SealedTables.Service,
  scope: ChatSessionScope,
  self: ExternalId
) => {
  const find = (id: ExternalId) =>
    Effect.gen(function* () {
      const rows = yield* Effect.promise(() =>
        db
          .select()
          .from(chatConversation)
          .where(
            and(
              eq(chatConversation.workspaceId, scope.workspaceId),
              eq(chatConversation.externalId, id)
            )
          )
      );
      const [opened] = yield* sealed.open(ChatConversations, rows);
      return opened === undefined ? undefined : conversationFromRow(opened);
    });

  const known = (id: ExternalId) =>
    Effect.flatMap(find(id), (found) =>
      found === undefined
        ? Effect.fail(new Rejected({ reason: "Conversation unavailable" }))
        : Effect.succeed(found)
    );

  const requireMembers = (memberIds: readonly ExternalId[]) =>
    Effect.gen(function* () {
      if (memberIds.length === 0) {
        return;
      }
      const active = yield* Effect.promise(() =>
        db
          .select({ id: chatAccount.memberExternalId })
          .from(chatAccount)
          .where(
            and(
              eq(chatAccount.workspaceId, scope.workspaceId),
              eq(chatAccount.status, "active"),
              inArray(chatAccount.memberExternalId, [...memberIds])
            )
          )
      );
      if (active.length !== memberIds.length) {
        return yield* new Rejected({ reason: "A member is unavailable" });
      }
    });

  const createConversation: ChatSession["createConversation"] = (request) =>
    Effect.gen(function* () {
      const at = yield* localNow;
      const id = ExternalId.make(crypto.randomUUID());
      return page(
        {
          _tag: "ConversationUpserted",
          conversation: conversation(
            id,
            request.private ? "private" : "channel",
            request.name,
            self,
            at,
            request.purpose
          ),
        },
        ...membership(id, self, at, "joined")
      );
    });

  const openDm: ChatSession["openDm"] = (ids) =>
    Effect.gen(function* () {
      const members = [...new Set([self, ...ids])].sort();
      yield* requireMembers(members);
      const id = ExternalId.make(
        `dm:${members.map(encodeURIComponent).join(":")}`
      );
      const at = yield* localNow;
      const existing = yield* find(id);
      const multi = members.length > 2 ? "group" : "dm";
      const fields =
        existing ??
        conversation(id, members.length === 1 ? "self" : multi, null, self, at);
      return page(
        { _tag: "ConversationUpserted", conversation: fields },
        ...(existing === undefined
          ? members.flatMap((memberId) =>
              membership(id, memberId, at, "joined")
            )
          : []),
        {
          _tag: "MembershipSet",
          conversationId: id,
          memberId: self,
          state: "joined",
          closed: false,
          at,
        }
      );
    });

  const updateConversation: ChatSession["updateConversation"] = (id, patch) =>
    Effect.map(known(id), (current) =>
      page({
        _tag: "ConversationUpserted",
        conversation: { ...current, ...patch },
      })
    );

  const lifecycle: ChatSession["lifecycle"] = (id, action) =>
    Effect.gen(function* (): Effect.fn.Return<readonly ChatChange[], Rejected> {
      const current = yield* known(id);
      const at = yield* localNow;
      if (action === "join" || action === "leave") {
        if (
          action === "join" &&
          (current.kind !== "channel" || current.archived)
        ) {
          return yield* new Rejected({
            reason: "This channel cannot be joined",
          });
        }
        return membership(id, self, at, action === "join" ? "joined" : "left");
      }
      if (action === "close") {
        return [
          {
            _tag: "MembershipSet",
            conversationId: id,
            memberId: self,
            state: "joined",
            closed: true,
            at,
          },
        ];
      }
      return [
        {
          _tag: "ConversationUpserted",
          conversation: { ...current, archived: action === "archive" },
        },
      ];
    });

  const invite: ChatSession["invite"] = (id, ids) =>
    Effect.gen(function* () {
      const members = [...new Set(ids)];
      yield* requireMembers(members);
      const at = yield* localNow;
      return members.flatMap((memberId) =>
        membership(id, memberId, at, "joined")
      );
    });

  const kick: ChatSession["kick"] = (id, memberId) =>
    Effect.gen(function* () {
      const current = yield* known(id);
      if (current.kind !== "channel" && current.kind !== "private") {
        return yield* new Rejected({
          reason: "Only channel members can be removed",
        });
      }
      const at = yield* localNow;
      return membership(id, memberId, at, "left");
    });

  const conversationInfo: ChatSession["conversationInfo"] = (id) =>
    Effect.flatMap(find(id), (found) =>
      found === undefined
        ? Effect.fail(
            new ProviderNotVisible({ reason: "Conversation unavailable" })
          )
        : Effect.succeed(
            page({ _tag: "ConversationUpserted", conversation: found })
          )
    );

  return {
    find,
    createConversation,
    openDm,
    updateConversation,
    lifecycle,
    invite,
    kick,
    conversationInfo,
  };
};
