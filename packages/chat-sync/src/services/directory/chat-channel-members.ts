import { Rejected } from "@avazal/chat/domain/errors";
import { ChatStore } from "@avazal/chat/repositories/chat-store";
import { ChatDirectory } from "@avazal/chat/repositories/members/chat-directory";
import { ConversationKind } from "@avazal/schema/chat/chat";
import { Duration, Effect, Schema } from "effect";
import type { ChatChannelsShape } from "../chat-channels";
import { makeDueKeys } from "../due-keys";
import {
  type ConversationWriter,
  requireOperation,
  WriteContext,
} from "../writes/write-context";

const MEMBERS_SYNC_EVERY = Duration.minutes(1);

export const channelMembers = Effect.gen(function* () {
  const context = yield* WriteContext;
  const directoryReads = yield* ChatDirectory;
  const store = yield* ChatStore;
  const syncDue = yield* makeDueKeys(MEMBERS_SYNC_EVERY);

  const refreshMembers = (writer: ConversationWriter) =>
    Effect.gen(function* () {
      const page = yield* writer.run((chat) =>
        chat.conversationMembers(writer.conversationExternalId)
      );
      yield* store.apply(writer.workspaceId, page.changes);
      return {
        members: yield* directoryReads.conversationMembers(writer.viewer),
      };
    });

  const members: ChatChannelsShape["members"] = (session, conversationId) =>
    Effect.gen(function* () {
      const writer = yield* context.inConversation(session, conversationId);
      if (yield* syncDue(`${writer.workspaceId}:${conversationId}`)) {
        return yield* refreshMembers(writer);
      }
      return {
        members: yield* directoryReads.conversationMembers(writer.viewer),
      };
    }).pipe(Effect.withSpan("ChatChannels.members"));

  const invite: ChatChannelsShape["invite"] = (
    session,
    conversationId,
    memberIds
  ) =>
    Effect.gen(function* () {
      const writer = yield* context.inConversation(session, conversationId);
      yield* requireOperation(
        writer,
        "invite",
        Schema.decodeUnknownSync(ConversationKind)(
          writer.viewer.conversation.kind
        )
      );
      if (writer.viewer.conversation.isArchived) {
        return yield* new Rejected({
          reason: "Archived channels cannot receive invitations",
        });
      }
      const before = yield* refreshMembers(writer);
      const current = new Set(
        before.members.map((member) => member.externalId)
      );
      const missing = [...new Set(memberIds)].filter((id) => !current.has(id));
      if (missing.length === 0) {
        return before;
      }
      const changes = yield* writer.run((chat) =>
        chat.invite(writer.conversationExternalId, missing)
      );
      yield* store.apply(writer.workspaceId, changes);
      return yield* refreshMembers(writer).pipe(
        Effect.flatMap((after) =>
          memberIds.every((id) =>
            after.members.some((member) => member.externalId === id)
          )
            ? Effect.succeed(after)
            : Effect.fail(
                new Rejected({
                  reason:
                    "Slack accepted the invitation but not all members are visible yet. Refresh before trying again.",
                  outcome: "delivered",
                })
              )
        ),
        Effect.mapError(
          (error) =>
            new Rejected({
              reason:
                error._tag === "Rejected"
                  ? error.reason
                  : "Slack accepted the invitation. Refresh to see the updated members.",
              outcome: "delivered",
            })
        )
      );
    }).pipe(Effect.withSpan("ChatChannels.invite"));

  const kick: ChatChannelsShape["kick"] = (session, conversationId, memberId) =>
    Effect.gen(function* () {
      const writer = yield* context.inConversation(session, conversationId);
      const changes = yield* writer.run((chat) =>
        chat.kick(writer.conversationExternalId, memberId)
      );
      yield* store.apply(writer.workspaceId, changes);
      return yield* refreshMembers(writer);
    }).pipe(Effect.withSpan("ChatChannels.kick"));

  return { invite, kick, members };
});
