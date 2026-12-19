import { createFileRoute } from "@tanstack/react-router";
import { SettingsShell } from "@/components/settings/layout/settings-shell";
import { deviceCacheReady } from "@/lib/auth/get-session";
import { queryClient } from "@/query-client";
import { sectionAtPath } from "@/settings/settings-sections";
import { warmSettings } from "@/settings/warm-settings";
import { requireFeature } from "@/workspace-features/require-feature";

export const Route = createFileRoute("/w/settings")({
  ssr: false,
  beforeLoad: ({ context, location }) => {
    const section = sectionAtPath(location.pathname);
    if (section !== null && "feature" in section) {
      return requireFeature(context.session, section.feature);
    }
  },
  loader: async ({ cause, context }) => {
    if (context.session === "signedIn" && cause !== "stay") {
      await deviceCacheReady();
      warmSettings(queryClient, cause === "preload").catch(() => undefined);
    }
  },
  component: SettingsShell,
});
