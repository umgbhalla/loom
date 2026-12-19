import { Button } from "@avazal/ui/components/buttons/button";
import { EmptyState } from "@avazal/ui/components/feedback/empty-state";
import { KbdChord } from "@avazal/ui/components/kbd";
import { useShortcut } from "@avazal/ui/hooks/keyboard/use-shortcut";
import { CONNECTABLE, PROVIDER_LABEL } from "@/chat/connect/provider-display";
import { useChatDirectory } from "@/components/chat/shell/chat-context";
import { ChatArt } from "@/components/shell/empty-art";
import { startChatConnect } from "@/errors/show-error-toast";

const connect = () => startChatConnect(CONNECTABLE);

export function ConnectCard({ local = false }: { readonly local?: boolean }) {
  const { connectable } = useChatDirectory();
  const label = PROVIDER_LABEL[CONNECTABLE];
  const available = !local && connectable.includes(CONNECTABLE);
  useShortcut("enter", {
    meta: true,
    disabled: !available,
    onTrigger: connect,
  });
  if (!available) {
    return (
      <EmptyState variant="connect">
        <EmptyState.Icon>
          <ChatArt />
        </EmptyState.Icon>
        <EmptyState.Content>
          <EmptyState.Title>
            {local ? "Chat is unavailable" : `${label} isn't switched on yet`}
          </EmptyState.Title>
        </EmptyState.Content>
      </EmptyState>
    );
  }
  return (
    <EmptyState variant="connect">
      <EmptyState.Icon>
        <ChatArt />
      </EmptyState.Icon>
      <EmptyState.Content>
        <EmptyState.Title>Chat</EmptyState.Title>
      </EmptyState.Content>
      <EmptyState.Actions>
        <Button
          className="h-8 rounded-md px-3"
          data-design="connect-chat-button"
          onClick={connect}
          size="mail"
          variant="brand"
        >
          Connect {label}
          <KbdChord className="w-auto px-1" keys="mod+enter" variant="brand" />
        </Button>
      </EmptyState.Actions>
    </EmptyState>
  );
}
