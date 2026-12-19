import type { ChatChange, IncomingMessage } from "@avazal/chat/domain/changes";
import type { ChangePage } from "@avazal/chat/ports/chat-provider-types";
import type { ConversationFields } from "@avazal/schema/chat/chat";
import type { ExternalId } from "@avazal/schema/chat/ids";
import type { RichText } from "@avazal/schema/chat/messages/rich-text";
import { Clock, Effect, Option } from "effect";

export const localNow = Effect.map(
  Clock.currentTimeMillis,
  (at) => new Date(at)
);

export const page = (...changes: readonly ChatChange[]): ChangePage => ({
  changes,
  next: Option.none(),
});

export const conversation = (
  externalId: ExternalId,
  kind: ConversationFields["kind"],
  name: string | null,
  createdBy: ExternalId,
  createdAt: Date,
  purpose: string | null = null
): ConversationFields => ({
  externalId,
  kind,
  name,
  topic: null,
  purpose,
  dmMemberId: null,
  shared: "none",
  archived: false,
  readOnly: false,
  postingRestricted: false,
  threadsRestricted: false,
  tabs: [],
  huddle: null,
  createdBy,
  createdAt,
});

export const membership = (
  conversationId: ExternalId,
  memberId: ExternalId,
  at: Date,
  state: "joined" | "left"
): readonly ChatChange[] => [
  {
    _tag: "ConversationMemberSet",
    conversationId,
    memberId,
    present: state === "joined",
  },
  { _tag: "MembershipSet", conversationId, memberId, at, state },
];

export const message = (
  id: ExternalId,
  memberId: ExternalId,
  content: RichText,
  sentAt: Date,
  extra: Partial<IncomingMessage> = {}
): IncomingMessage => ({
  id,
  sentAt,
  author: { _tag: "Member", memberId },
  kind: "message",
  system: null,
  content,
  attachments: [],
  thread: null,
  editedAt: null,
  restricted: null,
  fileIds: [],
  ...extra,
});
