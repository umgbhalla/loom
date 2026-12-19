import { createFileRoute } from "@tanstack/react-router";
import { credentialsQuery, runsQuery } from "@/agents/agents-queries";
import { validateAgentsSearch } from "@/agents/agents-search";
import { AgentsScreen } from "@/components/agents/agents-screen";
import { useSessionUser } from "@/lib/auth/auth-session-actions";
import { deviceCacheReady } from "@/lib/auth/get-session";
import { queryClient } from "@/query-client";
import { requireFeature } from "@/workspace-features/require-feature";

export const Route = createFileRoute("/w/agents")({
  validateSearch: validateAgentsSearch,
  ssr: false,
  beforeLoad: ({ context }) => requireFeature(context.session, "agents"),
  loader: async ({ cause, context }) => {
    if (context.session === "signedIn" && cause !== "stay") {
      await deviceCacheReady();
      queryClient.prefetchQuery(runsQuery()).catch(() => undefined);
      queryClient.prefetchQuery(credentialsQuery()).catch(() => undefined);
    }
  },
  component: AgentsRoute,
});

function AgentsRoute() {
  const { agent, run } = Route.useSearch();
  const navigate = Route.useNavigate();
  const user = useSessionUser();
  return (
    <AgentsScreen
      agent={agent ?? null}
      onSelect={(id) =>
        navigate({ search: (prev) => ({ ...prev, run: id ?? undefined }) })
      }
      selectedId={run ?? null}
      user={user}
    />
  );
}
