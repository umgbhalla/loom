import {
  type SearchPlan,
  searchPlan,
  wantsProvider,
} from "@avazal/chat/domain/search/search-plan";
import type {
  SearchMatch,
  SearchMatches,
} from "@avazal/chat/ports/chat-provider-types";
import { ChatLookups } from "@avazal/chat/repositories/chat-lookups";
import { ChatDirectory } from "@avazal/chat/repositories/members/chat-directory";
import type {
  MessageHit,
  ProviderSearchState,
  RemoteMessagePage,
  RemoteMessageParams,
  SearchPage,
  SearchParams,
} from "@avazal/schema/chat/api/search";
import {
  type ConversationId,
  type ExternalId,
  toExternalId,
} from "@avazal/schema/chat/ids";
import type { ChatMessage } from "@avazal/schema/chat/messages/message";
import type { Session } from "@avazal/schema/principal";
import { Context, Effect, Either, Layer, Option } from "effect";
import { providerMessageRead } from "./search/provider-message-read";
import { providerMessageSearch } from "./search/provider-message-search";
import {
  WriteContext,
  WriteNotFound,
  type Writer,
} from "./writes/write-context";

export interface ChatSearchShape {
  readonly remoteMessage: (
    session: Session,
    params: RemoteMessageParams
  ) => Effect.Effect<RemoteMessagePage, WriteNotFound>;
  readonly search: (
    session: Session,
    params: SearchParams
  ) => Effect.Effect<SearchPage, WriteNotFound>;
}

export class ChatSearch extends Context.Tag("@avazal/chat-sync/ChatSearch")<
  ChatSearch,
  ChatSearchShape
>() {}

interface ProviderAnswer {
  readonly hits: readonly MessageHit[];
  readonly state: ProviderSearchState;
  readonly total: number;
}

const unanswered = (state: ProviderSearchState): ProviderAnswer => ({
  state,
  hits: [],
  total: 0,
});

const skipped = (state: ProviderSearchState, reason: string) =>
  Effect.logWarning("chat provider search unavailable").pipe(
    Effect.annotateLogs({ state, reason }),
    Effect.as(Either.left(state))
  );

const DIRECT_KINDS: ReadonlySet<string> = new Set(["dm", "group", "self"]);
const PROVIDER_PAGE = 100;

const providerCount = (plan: SearchPlan) => Math.min(plan.limit, PROVIDER_PAGE);

const providerHasMore = (plan: SearchPlan, answer: ProviderAnswer) =>
  providerCount(plan) < PROVIDER_PAGE && answer.total > providerCount(plan);

const keyOf = (conversationId: string, messageId: string) =>
  `${conversationId}:${messageId}`;

const matchMessage = (
  match: SearchMatch,
  conversationId: ConversationId
): ChatMessage => ({
  conversationId,
  id: match.messageId,
  sentAt: match.sentAt,
  author:
    match.author ??
    (match.authorId === null
      ? { _tag: "Unknown" }
      : { _tag: "Member", memberId: match.authorId }),
  kind: "message",
  system: null,
  content: match.content,
  attachments: [],
  thread:
    match.threadRootId === null
      ? null
      : {
          rootId: match.threadRootId,
          replyCount: 0,
          replyMemberIds: [],
          latestReplyAt: null,
          broadcast: false,
          locked: false,
          following: false,
          rootPreview: null,
          replyApps: [],
        },
  editedAt: null,
  restricted: null,
  files: [],
  reactions: [],
  pinned: false,
  deletedAt: null,
});

export const ChatSearchLive = Layer.effect(
  ChatSearch,
  Effect.gen(function* () {
    const context = yield* WriteContext;
    const directory = yield* ChatDirectory;
    const lookups = yield* ChatLookups;

    const providerHits = (
      writer: Writer,
      plan: SearchPlan,
      conversationExternalId: ExternalId | null,
      seen: ReadonlySet<string>
    ) =>
      Effect.gen(function* () {
        const outcome = yield* writer
          .run((chat) =>
            chat
              .searchMessages({
                text: plan.text,
                conversationId: conversationExternalId,
                fromMemberId: plan.fromMemberId,
                after: plan.after,
                before: plan.before,
                has: plan.has,
                count: providerCount(plan),
              })
              .pipe(
                Effect.map(Either.right),
                Effect.catchTags({
                  RateLimited: () => skipped("busy", "rate limited"),
                  Transient: (error) => skipped("unavailable", error.reason),
                  ProviderUnavailable: () =>
                    skipped("unavailable", "provider unavailable"),
                })
              )
          )
          .pipe(
            Effect.catchTag("Rejected", (error) =>
              skipped("unavailable", error.reason)
            )
          );
        if (Either.isLeft(outcome)) {
          return unanswered(outcome.left);
        }
        return yield* resolveMatches(writer, outcome.right, seen);
      });

    const resolveMatches = (
      writer: Writer,
      found: SearchMatches,
      seen: ReadonlySet<string>
    ) =>
      Effect.gen(function* () {
        const matches = found.matches;
        const ids = yield* lookups.conversationIds(
          writer.viewer.accountId,
          matches.map((match) => match.conversationId)
        );
        const hits = yield* Effect.forEach(matches, (match) => {
          const conversationId = ids.get(match.conversationId);
          if (
            conversationId === undefined ||
            seen.has(keyOf(conversationId, match.messageId))
          ) {
            return Effect.succeed(Option.none<MessageHit>());
          }
          return Effect.map(
            lookups.message(
              writer.viewer.accountId,
              conversationId,
              match.messageId
            ),
            (stored) =>
              Option.some<MessageHit>({
                message: Option.getOrElse(stored, () =>
                  matchMessage(match, conversationId)
                ),
                source: "provider",
              })
          );
        });
        const answer: ProviderAnswer = {
          state: "searched",
          hits: hits.flatMap(Option.toArray),
          total: found.total,
        };
        return answer;
      });

    const search: ChatSearchShape["search"] = (session, params) =>
      Effect.gen(function* () {
        const writer = yield* context.inWorkspace(session, params.workspaceId);
        const native = writer.provider.provider === "local";
        if (params.provider === "always" && !native) {
          const scoped =
            params.in === undefined
              ? null
              : yield* lookups
                  .conversationViewer(session, params.in)
                  .pipe(
                    Effect.flatMap((viewer) =>
                      Option.isSome(viewer) &&
                      viewer.value.workspace.id === params.workspaceId
                        ? Effect.succeed(
                            toExternalId(viewer.value.conversation.externalId)
                          )
                        : Effect.fail(new WriteNotFound())
                    )
                  );
          return yield* providerMessageSearch(writer, params, scoped);
        }
        const plan = searchPlan(params);
        const local = yield* directory.search(writer.viewer, plan);
        const scoped = local.messages.map(
          (message): MessageHit => ({ message, source: "local" })
        );
        if (
          native ||
          params.provider === "never" ||
          !wantsProvider(params.type, plan, scoped.length)
        ) {
          return {
            ...local,
            messages: scoped,
            provider: "unused",
          } satisfies SearchPage;
        }
        const conversationExternalId =
          plan.conversationId === null
            ? null
            : yield* lookups
                .conversationViewer(session, plan.conversationId)
                .pipe(
                  Effect.map(
                    Option.match({
                      onNone: () => null,
                      onSome: (viewer) =>
                        toExternalId(viewer.conversation.externalId),
                    })
                  )
                );
        const seen = new Set(
          scoped.map((hit) => keyOf(hit.message.conversationId, hit.message.id))
        );
        const fallback = yield* providerHits(
          writer,
          plan,
          conversationExternalId,
          seen
        );
        const related = yield* directory.hydrate(
          writer.viewer,
          [
            ...local.conversations.map((conversation) => conversation.id),
            ...fallback.hits.map((hit) => hit.message.conversationId),
          ],
          [...local.messages, ...fallback.hits.map((hit) => hit.message)]
        );
        const kinds = new Map(
          related.conversations.map(
            (conversation) => [conversation.id, conversation.kind] as const
          )
        );
        const extra = fallback.hits
          .filter(
            (hit) =>
              plan.scope === "all" ||
              DIRECT_KINDS.has(kinds.get(hit.message.conversationId) ?? "")
          )
          .slice(0, plan.limit - scoped.length);
        return {
          ...local,
          counts: {
            ...local.counts,
            messages: Math.max(
              local.counts.messages + extra.length,
              fallback.total
            ),
          },
          messages: [...scoped, ...extra],
          more: local.more || providerHasMore(plan, fallback),
          conversations: related.conversations,
          members: related.members,
          provider: fallback.state,
        } satisfies SearchPage;
      }).pipe(Effect.withSpan("ChatSearch.search"));

    return ChatSearch.of({
      search,
      remoteMessage: (session, params) =>
        Effect.flatMap(
          context.inWorkspace(session, params.workspaceId),
          (writer) => providerMessageRead(writer, params)
        ).pipe(Effect.withSpan("ChatSearch.remoteMessage")),
    });
  })
);
