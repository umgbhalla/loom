import type { Keybindings } from "@avazal/schema/chat/messages/saved";
import {
  configuredKeysOf,
  isBrowserKey,
  isEdited,
} from "@/keyboard/keybindings";
import {
  listedShortcuts,
  SHORTCUT_SECTIONS,
  type ShortcutId,
  shortcutOf,
} from "@/keyboard/shortcuts";

export interface ShortcutFilter {
  readonly edited: boolean;
  readonly keys: string | null;
  readonly query: string;
}

export const NO_FILTER: ShortcutFilter = {
  edited: false,
  keys: null,
  query: "",
};

export const shownKeysOf = (
  id: ShortcutId,
  overrides: Keybindings,
  onDesktop: boolean
) =>
  configuredKeysOf(id, overrides).filter(
    (keys) =>
      onDesktop ||
      shortcutOf(id).desktopOnly !== undefined ||
      !isBrowserKey(keys)
  );

const startsWithKeys = (keys: string, pressed: string) =>
  keys === pressed || keys.startsWith(`${pressed} `);

const passesFilter = (
  id: ShortcutId,
  filter: ShortcutFilter,
  overrides: Keybindings
) => {
  if (filter.edited && !isEdited(id, overrides)) {
    return false;
  }
  if (filter.keys !== null) {
    const { keys } = filter;
    if (keys === "") {
      return true;
    }
    return configuredKeysOf(id, overrides).some((taken) =>
      startsWithKeys(taken, keys)
    );
  }
  return shortcutOf(id)
    .label.toLowerCase()
    .includes(filter.query.trim().toLowerCase());
};

export const filteredSections = (
  filter: ShortcutFilter,
  overrides: Keybindings,
  shown: (id: ShortcutId) => boolean = () => true
) =>
  SHORTCUT_SECTIONS.map((section) => ({
    section,
    ids: listedShortcuts(section).filter(
      (id) => shown(id) && passesFilter(id, filter, overrides)
    ),
  })).filter(({ ids }) => ids.length > 0);
