import type { MessagePage } from "@avazal/schema/chat/api/read";
import type { Conversation } from "@avazal/schema/chat/chat";
import { type ConversationId, toExternalId } from "@avazal/schema/chat/ids";
import type { ChatMessage } from "@avazal/schema/chat/messages/message";
import { Effect } from "effect";
import type { ConversationViewer } from "../db/viewer";
import { type MemberLoader, memberIdsOf } from "../hydrate/hydrate";
import { historyState, type StreamPage } from "../messages/message-stream";

const readCursorOf = (
  viewer: ConversationViewer,
  conversationId: ConversationId
): MessagePage["readCursor"] =>
  viewer.lastReadMessageId === null || viewer.lastReadAt === null
    ? null
    : {
        conversationId,
        messageId: toExternalId(viewer.lastReadMessageId),
        at: viewer.lastReadAt,
      };

export const pageMemberIds = (
  conversation: Conversation,
  messages: readonly ChatMessage[]
) =>
  memberIdsOf(
    messages,
    conversation.dmMemberId === null ? [] : [conversation.dmMemberId]
  );

export const messagePageOf = (
  load: MemberLoader,
  viewer: ConversationViewer,
  titled: Conversation,
  page: StreamPage,
  hydrated: readonly ChatMessage[],
  memberIds: readonly string[]
) =>
  Effect.gen(function* () {
    const importable =
      viewer.workspace.provider !== "local" &&
      (viewer.workspace.importMode === "all" ||
        viewer.conversation.importEnabled);
    const history =
      page.hasOlder || !importable
        ? { importing: false, cut: false }
        : historyState(viewer.conversation);
    const backfilling = history.importing;
    const conversation = viewer.preview ? { ...titled, preview: true } : titled;
    return {
      conversation,
      messages: hydrated,
      members: yield* load(conversation.workspaceId, memberIds),
      readCursor: readCursorOf(viewer, conversation.id),
      hasOlder: page.hasOlder || backfilling,
      hasNewer: page.hasNewer,
      backfilling,
      historyCut: history.cut,
    } satisfies MessagePage;
  });
