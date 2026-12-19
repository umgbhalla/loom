import type { SidebarRow } from "@avazal/schema/chat/api/read";
import type { Conversation } from "@avazal/schema/chat/chat";
import type { ExternalId } from "@avazal/schema/chat/ids";
import { DEFAULT_SECTIONS } from "@avazal/schema/chat/sidebar/sections";
import type { ComponentType } from "react";
import type { Orgs } from "@/chat/channels/channel-admin";
import {
  type ChatCommandId,
  chatCommandLabel,
} from "@/chat/commands/chat-commands";
import {
  conversationSpeaker,
  conversationTitle,
  type Members,
} from "@/chat/directory/chat-directory";
import { sidebarGroups } from "@/chat/sidebar/sidebar-groups";
import { hasSidebarUnread } from "@/chat/sidebar/sidebar-unread";
import { chatStripTab } from "@/chat/tabs/chat-strip-tab";
import { commandItem } from "@/command-menu/command-item";
import type { CommandMenuGroup } from "@/command-menu/command-menu-types";
import { conversationKey } from "@/command-menu/recent/recent-place-key";
import { PaperPlaneIcon } from "@/components/chat/chat-icons";
import { ConversationMark } from "@/components/chat/shell/conversation-mark";
import { HuddleIcon } from "@/components/chat/surfaces/surface-icons";
import {
  MenuActivityGlyph,
  MenuComposeGlyph,
  MenuLaterGlyph,
} from "@/components/shell/command-menu/command-menu-glyphs";
import { CommandMenuIcon } from "@/components/shell/command-menu/command-menu-icon";
import { localApp } from "@/lib/site/local-app";
import type { ChatTab } from "@/tabs/store/tab-schema";

type MenuGlyph = ComponentType<{ readonly className?: string }>;

type ChatMenuCommand = readonly [ChatCommandId, MenuGlyph, string | null];

const CHAT_GO_TO: readonly ChatMenuCommand[] = [
  ["chat.activity", MenuActivityGlyph, null],
  ["chat.later", MenuLaterGlyph, null],
  ["chat.drafts", PaperPlaneIcon, null],
  ["chat.huddles", HuddleIcon, null],
];

const CHAT_ACTIONS: readonly ChatMenuCommand[] = [
  ["chat.newMessage", MenuComposeGlyph, "C"],
];

export const CONVERSATION_KIND: Readonly<Record<Conversation["kind"], string>> =
  {
    channel: "Channel",
    private: "Channel",
    dm: "Direct message",
    self: "Direct message",
    group: "Group message",
  };

export interface ConversationPlaces {
  readonly me: ExternalId | null;
  readonly members: Members;
  readonly open: (tab: ChatTab) => void;
  readonly orgs: Orgs;
  readonly rows: readonly SidebarRow[];
}

export const conversationGroup = ({
  me,
  members,
  open,
  orgs,
  rows,
}: ConversationPlaces): CommandMenuGroup => {
  const title = (row: SidebarRow) =>
    conversationTitle(row.conversation, members);
  const ordered = sidebarGroups(DEFAULT_SECTIONS, rows, null, {
    hideMuted: false,
    now: 0,
    show: "all",
    slack: null,
    sort: "alphabetical",
    title: (conversation) => conversationTitle(conversation, members),
  }).flatMap((group) => group.rows);
  return {
    heading: "Conversations",
    kind: "places",
    shown: "searching",
    items: ordered.map((row) => {
      const speaker = conversationSpeaker(row.conversation, members, me);
      const tab = chatStripTab(
        row.conversation,
        row.conversation.workspaceId,
        title(row),
        speaker?.imageUrl ?? null
      );
      return {
        ...commandItem({
          key: conversationKey(row.conversation.id),
          label: title(row),
          hint: CONVERSATION_KIND[row.conversation.kind],
          icon: <ConversationMark orgs={orgs} row={row} speaker={speaker} />,
          onSelect: () => open(tab),
        }),
        demoted: speaker?.isApp === true,
        tab,
        unread: hasSidebarUnread(row),
      };
    }),
  };
};

const commandGroup = (
  heading: string,
  commands: readonly ChatMenuCommand[],
  run: (id: ChatCommandId) => void
): CommandMenuGroup => ({
  heading,
  items: commands.map(([id, glyph, hint]) =>
    commandItem({
      key: id,
      label: chatCommandLabel(id),
      hint,
      icon: <CommandMenuIcon icon={glyph} />,
      onSelect: () => run(id),
    })
  ),
});

export const chatViewsGroup = (
  run: (id: ChatCommandId) => void
): CommandMenuGroup => ({
  ...commandGroup(localApp ? "Chat" : "Slack", CHAT_GO_TO, run),
  shown: "searching",
});

export const chatMenuGroups = (
  run: (id: ChatCommandId) => void
): readonly CommandMenuGroup[] => [
  commandGroup("Go to", CHAT_GO_TO, run),
  commandGroup("Actions", CHAT_ACTIONS, run),
];
