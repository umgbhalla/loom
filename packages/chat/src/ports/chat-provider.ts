import type { PostingPlan } from "@avazal/schema/agents/identity-posting";
import type { SlackOAuthCheck } from "@avazal/schema/api/chat/slack-column-checks";
import type { RemoteMessageParams } from "@avazal/schema/chat/api/search";
import type {
  ConnectCommand,
  ConnectInvites,
  ConnectResult,
} from "@avazal/schema/chat/connections/connect";
import type {
  FeaturedWorkflow,
  FeaturedWorkflowCommand,
} from "@avazal/schema/chat/featured-workflows";
import type {
  ChatProviderId,
  ChatWorkspaceId,
  ExternalId,
} from "@avazal/schema/chat/ids";
import type { RichText } from "@avazal/schema/chat/messages/rich-text";
import type { ProfilePhotoRequest } from "@avazal/schema/chat/profile-photo";
import type {
  Bookmark,
  BookmarkPatch,
  BookmarkRequest,
  SurfaceCreate,
} from "@avazal/schema/chat/surfaces";
import type {
  UsergroupCommand,
  UsergroupWriteResult,
} from "@avazal/schema/chat/usergroups";
import type { CanvasComments } from "@avazal/schema/documents/canvas-comments";
import type { ProviderNotVisible } from "@avazal/schema/providers/errors";
import type {
  ProviderLink,
  ProviderTarget,
} from "@avazal/schema/providers/link";
import type { TaskCommentThread } from "@avazal/schema/tasks/comments";
import type {
  Task,
  TaskCreate,
  TaskField,
  TaskFilesAttach,
  TaskValueUpdate,
} from "@avazal/schema/tasks/tasks";
import { Context, Effect, type Option, type Redacted } from "effect";
import type { ChatChange, FileSource } from "../domain/changes";
import {
  type ChatProviderError,
  type ChatWriteError,
  type InvalidSignature,
  ProviderUnavailable,
} from "../domain/errors";
import type {
  AppActionRequest,
  CanvasContent,
  ChangePage,
  ChannelPage,
  ConnectCredentials,
  ConnectionIdentity,
  ConversationLifecycle,
  ConversationPatch,
  CreateConversationRequest,
  DecodedDelivery,
  FileBody,
  FileVariant,
  HistoryRequest,
  ImportedHistory,
  IngestRequest,
  MemberStatusRequest,
  ProfilePatch,
  ProviderSearchQuery,
  RecentPage,
  RecentRequest,
  ScheduledSend,
  ScheduleRequest,
  SearchMatch,
  SearchMatches,
  SendRequest,
  SentMessage,
  TaskContent,
  TaskThread,
  UploadRequest,
  UploadTarget,
  UploadTargetRequest,
  WorkspaceDescription,
} from "./chat-provider-types";

type Read<A> = Effect.Effect<A, ChatProviderError>;

type Lookup<A> = Effect.Effect<A, ChatProviderError | ProviderNotVisible>;

type Write<A> = Effect.Effect<A, ChatWriteError>;

export interface ChatSession {
  readonly addBookmark: (
    conversationId: ExternalId,
    request: BookmarkRequest
  ) => Write<Bookmark>;
  readonly attachTaskFiles?: (
    fileId: ExternalId,
    itemId: ExternalId,
    attach: TaskFilesAttach
  ) => Write<Task>;
  readonly bookmarks: (
    conversationId: ExternalId
  ) => Write<readonly Bookmark[]>;
  readonly canvas: (fileId: ExternalId) => Write<CanvasContent>;
  readonly canvasComments?: (fileId: ExternalId) => Write<CanvasComments>;
  readonly commentOnTask?: (
    thread: TaskThread,
    content: RichText,
    clientMessageId?: string
  ) => Write<SentMessage>;
  readonly conversationInfo: (conversationId: ExternalId) => Lookup<ChangePage>;
  readonly conversationMembers: (
    conversationId: ExternalId
  ) => Lookup<ChangePage>;
  readonly createConversation: (
    request: CreateConversationRequest
  ) => Write<ChangePage>;
  readonly createSurface: (
    conversationId: ExternalId,
    request: SurfaceCreate
  ) => Write<ExternalId>;
  readonly createTask: (fileId: ExternalId, create: TaskCreate) => Write<Task>;
  readonly deleteTask: (fileId: ExternalId, itemId: ExternalId) => Write<void>;
  readonly edit: (
    conversationId: ExternalId,
    messageId: ExternalId,
    content: RichText
  ) => Write<readonly ChatChange[]>;
  readonly editBookmark: (
    conversationId: ExternalId,
    bookmarkId: ExternalId,
    patch: BookmarkPatch
  ) => Write<Bookmark>;
  readonly ephemeral?: (
    conversationId: ExternalId,
    memberId: ExternalId,
    content: RichText,
    threadRootId?: ExternalId
  ) => Write<void>;
  readonly featuredWorkflows?: (
    conversationId: ExternalId
  ) => Write<readonly FeaturedWorkflow[]>;
  readonly fileInfo: (fileId: ExternalId) => Lookup<ChangePage>;
  readonly fileStream: (
    fileId: ExternalId,
    variant: FileVariant,
    options: {
      readonly mimeType?: string;
      readonly range?: string;
      readonly source?: FileSource;
    }
  ) => Write<FileBody>;
  readonly hasObservedEmoji?: (
    conversationId: ExternalId,
    messageId: ExternalId,
    name: string,
    url: string
  ) => Lookup<boolean>;
  readonly history: (
    conversationId: ExternalId,
    request: HistoryRequest
  ) => Lookup<ChangePage>;
  readonly invite: (
    conversationId: ExternalId,
    memberIds: readonly ExternalId[]
  ) => Write<readonly ChatChange[]>;
  readonly kick: (
    conversationId: ExternalId,
    memberId: ExternalId
  ) => Write<readonly ChatChange[]>;
  readonly lifecycle: (
    conversationId: ExternalId,
    action: ConversationLifecycle
  ) => Write<readonly ChatChange[]>;
  readonly listChannels: (cursor: Option.Option<string>) => Read<ChannelPage>;
  readonly listConversations: (
    cursor: Option.Option<string>
  ) => Read<ChangePage>;
  readonly listEmoji: () => Read<ChangePage>;
  readonly listMembers: (cursor: Option.Option<string>) => Read<ChangePage>;
  readonly listUsergroups: () => Read<ChangePage>;
  readonly lookupMessage?: (
    request: RemoteMessageParams
  ) => Read<SearchMatch | null>;
  readonly markRead: (
    conversationId: ExternalId,
    messageId: ExternalId
  ) => Write<void>;
  readonly memberInfo: (memberId: ExternalId) => Read<ChangePage>;
  readonly mutateFeaturedWorkflows?: (
    conversationId: ExternalId,
    command: FeaturedWorkflowCommand
  ) => Write<void>;
  readonly mutateUsergroup?: (
    command: UsergroupCommand
  ) => Write<UsergroupWriteResult>;
  readonly openDm: (memberIds: readonly ExternalId[]) => Write<ChangePage>;
  readonly ownDnd?: (memberId: ExternalId) => Read<readonly ChatChange[]>;
  readonly ownPresence?: () => Read<{
    readonly active: boolean;
    readonly connections: number;
  }>;
  readonly permalink: (
    conversationId: ExternalId,
    messageId: ExternalId
  ) => Read<string>;
  readonly pin: (
    conversationId: ExternalId,
    messageId: ExternalId
  ) => Write<void>;
  readonly pins: (conversationId: ExternalId) => Write<ChangePage>;
  readonly presence: (memberIds: readonly ExternalId[]) => Read<ChangePage>;
  readonly react: (
    conversationId: ExternalId,
    messageId: ExternalId,
    emoji: string
  ) => Write<void>;
  readonly reactions: (
    conversationId: ExternalId,
    messageId: ExternalId
  ) => Lookup<ChangePage>;
  readonly recentMessages: (request: RecentRequest) => Read<RecentPage>;
  readonly remove: (
    conversationId: ExternalId,
    messageId: ExternalId
  ) => Write<void>;
  readonly removeBookmark: (
    conversationId: ExternalId,
    bookmarkId: ExternalId
  ) => Write<void>;
  readonly replies: (
    conversationId: ExternalId,
    rootId: ExternalId
  ) => Lookup<ChangePage>;
  readonly schedule: (
    conversationId: ExternalId,
    request: ScheduleRequest
  ) => Write<ScheduledSend>;
  readonly scheduled: () => Write<readonly ScheduledSend[]>;
  readonly searchMessages: (query: ProviderSearchQuery) => Read<SearchMatches>;
  readonly send: (
    conversationId: ExternalId,
    request: SendRequest
  ) => Write<SentMessage>;
  readonly sentMessage: (
    conversationId: ExternalId,
    message: unknown
  ) => Write<SentMessage>;
  readonly setDnd: (until: Date | null) => Write<void>;
  readonly setPhoto?: (request: ProfilePhotoRequest) => Write<void>;
  readonly setPresence: (state: "auto" | "away") => Write<void>;
  readonly setProfile: (patch: ProfilePatch) => Write<void>;
  readonly setStatus: (status: MemberStatusRequest) => Write<void>;
  readonly slackColumnChecks?: (
    listId: ExternalId
  ) => Write<readonly SlackOAuthCheck[]>;
  readonly startCanvasComment?: (
    fileId: ExternalId,
    block: string
  ) => Write<ExternalId>;
  readonly taskComments?: (
    fileId: ExternalId,
    itemId: ExternalId,
    cursor?: string
  ) => Write<TaskThread>;
  readonly taskCommentsFrom?: (
    fileId: ExternalId,
    page: TaskCommentThread,
    itemId?: ExternalId
  ) => Write<TaskThread>;
  readonly taskCommentsSince?: (
    fileId: ExternalId,
    itemId: ExternalId,
    since: Date
  ) => Read<{
    readonly changes: readonly ChatChange[];
    readonly hasMore: boolean;
    readonly target: Pick<TaskThread, "conversationId" | "rootId"> | null;
  }>;
  readonly taskCommentTarget?: (
    fileId: ExternalId,
    itemId: ExternalId
  ) => Write<Pick<TaskThread, "conversationId" | "rootId">>;
  readonly taskFields?: (fileId: ExternalId) => Write<readonly TaskField[]>;
  readonly tasks: (fileId: ExternalId) => Write<TaskContent>;
  readonly teamInfo: (teamId: ExternalId) => Read<ChangePage>;
  readonly unpin: (
    conversationId: ExternalId,
    messageId: ExternalId
  ) => Write<void>;
  readonly unreact: (
    conversationId: ExternalId,
    messageId: ExternalId,
    emoji: string
  ) => Write<void>;
  readonly unschedule: (
    conversationId: ExternalId,
    scheduledId: ExternalId
  ) => Write<void>;
  readonly updateConversation: (
    conversationId: ExternalId,
    patch: ConversationPatch
  ) => Write<ChangePage>;
  readonly updateTask: (
    fileId: ExternalId,
    itemId: ExternalId,
    update: TaskValueUpdate
  ) => Write<Task>;
  readonly upload: (request: UploadRequest) => Write<ExternalId>;
  readonly uploadTarget?: (request: UploadTargetRequest) => Write<UploadTarget>;
}

export interface BotInspection {
  readonly botUserId: ExternalId;
  readonly scopes: readonly string[];
}

export interface ChatSessionScope {
  readonly organizationId: string;
  readonly workspaceId: ChatWorkspaceId;
}

export interface ChatProviderShape {
  readonly act: (request: AppActionRequest) => Write<readonly ChatChange[]>;
  readonly connectInvites?: (
    credentials: ConnectCredentials,
    cursor?: string
  ) => Write<ConnectInvites>;
  readonly connectionOf: (
    authAccountId: string
  ) => Option.Option<ConnectionIdentity>;
  readonly connectWrite?: (
    credentials: ConnectCredentials,
    command: ConnectCommand
  ) => Write<ConnectResult>;
  readonly decode: (
    request: IngestRequest
  ) => Effect.Effect<DecodedDelivery, InvalidSignature>;
  readonly describeWorkspace: (
    token: Redacted.Redacted
  ) => Read<WorkspaceDescription>;
  readonly historyThrottled: boolean;
  readonly importedHistory: (
    conversationId: ExternalId,
    raw: readonly unknown[]
  ) => ImportedHistory;
  readonly inspectBot?: (token: Redacted.Redacted) => Read<BotInspection>;
  readonly linkOut: (
    workspaceExternalId: ExternalId,
    target: ProviderTarget
  ) => ProviderLink;
  readonly provider: ChatProviderId;
  readonly revoke: (token: Redacted.Redacted) => Read<void>;
  readonly session: (
    token: Redacted.Redacted,
    self?: ExternalId,
    plan?: PostingPlan,
    scope?: ChatSessionScope
  ) => ChatSession;
  readonly tokenless: boolean;
  readonly verify: (
    request: IngestRequest
  ) => Effect.Effect<void, InvalidSignature>;
}

export interface ChatProvidersShape {
  readonly forProvider: (
    provider: ChatProviderId
  ) => Effect.Effect<ChatProviderShape, ProviderUnavailable>;
  readonly registered: readonly ChatProviderId[];
}

export class ChatProviders extends Context.Tag("@avazal/chat/ChatProviders")<
  ChatProviders,
  ChatProvidersShape
>() {}

export const makeChatProviders = (
  providers: readonly ChatProviderShape[]
): ChatProvidersShape => {
  const registry = new Map(
    providers.map((provider) => [provider.provider, provider] as const)
  );
  return {
    forProvider: (provider) => {
      const found = registry.get(provider);
      return found === undefined
        ? Effect.fail(new ProviderUnavailable({ provider }))
        : Effect.succeed(found);
    },
    registered: [...registry.keys()],
  };
};
