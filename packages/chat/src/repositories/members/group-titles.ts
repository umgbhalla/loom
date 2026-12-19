import type { SealedTables } from "@avazal/crypto/sealing/sealed-tables";
import { chatConversationMember, chatMember } from "@avazal/db/schema";
import type { Conversation } from "@avazal/schema/chat/chat";
import { toExternalId } from "@avazal/schema/chat/ids";
import { and, eq, inArray, ne } from "drizzle-orm";
import { Effect } from "effect";
import { groupTitle } from "../../domain/members/group-title";
import type { Db } from "../db/tx";
import { ChatMembers } from "../sealing/sealed-tables";

const needsTitle = (conversation: Conversation) =>
  (conversation.kind === "group" && conversation.name === null) ||
  (conversation.kind === "dm" && conversation.dmMemberId === null);

export const titleGroups = (
  db: Db,
  sealed: typeof SealedTables.Service,
  viewerMemberId: string,
  conversations: readonly Conversation[]
): Effect.Effect<Conversation[]> =>
  Effect.gen(function* () {
    const untitled = conversations.filter(needsTitle);
    if (untitled.length === 0) {
      return [...conversations];
    }
    const rows = yield* Effect.promise(() =>
      db
        .select({
          conversationId: chatConversationMember.conversationId,
          workspaceId: chatMember.workspaceId,
          externalId: chatMember.externalId,
          name: chatMember.name,
        })
        .from(chatConversationMember)
        .innerJoin(
          chatMember,
          and(
            eq(chatMember.workspaceId, chatConversationMember.workspaceId),
            eq(chatMember.externalId, chatConversationMember.memberExternalId)
          )
        )
        .where(
          and(
            inArray(
              chatConversationMember.conversationId,
              untitled.map((conversation) => conversation.id)
            ),
            ne(chatConversationMember.memberExternalId, viewerMemberId)
          )
        )
    );
    const names = Map.groupBy(
      yield* sealed.open(ChatMembers, rows),
      (row) => row.conversationId
    );
    return conversations.map((conversation) => {
      if (!needsTitle(conversation)) {
        return conversation;
      }
      const others = names.get(conversation.id) ?? [];
      if (conversation.kind === "dm") {
        const [other] = others;
        return other
          ? { ...conversation, dmMemberId: toExternalId(other.externalId) }
          : conversation;
      }
      return {
        ...conversation,
        name: groupTitle(others.map((row) => row.name)),
      };
    });
  });

export const titleGroup = (
  db: Db,
  sealed: typeof SealedTables.Service,
  viewerMemberId: string,
  conversation: Conversation
): Effect.Effect<Conversation> =>
  Effect.map(
    titleGroups(db, sealed, viewerMemberId, [conversation]),
    ([titled]) => titled ?? conversation
  );
