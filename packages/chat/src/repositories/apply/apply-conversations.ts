import { isDeepStrictEqual } from "node:util";
import {
  chatConversation,
  chatConversationMember,
  chatMembership,
  chatThreadState,
  chatWorkspace,
} from "@avazal/db/schema";
import {
  ConversationId,
  toAccountId,
  toConversationId,
} from "@avazal/schema/chat/ids";
import { makeBrandedId } from "@avazal/schema/ids/make-id";
import {
  and,
  eq,
  inArray,
  isNotNull,
  isNull,
  ne,
  notInArray,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import type { ChatChangeOf } from "../../domain/changes";
import { joinedMembership } from "../members/membership";
import { ChatConversations } from "../sealing/sealed-tables";
import { type ApplyContext, accountsOf } from "./apply-context";
import {
  membershipKey,
  type StoredMembership,
  takeStored,
} from "./stored-rows";

const plain = (value: unknown) => JSON.parse(JSON.stringify(value) ?? "null");

const storedConversation = async (
  context: ApplyContext,
  conversationId: ConversationId
) => {
  const prefetched = takeStored(context.stored.conversations, conversationId);
  if (prefetched !== undefined) {
    return prefetched;
  }
  const [stored] = await context.tx
    .select()
    .from(chatConversation)
    .where(eq(chatConversation.id, conversationId));
  if (stored === undefined) {
    return;
  }
  const [opened] = await context.run(
    context.sealed.open(ChatConversations, [stored])
  );
  return opened;
};

export const upsertConversation = async (
  context: ApplyContext,
  change: ChatChangeOf<"ConversationUpserted">
) => {
  const fields = change.conversation;
  const known = context.conversations.get(fields.externalId);
  const current =
    known === undefined ? undefined : await storedConversation(context, known);
  const isGeneral = fields.isGeneral ?? current?.properties.isGeneral;
  const values = {
    workspaceId: context.workspaceId,
    externalId: fields.externalId,
    kind: fields.kind,
    name: fields.name,
    topic: fields.topic,
    purpose: fields.purpose,
    properties: {
      ...(isGeneral === undefined ? {} : { isGeneral }),
      postingRestricted: fields.postingRestricted,
      threadsRestricted: fields.threadsRestricted,
      tabs: fields.tabs,
      huddle: fields.huddle,
    },
    dmMemberExternalId: fields.dmMemberId,
    shared: fields.shared,
    isArchived: fields.archived,
    isReadOnly: fields.readOnly,
    ...(fields.createdBy === undefined ? {} : { createdBy: fields.createdBy }),
    ...(fields.createdAt === undefined
      ? {}
      : { remoteCreatedAt: fields.createdAt }),
  };
  if (
    current !== undefined &&
    (Object.keys(values) as (keyof typeof values)[]).every((key) =>
      isDeepStrictEqual(plain(current[key]), plain(values[key]))
    )
  ) {
    return;
  }
  const [columns] = await context.run(
    context.sealed.seal(ChatConversations, [
      { ...values, syncedAt: context.now },
    ])
  );
  if (columns === undefined) {
    return;
  }
  const [row] = await context.tx
    .insert(chatConversation)
    .values({
      id: await context.run(makeBrandedId(ConversationId, "chcv")),
      organizationId: context.organizationId,
      ...columns,
    })
    .onConflictDoUpdate({
      target: [chatConversation.workspaceId, chatConversation.externalId],
      set: columns,
    })
    .returning({ id: chatConversation.id });
  if (row === undefined) {
    return;
  }
  const conversationId = toConversationId(row.id);
  context.conversations.set(fields.externalId, conversationId);
  context.emit({ _tag: "conversation.changed", conversationId });
};

export const removeConversation = async (
  context: ApplyContext,
  change: ChatChangeOf<"ConversationRemoved">
) => {
  const conversationId = context.conversations.get(change.conversationId);
  if (conversationId === undefined) {
    return;
  }
  await context.tx
    .delete(chatConversation)
    .where(eq(chatConversation.id, conversationId));
  context.conversations.delete(change.conversationId);
  context.emit({ _tag: "conversation.removed", conversationId });
};

export const setConversationMembers = async (
  context: ApplyContext,
  change: ChatChangeOf<"ConversationMembersSet">
) => {
  const conversationId = context.conversations.get(change.conversationId);
  if (conversationId === undefined) {
    return;
  }
  const wanted = new Set<string>(change.memberIds);
  const current = new Set(
    (
      await context.tx
        .select({ memberId: chatConversationMember.memberExternalId })
        .from(chatConversationMember)
        .where(eq(chatConversationMember.conversationId, conversationId))
    ).map((row) => row.memberId)
  );
  const added = [...wanted].filter((memberId) => !current.has(memberId));
  const removed = [...current].filter((memberId) => !wanted.has(memberId));
  if (removed.length > 0) {
    await context.tx
      .delete(chatConversationMember)
      .where(
        and(
          eq(chatConversationMember.conversationId, conversationId),
          inArray(chatConversationMember.memberExternalId, removed)
        )
      );
  }
  if (added.length > 0) {
    await context.tx.insert(chatConversationMember).values(
      added.map((memberExternalId) => ({
        conversationId,
        memberExternalId,
        organizationId: context.organizationId,
        workspaceId: context.workspaceId,
      }))
    );
  }
  if (added.length > 0 || removed.length > 0) {
    context.emit({ _tag: "conversation.changed", conversationId });
  }
};

export const setConversationMember = async (
  context: ApplyContext,
  change: ChatChangeOf<"ConversationMemberSet">
) => {
  const conversationId = context.conversations.get(change.conversationId);
  if (conversationId === undefined) {
    return;
  }
  const changed = change.present
    ? await context.tx
        .insert(chatConversationMember)
        .values({
          conversationId,
          memberExternalId: change.memberId,
          organizationId: context.organizationId,
          workspaceId: context.workspaceId,
        })
        .onConflictDoNothing()
        .returning({ memberId: chatConversationMember.memberExternalId })
    : await context.tx
        .delete(chatConversationMember)
        .where(
          and(
            eq(chatConversationMember.conversationId, conversationId),
            eq(chatConversationMember.memberExternalId, change.memberId)
          )
        )
        .returning({ memberId: chatConversationMember.memberExternalId });
  if (changed.length > 0) {
    context.emit({ _tag: "conversation.changed", conversationId });
  }
};

const dropIfOrphaned = async (
  context: ApplyContext,
  conversationId: ConversationId
) => {
  const [active] = await context.tx
    .select({ accountId: chatMembership.accountId })
    .from(chatMembership)
    .where(
      and(
        eq(chatMembership.conversationId, conversationId),
        isNull(chatMembership.leftAt)
      )
    )
    .limit(1);
  if (active !== undefined) {
    return;
  }
  const [local] = await context.tx
    .select({ id: chatWorkspace.id })
    .from(chatWorkspace)
    .where(
      and(
        eq(chatWorkspace.id, context.workspaceId),
        eq(chatWorkspace.provider, "local")
      )
    );
  if (local !== undefined) {
    return;
  }
  context.stored.conversations.delete(conversationId);
  await context.tx
    .delete(chatConversation)
    .where(eq(chatConversation.id, conversationId));
  context.emit({ _tag: "conversation.removed", conversationId });
};

const flagsOf = (change: ChatChangeOf<"MembershipSet">) => ({
  ...(change.muted === undefined ? {} : { muted: change.muted }),
  ...(change.closed === undefined ? {} : { closed: change.closed }),
});

const isStale = (
  stored: StoredMembership,
  change: ChatChangeOf<"MembershipSet">
) =>
  stored.leftAt !== null ||
  stored.preview ||
  (change.muted !== undefined && stored.muted !== change.muted) ||
  (change.closed !== undefined && stored.closed !== change.closed);

const join = async (
  context: ApplyContext,
  conversationId: ConversationId,
  change: ChatChangeOf<"MembershipSet">
) => {
  const flags = flagsOf(change);
  const stale = or(
    isNotNull(chatMembership.leftAt),
    eq(chatMembership.preview, true),
    change.muted === undefined
      ? undefined
      : ne(chatMembership.muted, change.muted),
    change.closed === undefined
      ? undefined
      : ne(chatMembership.closed, change.closed)
  );
  for (const accountId of accountsOf(context, change.memberId)) {
    const stored = takeStored(
      context.stored.memberships,
      membershipKey(accountId, conversationId)
    );
    if (stored !== undefined && !isStale(stored, change)) {
      continue;
    }
    const changed = await context.tx
      .insert(chatMembership)
      .values({
        accountId,
        conversationId,
        organizationId: context.organizationId,
        leftAt: null,
        ...flags,
      })
      .onConflictDoUpdate({
        target: [chatMembership.accountId, chatMembership.conversationId],
        set: { leftAt: null, preview: false, ...flags },
        setWhere: stale,
      })
      .returning({ accountId: chatMembership.accountId });
    if (changed.length > 0) {
      context.emit({ _tag: "membership.changed", conversationId, accountId });
    }
  }
};

const leave = async (
  context: ApplyContext,
  conversationId: ConversationId,
  change: ChatChangeOf<"MembershipSet">
) => {
  const accountIds = accountsOf(context, change.memberId);
  if (accountIds.length === 0) {
    return;
  }
  for (const accountId of accountIds) {
    context.stored.memberships.delete(membershipKey(accountId, conversationId));
  }
  const left = await context.tx
    .update(chatMembership)
    .set({ leftAt: change.at, ...flagsOf(change) })
    .where(
      and(
        eq(chatMembership.conversationId, conversationId),
        inArray(chatMembership.accountId, [...accountIds]),
        joinedMembership
      )
    )
    .returning({ accountId: chatMembership.accountId });
  for (const { accountId } of left) {
    context.emit({
      _tag: "membership.changed",
      conversationId,
      accountId: toAccountId(accountId),
    });
  }
  if (left.length > 0) {
    await dropIfOrphaned(context, conversationId);
  }
};

export const setMembership = async (
  context: ApplyContext,
  change: ChatChangeOf<"MembershipSet">
) => {
  const conversationId = context.conversations.get(change.conversationId);
  if (conversationId === undefined) {
    return;
  }
  await (change.state === "joined" ? join : leave)(
    context,
    conversationId,
    change
  );
};

export const setMuted = async (
  context: ApplyContext,
  change: ChatChangeOf<"MutedSet">
) => {
  const accountIds = accountsOf(context, change.memberId);
  if (accountIds.length === 0) {
    return;
  }
  const muted = change.conversationIds.flatMap(
    (externalId) => context.conversations.get(externalId) ?? []
  );
  const flip = (value: boolean, which: SQL | undefined) =>
    context.tx
      .update(chatMembership)
      .set({ muted: value })
      .where(
        and(
          inArray(chatMembership.accountId, [...accountIds]),
          eq(chatMembership.muted, !value),
          which
        )
      )
      .returning({
        conversationId: chatMembership.conversationId,
        accountId: chatMembership.accountId,
      });
  const changed = [
    ...(muted.length === 0
      ? []
      : await flip(true, inArray(chatMembership.conversationId, muted))),
    ...(await flip(
      false,
      muted.length === 0
        ? undefined
        : notInArray(chatMembership.conversationId, muted)
    )),
  ];
  for (const row of changed) {
    context.emit({
      _tag: "membership.changed",
      conversationId: toConversationId(row.conversationId),
      accountId: toAccountId(row.accountId),
    });
  }
};

export const setReadCursor = async (
  context: ApplyContext,
  change: ChatChangeOf<"ReadCursorSet">
) => {
  const conversationId = context.conversations.get(change.conversationId);
  if (conversationId === undefined) {
    return;
  }
  for (const accountId of accountsOf(context, change.memberId)) {
    const forward = change.rewind
      ? undefined
      : or(
          isNull(chatMembership.lastReadAt),
          sql`(${chatMembership.lastReadAt}, coalesce(${chatMembership.lastReadMessageId}, '')) <
            (${change.at.toISOString()}::timestamptz, ${change.messageId})`
        );
    const moved = await context.tx
      .update(chatMembership)
      .set({ lastReadMessageId: change.messageId, lastReadAt: change.at })
      .where(
        and(
          eq(chatMembership.accountId, accountId),
          eq(chatMembership.conversationId, conversationId),
          forward
        )
      )
      .returning({ accountId: chatMembership.accountId });
    if (moved.length > 0) {
      context.emit({ _tag: "read.changed", conversationId, accountId });
    }
  }
};

export const setThreadState = async (
  context: ApplyContext,
  change: ChatChangeOf<"ThreadStateSet">
) => {
  const conversationId = context.conversations.get(change.conversationId);
  if (conversationId === undefined) {
    return;
  }
  const moves = change.rewind
    ? sql`excluded.last_read_at is not null`
    : sql`(excluded.last_read_at, excluded.last_read_message_id) >
      (coalesce(${chatThreadState.lastReadAt}, '-infinity'::timestamptz),
       coalesce(${chatThreadState.lastReadMessageId}, ''))`;
  const readOnly = change.following === undefined;
  const next = {
    following: readOnly ? chatThreadState.following : sql`excluded.following`,
    lastReadMessageId: sql`case when ${moves} then excluded.last_read_message_id else ${chatThreadState.lastReadMessageId} end`,
    lastReadAt: sql`case when ${moves} then excluded.last_read_at else ${chatThreadState.lastReadAt} end`,
    source: readOnly ? chatThreadState.source : sql`excluded.source`,
  };
  let changed = false;
  for (const accountId of accountsOf(context, change.memberId)) {
    const written = await context.tx
      .insert(chatThreadState)
      .values({
        accountId,
        conversationId,
        rootMessageId: change.rootId,
        organizationId: context.organizationId,
        following: change.following ?? false,
        lastReadMessageId: change.lastRead?.messageId ?? null,
        lastReadAt: change.lastRead?.at ?? null,
        source: readOnly ? "avazal" : change.source,
      })
      .onConflictDoUpdate({
        target: [
          chatThreadState.accountId,
          chatThreadState.conversationId,
          chatThreadState.rootMessageId,
        ],
        set: next,
        setWhere: sql`(${chatThreadState.following}, ${chatThreadState.lastReadMessageId}, ${chatThreadState.lastReadAt}, ${chatThreadState.source}) is distinct from (${next.following}, ${next.lastReadMessageId}, ${next.lastReadAt}, ${next.source})`,
      })
      .returning({ accountId: chatThreadState.accountId });
    changed ||= written.length > 0;
  }
  if (changed) {
    context.emit({
      _tag: "thread.changed",
      conversationId,
      rootId: change.rootId,
    });
  }
};
