import type { WorkspaceConnection } from "@avazal/schema/chat/api/workspaces";
import type { Workspace } from "@avazal/schema/chat/chat";
import type { ChatProviderId } from "@avazal/schema/chat/ids";
import { CheckIcon, ChevronIcon } from "@avazal/ui/components/icons/menu-icons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@avazal/ui/components/overlays/dropdown-menu";
import { DialogPresence } from "@avazal/ui/components/ui/dialog/dialog-presence";
import { FOCUS_RING } from "@avazal/ui/lib/keyboard/focus";
import { MENU_ICON, MENU_ITEM } from "@avazal/ui/lib/popup";
import { cn } from "@avazal/ui/lib/utils";
import { ClockIcon, LinkIcon } from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { openChannelDialog } from "@/chat/channels/channel-dialogs";
import { PROVIDER_LABEL } from "@/chat/connect/provider-display";
import { useDirectoryBackend } from "@/chat/directory/directory-backend";
import { channelDirectoryQuery } from "@/chat/directory/directory-queries";
import { historyLabel } from "@/chat/messages/history/history-depth";
import {
  patchChatSearch,
  workspaceSearch,
} from "@/chat/search/chat-search-patches";
import { useWorkspaceActions } from "@/chat/workspace/use-workspace-actions";
import {
  type WorkspaceState,
  workspaceState,
} from "@/chat/workspace/workspace-state";
import { PeopleIcon } from "@/components/chat/channels/channel-icons";
import { SlackConnectDialog } from "@/components/chat/channels/connect/slack-connect-dialog";
import { HashIcon, LeaveIcon } from "@/components/chat/chat-icons";
import { DisconnectWorkspaceDialog } from "@/components/chat/connect/disconnect-workspace-dialog";
import { useChatDirectory } from "@/components/chat/shell/chat-context";
import { HistoryDepthItems } from "@/components/chat/stream/lines/history-depth-items";
import { WorkspaceLogo } from "@/components/chat/workspace/workspace-logo";
import { PlusIcon } from "@/components/icons/app-icons";
import { startChatConnect } from "@/errors/show-error-toast";

const STATE_NOTE: Readonly<Record<WorkspaceState, string | null>> = {
  connecting: "Connecting",
  syncing: "Syncing",
  importing: null,
  disconnected: "Disconnected",
  live: null,
};

const PLAN_LABEL = { free: "Free plan", paid: "Paid plan" } as const;

const connectLabel = (
  provider: ChatProviderId,
  connectable: readonly ChatProviderId[]
) =>
  connectable.length === 1
    ? "Connect another workspace"
    : `Connect a ${PROVIDER_LABEL[provider]} workspace`;

const subtitleOf = (workspace: Workspace) =>
  [
    workspace.domain,
    workspace.plan === null ? null : PLAN_LABEL[workspace.plan],
  ]
    .filter((part) => part !== null)
    .join(" · ");

export function WorkspaceMenu({
  connection,
  connections,
}: {
  readonly connection: WorkspaceConnection;
  readonly connections: readonly WorkspaceConnection[];
}) {
  const [connectOpen, setConnectOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const { disconnect } = useWorkspaceActions();
  const { connectable } = useChatDirectory();
  const queryClient = useQueryClient();
  const backend = useDirectoryBackend();
  const warmChannels = (open: boolean) => {
    if (open) {
      queryClient
        .prefetchQuery(channelDirectoryQuery(backend, connection.workspace.id))
        .catch(() => undefined);
    }
  };
  const { workspace } = connection;
  const others = connections.filter(
    (candidate) => candidate.workspace.id !== workspace.id
  );
  const subtitle = subtitleOf(workspace);
  return (
    <>
      <DropdownMenu onOpenChange={warmChannels}>
        <DropdownMenuTrigger
          className={cn(
            "flex h-7 min-w-0 items-center gap-1 rounded-control px-2 outline-none hover:bg-chip",
            FOCUS_RING,
            "data-popup-open:bg-chip"
          )}
          data-design="workspace-menu-trigger"
          ref={trigger}
        >
          <span className="truncate font-semibold text-ink text-label leading-4">
            {workspace.name}
          </span>
          <ChevronIcon className="size-3 shrink-0 text-ink-faint" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-70">
          <div className="flex items-center gap-2.5 p-2">
            <WorkspaceLogo
              className="size-7 text-label"
              workspace={workspace}
            />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="truncate font-semibold text-ink text-label leading-4">
                {workspace.name}
              </span>
              {subtitle === "" ? null : (
                <span className="truncate text-2xs text-ink-faint leading-3.5">
                  {subtitle}
                </span>
              )}
            </span>
          </div>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() =>
              openChannelDialog({ kind: "browse" }, trigger.current)
            }
          >
            <HashIcon className={MENU_ICON} />
            Browse channels
          </DropdownMenuItem>
          <DropdownMenuItem
            render={
              <Link
                search={patchChatSearch({ kind: "directory", tab: "people" })}
                to="."
              />
            }
          >
            <PeopleIcon className={MENU_ICON} />
            People and user groups
          </DropdownMenuItem>
          {workspace.provider === "slack" ? (
            <DropdownMenuItem onClick={() => setConnectOpen(true)}>
              <LinkIcon className={MENU_ICON} />
              Slack Connect
            </DropdownMenuItem>
          ) : null}
          {workspace.provider === "local" ? null : (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <ClockIcon className={MENU_ICON} />
                <span className="flex-1">Message history</span>
                <span className="font-normal text-2xs text-ink-subtle leading-3.5">
                  {historyLabel(workspace.historyDays)}
                </span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <HistoryDepthItems
                  historyDays={workspace.historyDays}
                  workspaceId={workspace.id}
                />
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
          {others.length === 0 ? null : (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>Switch workspace</DropdownMenuLabel>
                {connections.map((candidate) => {
                  const current = candidate.workspace.id === workspace.id;
                  const note = STATE_NOTE[workspaceState(candidate)];
                  return (
                    <DropdownMenuItem
                      key={candidate.workspace.id}
                      render={
                        <Link
                          search={workspaceSearch(candidate.workspace.id)}
                          to="."
                        />
                      }
                    >
                      <WorkspaceLogo
                        className="size-4 text-3xs"
                        workspace={candidate.workspace}
                      />
                      <span className="flex-1 truncate">
                        {candidate.workspace.name}
                      </span>
                      {note === null ? null : (
                        <span className="font-normal text-2xs text-ink-subtle leading-3.5">
                          {note}
                        </span>
                      )}
                      <span className="flex w-3.5 justify-center">
                        {current ? <CheckIcon className={MENU_ICON} /> : null}
                      </span>
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuGroup>
            </>
          )}
          <DropdownMenuSeparator />
          {connectable.map((provider) => (
            <DropdownMenuItem
              key={provider}
              onClick={() => startChatConnect(provider)}
            >
              <PlusIcon className={MENU_ICON} />
              {connectLabel(provider, connectable)}
            </DropdownMenuItem>
          ))}
          {workspace.provider === "local" ? null : (
            <DropdownMenuItem
              className={cn(
                MENU_ITEM,
                "text-destructive data-highlighted:text-destructive"
              )}
              onClick={() => setConfirming(true)}
            >
              <LeaveIcon className="size-3.5" />
              Disconnect {workspace.name}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <DialogPresence value={connectOpen}>
        {() => (
          <SlackConnectDialog
            onClose={() => setConnectOpen(false)}
            workspace={workspace}
          />
        )}
      </DialogPresence>
      <DisconnectWorkspaceDialog
        onClose={() => setConfirming(false)}
        onConfirm={() => disconnect(connection.account.id)}
        open={confirming}
        workspace={workspace}
      />
    </>
  );
}
