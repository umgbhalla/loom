import { describe, expect, test } from "bun:test";
import { FEATURES_OFF, FEATURES_ON } from "@avazal/schema/workspace-features";
import {
  type GlobalPath,
  globalCommandGroups,
} from "@/command-menu/sources/global-commands";
import {
  type FeatureSwitches,
  featureSwitches,
} from "@/workspace-features/use-workspace-features";

const ALL_ON = featureSwitches(FEATURES_ON);

const groups = (
  go: (to: GlobalPath) => void = () => undefined,
  features: FeatureSwitches = ALL_ON
) =>
  globalCommandGroups({
    features,
    go,
    mod: "⌘",
    selectTheme: () => undefined,
    toggleTheme: () => undefined,
  }).flatMap((entry) => entry.items);

describe("globalCommandGroups", () => {
  test("follows the rail and shows each command's current keys", () => {
    const visited: GlobalPath[] = [];
    const items = groups((to) => visited.push(to));
    for (const item of items.slice(0, 6)) {
      item.onSelect();
    }
    expect(visited).toEqual([
      "/w/chat",
      "/w",
      "/w/calendar",
      "/w/files",
      "/w/agents",
      "/w/settings",
    ]);
    expect(items.slice(0, 7).map((item) => [item.label, item.hint])).toEqual([
      ["Go to Slack", "G S"],
      ["Go to Email", "G M"],
      ["Go to Calendar", "G L"],
      ["Go to Files", "G F"],
      ["Go to Agents", "G A"],
      ["Settings", "⌘,"],
      ["Toggle theme", "⇧T"],
    ]);
  });

  test("offers the shortcuts list everywhere", () => {
    expect(groups().find((item) => item.key === "help.toggle")?.label).toBe(
      "Keyboard shortcuts"
    );
  });

  test("jumps to every settings section", () => {
    expect(groups().map((item) => item.label)).toContain("Draft settings");
  });

  test("leaves out Email and Calendar when the workspace doesn't have them", () => {
    const labels = groups(
      undefined,
      featureSwitches({ ...FEATURES_OFF, gmail: false, calendar: false })
    ).map((item) => item.label);
    expect(labels).not.toContain("Go to Email");
    expect(labels).not.toContain("Go to Calendar");
    expect(labels).not.toContain("Draft settings");
    expect(labels).not.toContain("Manage connected accounts");
    expect(labels).not.toContain("Go to Agents");
    expect(labels).toContain("Go to Slack");
  });

  test("keeps connected accounts when only Calendar is on", () => {
    const labels = groups(
      undefined,
      featureSwitches({ ...FEATURES_OFF, gmail: false, calendar: true })
    ).map((item) => item.label);
    expect(labels).toContain("Go to Calendar");
    expect(labels).toContain("Manage connected accounts");
    expect(labels).not.toContain("Go to Email");
  });
});
