import { useQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { chatProvidersQuery, workspacesQuery } from "@/chat/data/chat-queries";
import { selectConnection } from "@/chat/workspace/workspace-state";
import { ConnectedStep } from "@/components/onboarding/connected-step";
import { SlackStep } from "@/components/onboarding/slack-step";
import { deviceCacheReady } from "@/lib/auth/get-session";
import { queryClient } from "@/query-client";

export const Route = createFileRoute("/w/welcome")({
  ssr: false,
  loader: async ({ context }) => {
    if (context.session !== "signedIn") {
      return;
    }
    await deviceCacheReady();
    const providers = await queryClient.ensureQueryData(chatProvidersQuery);
    if (providers.local) {
      throw redirect({ to: "/w/chat" });
    }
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
