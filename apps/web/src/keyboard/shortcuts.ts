import { localApp } from "@/lib/site/local-app";

export const SHORTCUT_SECTIONS = [
  "General",
  "Navigation",
  "Tabs and panes",
  "Mail",
  "Chat",
  "Agents",
  "Calendar",
  "Todos",
] as const;

export type ShortcutSection = (typeof SHORTCUT_SECTIONS)[number];

export interface Shortcut {
  readonly desktopKeys?: readonly string[];
  readonly desktopOnly?: true;
  readonly follows?: string;
  readonly hidden?: true;
  readonly keys: readonly string[];
  readonly label: string;
  readonly section: ShortcutSection;
}

const general = (label: string, keys: readonly string[]) =>
  ({ label, section: "General", keys }) as const;

const navigation = (label: string, keys: string, desktopKey?: string) =>
  ({
    label,
    section: "Navigation",
    keys: [keys],
    ...(desktopKey ? { desktopKeys: [desktopKey] } : {}),
  }) as const;

const tabs = (label: string, keys: readonly string[], desktopOnly = true) =>
  ({
    label,
    section: "Tabs and panes",
    keys,
    ...(desktopOnly ? { desktopOnly } : {}),
  }) as const;

const mail = (label: string, keys: readonly string[]) =>
  ({ label, section: "Mail", keys }) as const;

const mailContext = (label: string, keys: string, follows?: string) =>
  ({
    label,
    section: "Mail",
    keys: [keys],
    hidden: true,
    ...(follows ? { follows } : {}),
  }) as const;

const chat = (label: string, keys: readonly string[]) =>
  ({ label, section: "Chat", keys }) as const;

const calendar = (label: string, keys: string) =>
  ({ label, section: "Calendar", keys: [keys] }) as const;

const todo = (label: string, keys: string) =>
  ({ label, section: "Todos", keys: [keys] }) as const;

const SHORTCUTS = {
  "menu.toggle": general("Command menu", ["mod+k"]),
  "help.toggle": general("Keyboard shortcuts", ["shift+?"]),
  "sidebar.toggle": general("Toggle sidebar", ["mod+b"]),
  "settings.open": general("Settings", ["mod+,"]),
  "theme.toggle": general("Toggle theme", ["shift+t"]),
  "input.focus": general("Jump to the message box", ["mod+i"]),
  "changeRequest.toggle": general("Request a change", ["mod+e"]),
  undo: general("Undo the last action", ["z"]),
  "go.chat": navigation(localApp ? "Go to Chat" : "Go to Slack", "g s"),
  "go.notifications": navigation("Go to Notifications", "g n"),
  "go.mail": navigation("Go to Email", "g m"),
  "go.calendar": navigation("Go to Calendar", "g l"),
  "go.files": navigation("Go to Files", "g f"),
  "go.agents": navigation("Go to Agents", "g a"),
  "area.next": navigation("Focus next area", "f6"),
  "area.prev": navigation("Focus previous area", "shift+f6"),
  "history.back": { ...navigation("Back", "mod+["), desktopOnly: true },
  "history.forward": { ...navigation("Forward", "mod+]"), desktopOnly: true },
  "tabs.new": tabs("New tab", ["mod+t"]),
  "tabs.close": tabs("Close tab", ["mod+w"]),
  "tabs.reopen": tabs("Reopen closed tab", ["mod+shift+t"]),
  "tabs.closeOthers": tabs("Close other tabs", ["mod+alt+w"], false),
  "tabs.next": tabs("Next tab", ["mod+shift+]", "ctrl+tab"]),
  "tabs.prev": tabs("Previous tab", ["mod+shift+[", "ctrl+shift+tab"]),
  "pane.focusNext": tabs("Focus next pane", ["mod+alt+right"], false),
  "pane.focusPrev": tabs("Focus previous pane", ["mod+alt+left"], false),
  "pane.zoom": tabs("Zoom pane", ["mod+shift+enter"], false),
  "thread.next": mail("Next thread", ["j"]),
  "thread.prev": mail("Previous thread", ["k"]),
  "thread.open": mail("Open thread", ["enter"]),
  "tab.next": mail("Next open thread", ["l"]),
  "tab.prev": mail("Previous open thread", ["h"]),
  "go.inbox": mail("Go to inbox", ["g i"]),
  "go.updates": mail("Skim updates", ["g u"]),
  "go.other": mail("View other", ["g o"]),
  "go.drafts": mail("Go to drafts", ["g d"]),
  "thread.done": mail("Mark done", ["e"]),
  "thread.read": mail("Mark as read", ["shift+i"]),
  "thread.unread": mail("Mark as unread", ["shift+u"]),
  "draft.focus": mail("Reply or edit draft", ["r"]),
  "thread.forward": mail("Forward", ["f"]),
  "compose.open": { ...mail("Compose", ["c"]), desktopKeys: ["mod+n"] },
  "draft.send": mail("Send", ["mod+enter"]),
  "draft.schedule": mail("Schedule", ["s"]),
  "draft.discard": mail("Discard draft", ["mod+backspace"]),
  "pane.toggle": mail("Toggle side pane", ["mod+\\"]),
  "menu.close": mailContext("Close menu", "escape"),
  "compose.close": mailContext("Close compose", "escape"),
  "thread.close": mailContext("Back to list", "escape"),
  "scheduled.close": mailContext("Back to list", "escape"),
  "draft.leave": mailContext("Leave the reply", "escape"),
  "draft.nextGap": mailContext("Fill the next gap", "tab"),
  "scheduled.sendNow": mailContext("Send now", "mod+enter", "draft.send"),
  "scheduled.reschedule": mailContext("Reschedule", "s", "draft.schedule"),
  "scheduled.cancel": mailContext(
    "Cancel send",
    "mod+backspace",
    "draft.discard"
  ),
  "chat.next": chat("Next message", ["j"]),
  "chat.prev": chat("Previous message", ["k"]),
  "chat.tabNext": chat("Next channel tab", ["l", "mod+alt+]"]),
  "chat.tabPrev": chat("Previous channel tab", ["h", "mod+alt+["]),
  "chat.jumpNewest": chat("Jump to newest unread", ["mod+j"]),
  "chat.react": chat("React", ["e", "r"]),
  "chat.thread": chat("Open thread", ["t"]),
  "chat.forward": chat("Forward", ["f"]),
  "chat.save": chat("Save for later", ["s"]),
  "chat.agent": chat("Send to agent", ["a"]),
  "chat.newMessage": {
    ...chat("New message", ["c"]),
    desktopKeys: ["mod+n"],
  },
  "agents.newRun": {
    label: "New agent run",
    section: "Agents",
    keys: ["n"],
  },
  "calendar.today": calendar("Go to today", "t"),
  "calendar.next": calendar("Next day, week or month", "j"),
  "calendar.prev": calendar("Previous day, week or month", "k"),
  "calendar.day": calendar("Day view", "d"),
  "calendar.week": calendar("Week view", "w"),
  "calendar.month": calendar("Month view", "m"),
  "todo.next": todo("Next item", "down"),
  "todo.prev": todo("Previous item", "up"),
} as const satisfies Record<string, Shortcut>;

export type ShortcutId = keyof typeof SHORTCUTS;

const CATALOG: Readonly<Record<ShortcutId, Shortcut>> = SHORTCUTS;

export const shortcutOf = (id: ShortcutId): Shortcut => CATALOG[id];

export const SHORTCUT_IDS = Object.keys(SHORTCUTS) as readonly ShortcutId[];

export const listedShortcuts = (section: ShortcutSection) =>
  SHORTCUT_IDS.filter(
    (id) => CATALOG[id].section === section && CATALOG[id].hidden === undefined
  );
