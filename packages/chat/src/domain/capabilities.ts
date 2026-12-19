import type { ChatCapabilities } from "@avazal/schema/chat/chat";
import type { ChatProviderId } from "@avazal/schema/chat/ids";

const SLACK: ChatCapabilities = {
  presence: "poll-one",
  typing: "provider",
  readState: "write+poll",
  threadReadState: "avazal-only",
  threads: "all-conversations",
  customEmoji: true,
  scheduleSend: true,
  pins: true,
  bookmarks: true,
  canvases: true,
  lists: true,
  huddles: true,
  linkOut: { label: "Slack" },
};

const TEAMS: ChatCapabilities = {
  presence: "poll-batch",
  typing: "avazal-only",
  readState: "write+poll",
  threadReadState: "none",
  threads: "channels-only",
  customEmoji: false,
  scheduleSend: false,
  pins: false,
  bookmarks: false,
  canvases: false,
  lists: false,
  huddles: false,
  linkOut: { label: "Teams" },
};

const SANDBOX: ChatCapabilities = {
  ...SLACK,
  presence: "avazal-only",
  typing: "avazal-only",
  readState: "avazal-only",
  linkOut: null,
};

export const CAPABILITIES: Readonly<Record<ChatProviderId, ChatCapabilities>> =
  {
    slack: SLACK,
    teams: TEAMS,
    sandbox: SANDBOX,
    local: {
      ...SANDBOX,
      customEmoji: false,
      scheduleSend: false,
      bookmarks: false,
      canvases: false,
      lists: false,
      huddles: false,
    },
  };
