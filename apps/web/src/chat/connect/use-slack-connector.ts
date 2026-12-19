import { useQuery } from "@tanstack/react-query";
import { chatProvidersQuery } from "@/chat/data/chat-queries";
import { workspaceFeaturesQuery } from "@/workspace-features/workspace-features-queries";

export function useSlackConnector() {
  const providers = useQuery(chatProvidersQuery);
  const features = useQuery(workspaceFeaturesQuery);
  const local = providers.data?.local === true;
  const granted =
    features.data && "slack" in features.data
      ? features.data.slack === true
      : providers.data?.connectable.includes("slack") === true;
  return {
    local,
    connectable:
      granted && providers.data?.connectable.includes("slack") === true,
    showSlack: !local || granted,
  };
}
