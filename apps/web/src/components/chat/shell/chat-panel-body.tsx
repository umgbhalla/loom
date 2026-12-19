import type { Conversation } from "@avazal/schema/chat/chat";
import type { ExternalId } from "@avazal/schema/chat/ids";
import { SidePane } from "@avazal/ui/components/side-pane/side-pane";
import type { ChatData } from "@/chat/data/chat-data";
import type { ChatView } from "@/chat/view/chat-view";
import { ConnectCard } from "@/components/chat/connect/connect-card";
import { ConnectingScreen } from "@/components/chat/connect/connecting-screen";
import { ProfilePane } from "@/components/chat/profile/profile-pane";
import { ChatMain } from "@/components/chat/shell/chat-main";
import { InlineError } from "@/components/errors/inline-error";

export function ChatPanelBody({
  conversation,
  data,
  profile,
  view,
}: {
  readonly conversation: Conversation | null;
  readonly data: ChatData;
  readonly profile: ExternalId | null;
  readonly view: ChatView;
}) {
  const unconnected = data.connection.data === null && !data.connection.loading;
  const failure = unconnected ? data.workspacesFailure : null;
  if (failure) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-6">
        <InlineError
          error={failure.error}
          onRetry={failure.retry}
          subject="your workspaces"
        >
          Your mail and calendar still work.
        </InlineError>
      </div>
    );
  }
  if (unconnected && data.linking && !data.local) {
    return <ConnectingScreen />;
  }
  if (unconnected && data.connectable !== null) {
    return <ConnectCard local={data.local === true} />;
  }
  return (
    <SidePane.Layout
      pane={profile === null ? null : <ProfilePane memberId={profile} />}
    >
      <ChatMain conversation={conversation} data={data} view={view} />
    </SidePane.Layout>
  );
}
