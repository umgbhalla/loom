import { useQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { workspacesQuery } from "@/chat/data/chat-queries";
import { selectConnection } from "@/chat/workspace/workspace-state";
import { ConnectedStep } from "@/components/onboarding/connected-step";
import { SlackStep } from "@/components/onboarding/slack-step";
import { deviceCacheReady } from "@/lib/auth/get-session";
import { localApp } from "@/lib/site/local-app";
import { queryClient } from "@/query-client";

export const Route = createFileRoute("/w/welcome")({
  ssr: false,
  beforeLoad: () => {
    if (localApp) {
      throw redirect({ to: "/w/chat", search: {}, replace: true });
    }
  },
  loader: async ({ context }) => {
    if (context.session !== "signedIn") {
      return;
    }
    await deviceCacheReady();
    await queryClient.prefetchQuery(workspacesQuery);
  },
  component: WelcomeRoute,
});

function WelcomeRoute() {
  const workspaces = useQuery(workspacesQuery);
  const connection = selectConnection(workspaces.data ?? [], undefined);
  return connection === null ? (
    <SlackStep />
  ) : (
    <ConnectedStep connection={connection} />
  );
}
