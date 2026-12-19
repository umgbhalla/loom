import { Button } from "@avazal/ui/components/buttons/button";
import { EmptyState } from "@avazal/ui/components/feedback/empty-state";
import { useState } from "react";
import { KeyboardEditorContext } from "@/components/settings/keyboard/keyboard-editor-context";
import { KeyboardToolbar } from "@/components/settings/keyboard/keyboard-toolbar";
import { ShortcutCard } from "@/components/settings/keyboard/shortcut-card";
import { SettingsSection } from "@/components/settings/layout/settings-section";
import {
  filteredSections,
  NO_FILTER,
  type ShortcutFilter,
} from "@/keyboard/shortcut-filter";
import { type ShortcutId, shortcutOf } from "@/keyboard/shortcuts";
import { useKeyboardEditor } from "@/keyboard/use-keyboard-editor";
import { localApp } from "@/lib/site/local-app";
import {
  appShown,
  useWorkspaceFeatures,
} from "@/workspace-features/use-workspace-features";

const shortcutApp = (id: ShortcutId) => {
  if (id === "chat.agent") {
    return "agents";
  }
  return id.startsWith("go.")
    ? id.slice(3)
    : shortcutOf(id).section.toLowerCase();
};

export function KeyboardSection() {
  const editor = useKeyboardEditor();
  const [filter, setFilter] = useState<ShortcutFilter>(NO_FILTER);
  const { overrides } = editor.state;
  const features = useWorkspaceFeatures();
  const edited = Object.keys(overrides).length;
  const shown = (id: ShortcutId) =>
    !localApp || appShown(features, shortcutApp(id));
  const sections = filteredSections(filter, overrides, shown);
  return (
    <KeyboardEditorContext value={editor}>
      <SettingsSection
        actions={
          <Button
            disabled={edited === 0}
            onClick={editor.actions.resetAll}
            size="mail"
            variant="line"
          >
            Reset all
          </Button>
        }
        section="keyboard"
      >
        <KeyboardToolbar edited={edited} filter={filter} onFilter={setFilter} />
        {sections.map(({ ids, section }) => (
          <ShortcutCard ids={ids} key={section} section={section} />
        ))}
        {sections.length === 0 ? (
          <EmptyState className="py-10" variant="pane">
            <EmptyState.Title>No results</EmptyState.Title>
          </EmptyState>
        ) : null}
      </SettingsSection>
    </KeyboardEditorContext>
  );
}
