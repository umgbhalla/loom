import type { SidebarPage } from "@avazal/schema/chat/api/read";
import type { WorkspaceConnection } from "@avazal/schema/chat/api/workspaces";
import type { ChatCapabilities } from "@avazal/schema/chat/chat";
import type { CanvasDirectory } from "@avazal/schema/chat/surfaces";
import {
  type QueryClient,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { type UseNavigateResult, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo } from "react";
import { orgsById } from "@/chat/channels/channel-admin";
import { chatCommandView } from "@/chat/commands/chat-commands";
import { sidebarQuery, workspacesQuery } from "@/chat/data/chat-queries";
import {
  conversationTitle,
  membersById,
} from "@/chat/directory/chat-directory";
import { searchFor } from "@/chat/search/chat-search-patches";
import { canvasDirectoryQuery } from "@/chat/surfaces/surfaces-queries";
import { useCommandMenuWanted } from "@/command-menu/command-menu-state";
import type { CommandMenuGroup } from "@/command-menu/command-menu-types";
import { useCommandSource } from "@/command-menu/sources/command-sources";
import { canvasGroups } from "@/components/chat/shell/canvas-menu-items";
import {
  chatViewsGroup,
  conversationGroup,
} from "@/components/chat/shell/chat-menu-items";
import { whenIdle } from "@/lib/when-idle";
import { useOpenTab } from "@/tabs/navigation/use-open-tab";

const hasDirectory = (capabilities: ChatCapabilities) =>
  capabilities.canvases || capabilities.lists;

const whenQuiet = (queryClient: QueryClient, run: () => void) => {
  let cancel = whenIdle(function check() {
    if (queryClient.isFetching() === 0) {
      run();
      return;
    }
    cancel = whenIdle(check);
  });
  return () => cancel();
};

const useWarmCanvasDirectories = () => {
  const queryClient = useQueryClient();
  useEffect(
    () =>
      whenQuiet(queryClient, () => {
        queryClient
          .fetchQuery(workspacesQuery)
          .then((connections) =>
            Promise.all(
              connections.flatMap((connection) =>
                hasDirectory(connection.workspace.capabilities)
                  ? [
                      queryClient.prefetchQuery(
                        canvasDirectoryQuery(connection.workspace.id)
                      ),
                    ]
                  : []
              )
            )
          )
          .catch(() => undefined);
      }),
    [queryClient]
  );
};

export function useChatPlacesSource() {
  useWarmCanvasDirectories();
  const wanted = useCommandMenuWanted();
  const open = useOpenTab();
  const navigate = useNavigate();
  const connections =
    useQuery({ ...workspacesQuery, enabled: wanted }).data ?? NO_CONNECTIONS;
  const sidebars = useQueries({
    queries: connections.map((connection) => ({
      ...sidebarQuery(connection.workspace.id),
      enabled: wanted,
    })),
    combine: dataOf,
  });
  const directories = useQueries({
    queries: connections.map((connection) => ({
      ...canvasDirectoryQuery(connection.workspace.id),
      enabled: wanted && hasDirectory(connection.workspace.capabilities),
    })),
    combine: dataOf,
  });
  const groups = useMemo(
    () =>
      wanted
        ? placeGroups({ connections, directories, navigate, open, sidebars })
        : NO_GROUPS,
    [connections, directories, navigate, open, sidebars, wanted]
  );
  useCommandSource({ app: "chat", scope: "global", build: () => groups });
}

const NO_CONNECTIONS: readonly WorkspaceConnection[] = [];
const NO_GROUPS: readonly CommandMenuGroup[] = [];

const dataOf = <Data>(results: readonly { readonly data: Data }[]) =>
  results.map((result) => result.data);

const placeGroups = ({
  connections,
  directories,
  navigate,
  open,
  sidebars,
}: {
  readonly connections: readonly WorkspaceConnection[];
  readonly directories: readonly (CanvasDirectory | undefined)[];
  readonly navigate: UseNavigateResult<string>;
  readonly open: ReturnType<typeof useOpenTab>;
  readonly sidebars: readonly (SidebarPage | undefined)[];
}): readonly CommandMenuGroup[] => [
  chatViewsGroup(
    (id) => {
      const view = chatCommandView(id);
      if (view !== null) {
        navigate({ to: "/w/chat", search: searchFor(view) }).catch(
          () => undefined
        );
      }
    },
    connections.some(({ workspace }) => workspace.provider === "local")
      ? "Chat"
      : "Slack"
  ),
  ...connections.flatMap((connection, index) => {
    const sidebar = sidebars[index];
    const directory = hasDirectory(connection.workspace.capabilities)
      ? directories[index]
      : undefined;
    const members = membersById(sidebar?.members ?? []);
    return [
      ...(sidebar === undefined
        ? []
        : [
            conversationGroup({
              me: connection.account.memberId,
              members,
              open,
              orgs: orgsById(sidebar.orgs),
              rows: sidebar.rows,
            }),
          ]),
      ...(directory === undefined
        ? []
        : canvasGroups({
            conversations: new Map(
              (sidebar?.rows ?? []).map((row) => [
                row.conversation.id,
                row.conversation,
              ])
            ),
            directory,
            open: (search) => navigate({ to: "/w/chat", search }),
            titleOf: (conversation) => conversationTitle(conversation, members),
            workspaceId: connection.workspace.id,
          })),
    ];
  }),
];
