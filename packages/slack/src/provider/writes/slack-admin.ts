import type {
  ChatProviderError,
  ChatWriteError,
} from "@avazal/chat/domain/errors";
import type { ChatSession } from "@avazal/chat/ports/chat-provider";
import type {
  ChangePage,
  ChannelPage,
  ConversationLifecycle,
  ConversationPatch,
  ProfilePatch,
} from "@avazal/chat/ports/chat-provider-types";
import { ExternalId } from "@avazal/schema/chat/ids";
import type { ProviderNotVisible } from "@avazal/schema/providers/errors";
import { Chunk, Effect, Option, Stream } from "effect";
import {
  conversationChanges,
  membershipSet,
} from "../../mapping/conversations/conversation";
import { toId } from "../../mapping/ids";
import { teamIconUrl } from "../../mapping/team";
import {
  ConversationInfo,
  ConversationMembers,
  ConversationsList,
  TeamInfo,
  Usergroups,
} from "../../schemas/responses";
import { cursorPages } from "../../transport/cursor-pages";
import { nextCursor } from "../../transport/cursor-stream";
import type { SlackMethod } from "../../transport/tiers";
import type { Params, SessionCall } from "../../transport/wire";
import { makeUsergroupWrites } from "./slack-usergroups";

export interface AdminDeps {
  readonly conversationInfo: (
    conversationId: ExternalId
  ) => Effect.Effect<ChangePage, ChatProviderError | ProviderNotVisible>;
  readonly lookup: SessionCall<ChatProviderError | ProviderNotVisible>;
  readonly now: Effect.Effect<Date>;
  readonly read: SessionCall<ChatProviderError>;
  readonly self: Effect.Effect<ExternalId, ChatProviderError>;
  readonly write: SessionCall<ChatWriteError>;
  readonly writeVoid: (
    method: SlackMethod,
    params: Params,
    settled?: ReadonlySet<string>
  ) => Effect.Effect<void, ChatWriteError>;
}

type AdminMethods = Pick<
  ChatSession,
  | "conversationMembers"
  | "createConversation"
  | "invite"
  | "kick"
  | "lifecycle"
  | "listChannels"
  | "listUsergroups"
  | "mutateUsergroup"
  | "setProfile"
  | "teamInfo"
  | "updateConversation"
>;

const CHANNEL_TYPES = "public_channel,private_channel";
const PAGE_SIZE = 200;
const MEMBER_PAGE = 1000;

const ALREADY_IN: ReadonlySet<string> = new Set(["already_in_channel"]);
const NOT_IN: ReadonlySet<string> = new Set(["not_in_channel"]);
const ALREADY_ARCHIVED: ReadonlySet<string> = new Set(["already_archived"]);
const NOT_ARCHIVED: ReadonlySet<string> = new Set(["not_archived"]);

const LIFECYCLE_METHODS: Readonly<
  Record<
    ConversationLifecycle,
    { readonly method: SlackMethod; readonly settled: ReadonlySet<string> }
  >
> = {
  join: { method: "conversations.join", settled: ALREADY_IN },
  leave: { method: "conversations.leave", settled: NOT_IN },
  archive: { method: "conversations.archive", settled: ALREADY_ARCHIVED },
  unarchive: { method: "conversations.unarchive", settled: NOT_ARCHIVED },
  close: { method: "conversations.close", settled: new Set() },
};

const profileJson = (patch: ProfilePatch) =>
  JSON.stringify({
    ...(patch.name === undefined ? {} : { real_name: patch.name }),
    ...(patch.displayName === undefined
      ? {}
      : { display_name: patch.displayName }),
    ...(patch.title === undefined ? {} : { title: patch.title }),
    ...(patch.pronouns === undefined ? {} : { pronouns: patch.pronouns }),
  });

export const makeAdmin = (deps: AdminDeps): AdminMethods => {
  const { lookup, read, write, writeVoid, conversationInfo, now, self } = deps;

  const memberIds = (conversationId: ExternalId) =>
    cursorPages((cursor) =>
      Effect.map(
        lookup(
          "conversations.members",
          { channel: conversationId, limit: MEMBER_PAGE, cursor },
          ConversationMembers
        ),
        ({ result }) => result
      )
    ).pipe(
      Stream.mapConcat((page) => page.members.flatMap((id) => toId(id) ?? [])),
      Stream.runCollect,
      Effect.map(Chunk.toReadonlyArray)
    );

  const membership = (
    conversationId: ExternalId,
    state: "joined" | "left",
    closed?: boolean
  ) =>
    Effect.gen(function* () {
      const at = yield* now;
      const memberId = yield* self;
      return [membershipSet(conversationId, memberId, state, at, closed)];
    });

  return {
    mutateUsergroup: makeUsergroupWrites(deps),
    listChannels: (cursor) =>
      Effect.gen(function* () {
        const { result, self } = yield* read(
          "conversations.list",
          {
            types: CHANNEL_TYPES,
            exclude_archived: false,
            limit: PAGE_SIZE,
            cursor: Option.getOrUndefined(cursor),
          },
          ConversationsList
        );
        const at = yield* now;
        return {
          changes: result.channels.flatMap((channel) =>
            conversationChanges(channel, self, at)
          ),
          next: nextCursor(result),
          memberCounts: new Map(
            result.channels.map(
              (channel) => [channel.id, channel.num_members ?? 0] as const
            )
          ),
        } satisfies ChannelPage;
      }),
    createConversation: (request) =>
      Effect.gen(function* () {
        const { result, self } = yield* write(
          "conversations.create",
          { name: request.name, is_private: request.private },
          ConversationInfo
        );
        const id = ExternalId.make(result.channel.id);
        if (request.purpose !== undefined && request.purpose !== "") {
          yield* writeVoid("conversations.setPurpose", {
            channel: id,
            purpose: request.purpose,
          });
        }
        const info = yield* conversationInfo(id);
        return info.changes.length > 0
          ? info
          : {
              changes: conversationChanges(
                { ...result.channel, is_member: true },
                self,
                yield* now
              ),
              next: Option.none(),
            };
      }),
    updateConversation: (conversationId, patch: ConversationPatch) =>
      Effect.gen(function* () {
        if (patch.name !== undefined) {
          yield* writeVoid("conversations.rename", {
            channel: conversationId,
            name: patch.name,
          });
        }
        if (patch.topic !== undefined) {
          yield* writeVoid("conversations.setTopic", {
            channel: conversationId,
            topic: patch.topic,
          });
        }
        if (patch.purpose !== undefined) {
          yield* writeVoid("conversations.setPurpose", {
            channel: conversationId,
            purpose: patch.purpose,
          });
        }
        return yield* conversationInfo(conversationId);
      }),
    lifecycle: (conversationId, action) =>
      Effect.gen(function* () {
        const { method, settled } = LIFECYCLE_METHODS[action];
        yield* writeVoid(method, { channel: conversationId }, settled);
        switch (action) {
          case "leave":
            return yield* membership(conversationId, "left");
          case "close":
            return yield* membership(conversationId, "joined", true);
          default:
            return (yield* conversationInfo(conversationId)).changes;
        }
      }),
    conversationMembers: (conversationId) =>
      Effect.map(memberIds(conversationId), (ids) => ({
        changes: [
          { _tag: "ConversationMembersSet", conversationId, memberIds: ids },
        ],
        next: Option.none(),
      })),
    invite: (conversationId, ids) =>
      writeVoid(
        "conversations.invite",
        { channel: conversationId, users: ids.join(",") },
        ALREADY_IN
      ).pipe(Effect.as([])),
    kick: (conversationId, memberId) =>
      writeVoid(
        "conversations.kick",
        { channel: conversationId, user: memberId },
        NOT_IN
      ).pipe(Effect.as([])),
    listUsergroups: () =>
      Effect.map(
        read(
          "usergroups.list",
          { include_users: true, include_disabled: true },
          Usergroups
        ),
        ({ result }) => ({
          changes: [
            {
              _tag: "UsergroupsSet",
              usergroups: result.usergroups.flatMap((group) => {
                const externalId = toId(group.id);
                return externalId === null
                  ? []
                  : [
                      {
                        externalId,
                        disabled: (group.date_delete ?? 0) !== 0,
                        handle: group.handle,
                        name: group.name === "" ? group.handle : group.name,
                        description:
                          group.description === undefined ||
                          group.description === ""
                            ? null
                            : group.description,
                        memberIds: group.users.flatMap(
                          (user) => toId(user) ?? []
                        ),
                      },
                    ];
              }),
            },
          ],
          next: Option.none(),
        })
      ),
    setProfile: (patch) =>
      writeVoid("users.profile.set", { profile: profileJson(patch) }),
    teamInfo: (teamId) =>
      Effect.map(
        read("team.info", { team: teamId }, TeamInfo),
        ({ result }) => ({
          changes: [
            {
              _tag: "OrgUpserted",
              org: {
                externalId: ExternalId.make(result.team.id),
                name: result.team.name,
                domain: result.team.domain ?? null,
                iconUrl: teamIconUrl(result.team.icon),
                isHome: false,
              },
            },
          ],
          next: Option.none(),
        })
      ),
  };
};
