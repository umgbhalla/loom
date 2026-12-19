import type {
  ChatAccountStatus,
  ConversationKind,
} from "@avazal/schema/chat/chat";
import type { ChatProviderId } from "@avazal/schema/chat/ids";
import {
  ChatOperations,
  type ChatRole,
  type OperationAvailability,
} from "@avazal/schema/chat/operations/operations";
import { scopeSet } from "@avazal/schema/providers/oauth-scope";
import { Schema } from "effect";

const decodeOperations = Schema.decodeUnknownSync(ChatOperations);

const unavailable: OperationAvailability = { _tag: "Unsupported" };
const sessionRequired: OperationAvailability = { _tag: "SessionRequired" };

const adminOnly = (role: ChatRole, reason: string): OperationAvailability =>
  role === "admin" ? unavailable : { _tag: "Forbidden", reason };

const oauth = (
  scopes: ReadonlySet<string>,
  required: readonly string[]
): OperationAvailability => {
  const missing = required.filter((scope) => !scopes.has(scope));
  return missing.length === 0
    ? { _tag: "Available", transport: "oauth" }
    : { _tag: "MissingScope", scopes: missing };
};

export const operationsOf = (account: {
  readonly provider: ChatProviderId;
  readonly status: ChatAccountStatus;
  readonly scope: string | null;
  readonly inviteKind?: ConversationKind;
  readonly role?: ChatRole;
}): ChatOperations => {
  const role = account.role ?? "member";
  const scopes = scopeSet(account.scope);
  const base: ChatOperations = {
    profilePhoto: unavailable,
    usergroups: unavailable,
    invite: unavailable,
    connect: unavailable,
    featuredWorkflows: unavailable,
    schedule: unavailable,
    preferences: unavailable,
    threads: unavailable,
    savedItems: unavailable,
    drafts: unavailable,
    appAction: unavailable,
    makePrivate: unavailable,
    channelAutomations: unavailable,
    postingPermissions: unavailable,
    deleteChannel: unavailable,
  };
  if (account.provider === "sandbox") {
    return {
      ...base,
      invite: { _tag: "Available", transport: "local" },
      schedule: { _tag: "Available", transport: "local" },
      appAction: { _tag: "Available", transport: "local" },
    };
  }
  if (account.provider === "local") {
    return {
      ...base,
      invite:
        account.status === "active" &&
        (account.inviteKind === undefined ||
          account.inviteKind === "channel" ||
          account.inviteKind === "private")
          ? { _tag: "Available", transport: "local" }
          : unavailable,
    };
  }
  if (account.provider !== "slack") {
    return base;
  }
  if (account.status !== "active" || account.scope === null) {
    return decodeOperations(
      Object.fromEntries(
        Object.keys(base).map((operation) => [
          operation,
          { _tag: "Unavailable", reason: "Reconnect Slack to check access" },
        ])
      )
    );
  }
  return {
    ...base,
    invite: inviteAvailability(scopes, account.inviteKind),
    profilePhoto: oauth(scopes, ["users.profile:write"]),
    schedule: oauth(scopes, ["chat:write"]),
    usergroups: oauth(scopes, ["usergroups:read", "usergroups:write"]),
    preferences: sessionRequired,
    threads: sessionRequired,
    savedItems: sessionRequired,
    drafts: sessionRequired,
    channelAutomations: sessionRequired,
    makePrivate:
      role === "guest"
        ? { _tag: "Forbidden", reason: "Guests can't make channels private" }
        : sessionRequired,
    postingPermissions: adminOnly(role, "Only admins can change this"),
    deleteChannel: adminOnly(role, "Only admins can delete channels"),
  };
};

const inviteAvailability = (
  scopes: ReadonlySet<string>,
  kind?: ConversationKind
): OperationAvailability => {
  if (kind === "dm" || kind === "self" || kind === "group") {
    return { _tag: "Unsupported" };
  }
  const required =
    kind === "private"
      ? ["groups:write", "groups:write.invites"]
      : ["channels:write", "channels:write.invites"];
  const alternatives =
    kind === undefined
      ? [...required, "groups:write", "groups:write.invites"]
      : required;
  return alternatives.some((scope) => scopes.has(scope))
    ? { _tag: "Available", transport: "oauth" }
    : {
        _tag: "MissingScope",
        scopes: [kind === "private" ? "groups:write" : "channels:write"],
      };
};
