import { Schema } from "effect";
import {
  describedId,
  identifiedId,
  PrefixedId,
  withoutControl,
} from "../ids/prefixed-id";

export const ChatProviderId = Schema.Literal(
  "slack",
  "teams",
  "sandbox",
  "local"
);
export type ChatProviderId = typeof ChatProviderId.Type;

export const ExternalId = Schema.String.pipe(
  Schema.minLength(1),
  withoutControl,
  Schema.brand("ExternalId")
);
export type ExternalId = typeof ExternalId.Type;

const slackId = (identifier: string, description: string) =>
  identifiedId(ExternalId, identifier, description);

export const describedExternalId = (description: string) =>
  describedId(ExternalId, description);

export const SlackMessageId = slackId(
  "SlackMessageId",
  "A Slack message, named by its timestamp such as 1733050000.123456, the ts in its permalink. From messages_list, conversations_get, search_query or search_resolve."
);

export const SlackThreadRootId = slackId(
  "SlackThreadRootId",
  "The messageId of a thread's first message. From messages_list or messages_get."
);

export const SlackMemberId = slackId(
  "SlackMemberId",
  "A Slack member id, such as U0123ABCD. From people_list."
);

export const SlackFileId = slackId(
  "SlackFileId",
  "A Slack file id, such as F0123ABCD, for a file, List or canvas. From files_list, lists_list or documents_list."
);

export const SlackListItemId = slackId(
  "SlackListItemId",
  "A row in a Slack List. From tasks_list."
);

export const SlackAppId = slackId(
  "SlackAppId",
  "A Slack app id, such as A0123ABCD, for an app that posts or unfurls."
);

export const SlackBotId = slackId(
  "SlackBotId",
  "A Slack bot id, such as B0123ABCD, that an app posts with."
);

export const SlackChannelId = slackId(
  "SlackChannelId",
  "Slack's own id for a channel or DM, such as C0123ABCD. Operations take the Avazal conversationId from conversations_list instead."
);

export const SlackBookmarkId = slackId(
  "SlackBookmarkId",
  "A channel bookmark or bookmark folder. From bookmarks_list."
);

export const SlackUsergroupId = slackId(
  "SlackUsergroupId",
  "A Slack user group, such as S0123ABCD. From people_list with groups: true."
);

export const SlackOrgId = slackId(
  "SlackOrgId",
  "A Slack organisation, such as E0123ABCD or T0123ABCD, that a member or shared channel comes from."
);

export const SlackCommentThreadId = slackId(
  "SlackCommentThreadId",
  "A comment thread on a canvas, the threadId canvases_thread and canvases_reply take. From canvases_comments or canvases_comment."
);

export const SlackScheduledMessageId = slackId(
  "SlackScheduledMessageId",
  "A message waiting to post, the scheduledId messages_unschedule takes. From messages_scheduled or messages_schedule."
);

export const ChatWorkspaceId = PrefixedId(
  "chws_",
  "ChatWorkspaceId",
  "Connected Slack workspace"
);
export type ChatWorkspaceId = typeof ChatWorkspaceId.Type;

export const ChatWorkspaceWireId = Schema.String.pipe(
  Schema.brand("ChatWorkspaceId")
);

export const ChatAccountId = PrefixedId(
  "chac_",
  "ChatAccountId",
  "Your account in a chat workspace"
);
export type ChatAccountId = typeof ChatAccountId.Type;

export const ConversationId = PrefixedId(
  "chcv_",
  "ConversationId",
  "Slack channel or DM"
);
export type ConversationId = typeof ConversationId.Type;

export const toExternalId = Schema.decodeUnknownSync(ExternalId);
export const toWorkspaceId = Schema.decodeUnknownSync(ChatWorkspaceId);
export const toAccountId = Schema.decodeUnknownSync(ChatAccountId);
export const toConversationId = Schema.decodeUnknownSync(ConversationId);
