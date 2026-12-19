import type { SealedTables } from "@avazal/crypto/sealing/sealed-tables";
import type { Database } from "@avazal/db/client";
import { chatAccount, chatMember, chatWorkspace } from "@avazal/db/schema";
import type { WorkspaceConnection } from "@avazal/schema/chat/api/workspaces";
import { toAccountId, toExternalId } from "@avazal/schema/chat/ids";
import type { ChatRole } from "@avazal/schema/chat/operations/operations";
import type { Session } from "@avazal/schema/principal";
import { and, eq } from "drizzle-orm";
import { Effect } from "effect";
import { operationsOf } from "../../domain/operation-availability";
import { workspaceFromRow } from "../db/rows";
import { ChatWorkspaces } from "../sealing/sealed-tables";
import { syncProgress } from "../sync-progress";

const roleOf = (member: {
  readonly isAdmin: boolean | null;
  readonly isGuest: boolean | null;
}): ChatRole => {
  if (member.isAdmin === true) {
    return "admin";
  }
  return member.isGuest === true ? "guest" : "member";
};

export const workspacesRead =
  (db: typeof Database.Service, sealed: typeof SealedTables.Service) =>
  (session: Session) =>
    Effect.gen(function* () {
      const rows = yield* Effect.promise(() =>
        db
          .select({
            account: chatAccount,
            workspace: chatWorkspace,
            isAdmin: chatMember.isAdmin,
            isGuest: chatMember.isGuest,
          })
          .from(chatAccount)
          .innerJoin(
            chatWorkspace,
            eq(chatWorkspace.id, chatAccount.workspaceId)
          )
          .leftJoin(
            chatMember,
            and(
              eq(chatMember.workspaceId, chatAccount.workspaceId),
              eq(chatMember.externalId, chatAccount.memberExternalId)
            )
          )
          .where(
            and(
              eq(chatAccount.userId, session.userId),
              eq(chatAccount.organizationId, session.organizationId)
            )
          )
      );
      if (rows.length === 0) {
        return [];
      }
      const opened = yield* sealed.open(
        ChatWorkspaces,
        rows.map((row) => ({
          ...row.workspace,
          account: row.account,
          role: roleOf(row),
        }))
      );
      const progress = yield* Effect.promise(() =>
        syncProgress(
          db,
          rows.map((row) => row.account.id)
        )
      );
      return opened
        .map(({ account, role, ...workspace }) => ({
          account,
          role,
          workspace: workspaceFromRow(workspace),
        }))
        .toSorted((left, right) =>
          left.workspace.name.localeCompare(right.workspace.name)
        )
        .map(
          (row): WorkspaceConnection => ({
            workspace: row.workspace,
            account: {
              id: toAccountId(row.account.id),
              workspaceId: row.workspace.id,
              memberId: toExternalId(row.account.memberExternalId),
              status: row.account.status,
              operations: operationsOf({
                provider: row.workspace.provider,
                status: row.account.status,
                scope: row.account.scope,
                role: row.role,
              }),
            },
            sync:
              row.workspace.provider === "local"
                ? null
                : (progress.get(row.account.id) ?? null),
          })
        );
    }).pipe(Effect.withSpan("ChatReads.workspaces"));
