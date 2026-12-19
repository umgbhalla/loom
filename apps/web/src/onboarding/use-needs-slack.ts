import { useQuery } from "@tanstack/react-query";
import { CONNECTABLE } from "@/chat/connect/provider-display";
import { chatProvidersQuery, workspacesQuery } from "@/chat/data/chat-queries";

export function useNeedsSlack(enabled: boolean) {
  const providers = useQuery({ ...chatProvidersQuery, enabled });
  const workspaces = useQuery({ ...workspacesQuery, enabled });
  return (
    enabled &&
    providers.data?.local !== true &&
    providers.data?.connectable.includes(CONNECTABLE) === true &&
    workspaces.data?.length === 0
  );
}
