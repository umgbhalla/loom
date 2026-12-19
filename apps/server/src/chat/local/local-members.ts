import type { MemberRef } from "@avazal/auth/membership/member-lifecycle";
import { ChatAccounts } from "@avazal/chat/repositories/accounts/chat-accounts";
import { ChatStore } from "@avazal/chat/repositories/chat-store";
import { Database } from "@avazal/db/client";
import {
  chatConversation,
  chatMembership,
  member,
  organization,
  user,
} from "@avazal/db/schema";
import { ExternalId } from "@avazal/schema/chat/ids";
import { isLocalUsernameEmail } from "@avazal/schema/local-username";
import { and, eq } from "drizzle-orm";
import { Effect } from "effect";
import { conversation, localNow, membership } from "./local-changes";

const GENERAL = ExternalId.make("general");

export const makeLocalMembers = Effect.gen(function* () {
  const db = yield* Database;
  const accounts = yield* ChatAccounts;
  const store = yield* ChatStore;

  return Effect.fn("LocalChat.provision")(function* (joining: MemberRef) {
    const [profile] = yield* Effect.promise(() =>
      db
        .select({
          name: user.name,
          email: user.email,
          image: user.image,
          role: member.role,
          workspaceName: organization.name,
        })
        .from(member)
        .innerJoin(user, eq(user.id, member.userId))
        .innerJoin(organization, eq(organization.id, member.organizationId))
        .where(
          and(
            eq(member.organizationId, joining.organizationId),
            eq(user.id, joining.userId)
          )
        )
    );
    if (profile === undefined) {
      return;
    }
    const workspaceId = yield* accounts.upsertWorkspace({
      organizationId: joining.organizationId,
      externalId: ExternalId.make(joining.organizationId),
      name: profile.workspaceName,
      provider: "local",
      domain: null,
      iconUrl: null,
      ownAppId: null,
      plan: null,
      status: "live",
    });
    const memberId = ExternalId.make(joining.userId);
    const accountId = yield* accounts.upsertAccount({
      ...joining,
      workspaceId,
      authAccountId: null,
      memberExternalId: memberId,
      scope: null,
    });
    const [general] = yield* Effect.promise(() =>
      db
        .select({ membership: chatMembership.accountId })
        .from(chatConversation)
        .leftJoin(
          chatMembership,
          and(
            eq(chatMembership.conversationId, chatConversation.id),
            eq(chatMembership.accountId, accountId)
          )
        )
        .where(
          and(
            eq(chatConversation.workspaceId, workspaceId),
            eq(chatConversation.externalId, GENERAL)
          )
        )
    );
    const at = yield* localNow;
    yield* store.apply(workspaceId, [
      {
        _tag: "MemberUpserted",
        member: {
          externalId: memberId,
          orgExternalId: null,
          kind: "person",
          name: profile.name,
          displayName: null,
          title: null,
          email: isLocalUsernameEmail(profile.email) ? null : profile.email,
          avatarUrl: profile.image,
          avatarImages: [],
          timeZone: null,
          pronouns: null,
          fields: [],
          status: null,
          deleted: false,
          guest: false,
          admin: profile.role === "admin" || profile.role === "owner",
        },
      },
      ...(general === undefined
        ? [
            {
              _tag: "ConversationUpserted" as const,
              conversation: conversation(
                GENERAL,
                "channel",
                "general",
                memberId,
                at
              ),
            },
          ]
        : []),
      ...(general?.membership == null
        ? membership(GENERAL, memberId, at, "joined")
        : []),
    ]);
  });
});
