import type {
  ChatPreferences,
  ChatPreferencesPatch,
  SidebarFilter,
  SidebarSort,
} from "@avazal/schema/chat/messages/saved";
import { Switch } from "@avazal/ui/components/inputs/switch";
import { SettingsFrame } from "@avazal/ui/components/settings-frame/settings-frame";
import { OptionSelectRow } from "@/components/settings/forms/option-select-row";
import { SettingsControlRow } from "@/components/settings/layout/settings-control-row";
import { useWorkspaceFeatures } from "@/workspace-features/use-workspace-features";

const SIDEBAR = [
  {
    key: "dmsTab",
    title: "Show DMs as a separate tab",
  },
  {
    key: "dmAvatars",
    title: "Show profile photos next to DMs",
  },
  { key: "hideMuted", title: "Hide muted channels" },
] as const;

const SORT_LABELS: Record<SidebarSort, string> = {
  slack: "Same as Slack",
  alphabetical: "Alphabetical",
  recent: "Most recent",
};

const SHOW_LABELS: Record<SidebarFilter, string> = {
  slack: "Same as Slack",
  all: "All conversations",
  active: "Active in the last 30 days",
  unreads: "Unreads only",
};

export function ChatAppearanceCard({
  onChange,
  preferences,
}: {
  readonly onChange: (patch: ChatPreferencesPatch) => void;
  readonly preferences: ChatPreferences;
}) {
  const { slack } = useWorkspaceFeatures();
  return (
    <SettingsFrame.Card title={slack ? "Slack" : "Chat"}>
      <OptionSelectRow
        label={(value) => (value === "compact" ? "Compact" : "Comfortable")}
        name="Message density"
        onChange={(density) => onChange({ density })}
        options={["comfortable", "compact"]}
        value={preferences.density}
      />
      <OptionSelectRow
        label={(value) => (value === "centred" ? "Centred" : "Wide")}
        name="Conversation width"
        onChange={(conversationWidth) => onChange({ conversationWidth })}
        options={["wide", "centred"]}
        value={preferences.conversationWidth}
      />
      <OptionSelectRow
        label={(value) =>
          value === "display" ? "Display names" : "Full names"
        }
        name="Names in messages"
        onChange={(names) => onChange({ names })}
        options={["display", "full"]}
        value={preferences.names}
      />
      <OptionSelectRow
        label={(value) =>
          value === "slack" && !slack ? "Workspace default" : SORT_LABELS[value]
        }
        name="Sort conversations"
        onChange={(sidebarSort) => onChange({ sidebarSort })}
        options={["slack", "alphabetical", "recent"]}
        value={preferences.sidebarSort}
      />
      <OptionSelectRow
        label={(value) =>
          value === "slack" && !slack ? "Workspace default" : SHOW_LABELS[value]
        }
        name="Show in sidebar"
        onChange={(sidebarFilter) => onChange({ sidebarFilter })}
        options={["slack", "all", "active", "unreads"]}
        value={preferences.sidebarFilter}
      />
      {SIDEBAR.map((row) => (
        <SettingsControlRow key={row.key} title={row.title}>
          <Switch
            aria-label={row.title}
            checked={preferences[row.key]}
            onCheckedChange={(checked) => onChange({ [row.key]: checked })}
          />
        </SettingsControlRow>
      ))}
    </SettingsFrame.Card>
  );
}
