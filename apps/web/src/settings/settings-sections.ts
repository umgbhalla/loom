import { KEY_AGENT_NAMES } from "@avazal/schema/agents/runs/routes";
import { WORKSPACE_PATHS } from "@avazal/schema/public/workspace-path";
import type { FeatureSwitches } from "@/workspace-features/use-workspace-features";

const SETTINGS_GROUPS = [
  {
    label: "Account",
    items: [
      {
        id: "profile",
        label: "Profile",
        command: "Edit your profile",
        to: "/w/settings/profile",
      },
      {
        id: "notifications",
        label: "Notifications",
        command: "Choose what Avazal notifies you about",
        to: "/w/settings/notifications",
      },
      {
        id: "appearance",
        label: "Appearance",
        command: "Change appearance and sidebar preferences",
        to: "/w/settings/appearance",
      },
      {
        id: "keyboard",
        label: "Keyboard shortcuts",
        command: "Customize keyboard shortcuts",
        to: "/w/settings/keyboard",
      },
      {
        id: "mailboxes",
        label: "Connected accounts",
        command: "Manage connected accounts",
        to: "/w/settings/mailboxes",
        feature: "google",
      },
    ],
  },
  {
    label: "Organization",
    items: [
      {
        id: "organization",
        label: "General",
        command: "Workspace settings",
        to: "/w/settings/organization",
      },
      {
        id: "members",
        label: "Members",
        command: "Invite and manage members",
        to: "/w/settings/members",
      },
    ],
  },
  {
    label: "Mail",
    items: [
      {
        id: "drafts",
        label: "Drafts",
        command: "Draft settings",
        to: "/w/settings/drafts",
        feature: "gmail",
      },
    ],
  },
  {
    label: "Calendar",
    items: [
      {
        id: "scheduling",
        label: "Scheduling",
        command: "Set scheduling preferences",
        to: "/w/settings/scheduling",
        feature: "calendar",
      },
    ],
  },
  {
    label: "Chat",
    items: [
      {
        id: "slack",
        label: "Slack",
        command:
          "Choose where Slack opens, what your reactions do and turn Full sync on or off",
        to: "/w/settings/slack",
        feature: "slack",
      },
    ],
  },
  {
    label: "Agents",
    items: [
      {
        id: "coding-agents",
        label: "Coding agents",
        command: `Connect ${KEY_AGENT_NAMES}`,
        to: "/w/settings/coding-agents",
        feature: "agents",
      },
      {
        id: "triggers",
        label: "Triggers",
        command: "Send matching messages to an agent",
        to: "/w/settings/triggers",
        feature: "triggers",
        wide: true,
      },
      {
        id: "agents",
        label: "Identities",
        command: "Manage agent identities and personas",
        to: "/w/settings/agents",
        feature: "agents",
      },
      {
        id: "api-keys",
        label: "API keys",
        command: "Create API keys for agents and MCP",
        to: "/w/settings/api-keys",
        feature: "agents",
      },
    ],
  },
  {
    label: "Admin",
    admin: true,
    items: [
      {
        id: "slack-import",
        label: "Slack import",
        command: "Choose which Slack channels to import",
        to: "/w/settings/slack-import",
        feature: "slack",
      },
    ],
  },
] as const;

type SettingsGroup = (typeof SETTINGS_GROUPS)[number];

export type SettingsSectionEntry = SettingsGroup["items"][number];

export type SettingsSectionId = SettingsSectionEntry["id"];

export type SettingsPath = SettingsSectionEntry["to"];

export const SETTINGS_ENTRIES = SETTINGS_GROUPS.flatMap((group) =>
  group.items.map((item) => ({ ...item, group: group.label }))
);

export const DEFAULT_SETTINGS_PATH: SettingsPath = WORKSPACE_PATHS.profile;

type SettingsEntry = (typeof SETTINGS_ENTRIES)[number];

const SETTINGS_BY_ID = Object.fromEntries(
  SETTINGS_ENTRIES.map((entry) => [entry.id, entry])
) as Record<SettingsSectionId, SettingsEntry>;

export const settingsSection = (id: SettingsSectionId) => SETTINGS_BY_ID[id];

export const settingsEntry = (id: string) =>
  SETTINGS_ENTRIES.find((entry) => entry.id === id) ?? SETTINGS_BY_ID.profile;

const isAtPath = (pathname: string, to: string) =>
  pathname === to ||
  pathname.startsWith(`${to}/`) ||
  pathname.startsWith(`${to}?`);

export const sectionAtPath = (pathname: string) =>
  SETTINGS_ENTRIES.find((entry) => isAtPath(pathname, entry.to)) ?? null;

export const settingsEntryShown = (
  entry: SettingsSectionEntry,
  features: FeatureSwitches
) => !("feature" in entry) || features[entry.feature];

export const visibleGroups = (admin: boolean, features: FeatureSwitches) =>
  SETTINGS_GROUPS.filter((group) => admin || !("admin" in group))
    .map((group) => ({
      label: group.label,
      items: group.items.filter((item) => settingsEntryShown(item, features)),
    }))
    .filter((group) => group.items.length > 0);
