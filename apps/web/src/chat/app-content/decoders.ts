import type { ChatProviderId } from "@avazal/schema/chat/ids";
import type { ChatMessage } from "@avazal/schema/chat/messages/message";
import type { AppBlock } from "@/chat/app-content/app-content";
import { slackBlocks } from "@/chat/app-content/slack/slack-blocks";

const unsupported = (): readonly AppBlock[] => [
  { kind: "unknown", label: "App content" },
];

export const APP_CONTENT: Readonly<
  Record<ChatProviderId, (payload: unknown) => readonly AppBlock[]>
> = {
  slack: slackBlocks,
  sandbox: slackBlocks,
  local: () => [],
  teams: unsupported,
};

export const appBlocksOf = (message: ChatMessage) =>
  message.attachments.flatMap((attachment) =>
    attachment._tag === "ProviderBlocks" && (attachment.frame ?? null) === null
      ? APP_CONTENT[attachment.provider](attachment.payload)
      : []
  );
