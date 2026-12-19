import type { SidebarRow } from "@avazal/schema/chat/api/read";
import type { WorkspaceConnection } from "@avazal/schema/chat/api/workspaces";

export type RowSync = "ready" | "waiting" | "active";

export type WorkspaceState =
  | "connecting"
  | "syncing"
  | "importing"
  | "disconnected"
  | "live";

export const workspaceState = (
  connection: WorkspaceConnection
): WorkspaceState => {
  if (
    connection.workspace.status === "disconnected" ||
    connection.account.status !== "active"
  ) {
    return "disconnected";
  }
  if (connection.workspace.status === "connecting") {
    return "connecting";
  }
  const { sync } = connection;
  if (sync === null) {
    return "live";
  }
  if (sync.backfilled < sync.conversations) {
    return "syncing";
  }
  return sync.complete < sync.conversations ? "importing" : "live";
};

export const isSyncing = (connection: WorkspaceConnection) => {
  const state = workspaceState(connection);
  return state === "connecting" || state === "syncing";
};

export const isImporting = (connection: WorkspaceConnection) =>
  workspaceState(connection) === "importing";

export interface SyncCount {
  readonly done: number;
  readonly total: number;
}

export const historyCount = (connection: WorkspaceConnection): SyncCount => ({
  done: connection.sync?.complete ?? 0,
  total: connection.sync?.conversations ?? 0,
});

export const recentCount = (
  connection: WorkspaceConnection,
  rows: readonly SidebarRow[]
): SyncCount =>
  connection.sync !== null && connection.sync.conversations > 0
    ? {
        done: connection.sync.backfilled,
        total: connection.sync.conversations,
      }
    : {
        done: rows.filter((row) => !isUnsynced(row)).length,
        total: rows.length,
      };

export const percentOf = ({ done, total }: SyncCount) =>
  total === 0 ? 0 : Math.round((done / total) * 100);

export const selectConnection = (
  connections: readonly WorkspaceConnection[],
  workspaceId: string | undefined
): WorkspaceConnection | null =>
  connections.find((connection) => connection.workspace.id === workspaceId) ??
  connections.find((connection) => connection.workspace.provider === "local") ??
  connections[0] ??
  null;

export const isUnsynced = (row: SidebarRow) =>
  row.conversation.latestMessageAt === null;

export const syncPercent = (
  connection: WorkspaceConnection,
  rows: readonly SidebarRow[]
) => percentOf(recentCount(connection, rows));
