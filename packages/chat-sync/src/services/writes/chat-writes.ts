import type { ChatChange } from "@avazal/chat/domain/changes";
import { Rejected } from "@avazal/chat/domain/errors";
import type {
  SendRequest,
  SentMessage,
  UploadRequest,
  UploadTarget,
} from "@avazal/chat/ports/chat-provider-types";
import { IngestAnnouncements } from "@avazal/chat/ports/ingest-announcements";
import {
  AgentThreads,
  WHOLE_CONVERSATION,
} from "@avazal/chat/repositories/agents/agent-threads";
import { ChatLookups } from "@avazal/chat/repositories/chat-lookups";
import { ChatStore } from "@avazal/chat/repositories/chat-store";
import type {
  ReadAllResponse,
  ReadRequest,
} from "@avazal/schema/chat/api/realtime";
import type {
  ForwardRequest,
  MessageActionRequest,
  RecordSentRequest,
  ScheduledMessage,
  ScheduleMessageRequest,
  SendMessageRequest,
} from "@avazal/schema/chat/api/write";
import {
  type ChatWorkspaceId,
  type ConversationId,
  ExternalId,
} from "@avazal/schema/chat/ids";
import type { ChatMessage } from "@avazal/schema/chat/messages/message";
import type { RichText } from "@avazal/schema/chat/messages/rich-text";
import type { UploadedFile } from "@avazal/schema/chat/messages/uploaded-file";
import type { Session } from "@avazal/schema/principal";
import { Clock, Context, Duration, Effect, Layer, Option } from "effect";
import { CLOCK_SKEW } from "../../domain/message-trust";
import { announcementsOf } from "../ingest/announcements";
import { contentUpdate } from "../ingest/content-update";
import { storedMessage } from "../ingest/stored-message";
import { readWrites } from "./chat-read-writes";
import { scheduledWrites } from "./chat-scheduled-writes";
import {
  type ConversationWriter,
  WriteContext,
  type WriteError,
  WriteNotFound,
} from "./write-context";

interface UploadTargetInput {
  readonly name: string;
  readonly size: number;
}

interface MessageTarget {
  readonly conversationId: ConversationId;
  readonly messageId: ExternalId;
}

type Write<A> = Effect.Effect<A, WriteError>;

type SendInput = SendMessageRequest & Pick<SendRequest, "unfurl">;

export interface ChatWritesShape {
  readonly act: (
    session: Session,
    target: MessageTarget,
    action: MessageActionRequest
  ) => Write<void>;
  readonly edit: (
    session: Session,
    target: MessageTarget,
    content: RichText
  ) => Write<ChatMessage>;
  readonly forward: (
    session: Session,
    target: MessageTarget,
    request: typeof ForwardRequest.Type
  ) => Write<ChatMessage>;
  readonly link: (session: Session, target: MessageTarget) => Write<string>;
  readonly pin: (
    session: Session,
    target: MessageTarget,
    pinned: boolean
  ) => Write<void>;
  readonly react: (
    session: Session,
    target: MessageTarget,
    emoji: string,
    on: boolean
  ) => Write<void>;
  readonly read: (session: Session, request: ReadRequest) => Write<void>;
  readonly readAll: (
    session: Session,
    workspaceId: ChatWorkspaceId
  ) => Effect.Effect<ReadAllResponse, WriteNotFound>;
  readonly recordSent: (
    session: Session,
    conversationId: ConversationId,
    request: RecordSentRequest
  ) => Write<ChatMessage>;
  readonly remove: (session: Session, target: MessageTarget) => Write<void>;
  readonly schedule: (
    session: Session,
    conversationId: ConversationId,
    request: ScheduleMessageRequest
  ) => Write<ScheduledMessage>;
  readonly scheduled: (
    session: Session,
    workspaceId: ChatWorkspaceId
  ) => Write<readonly ScheduledMessage[]>;
  readonly send: (
    session: Session,
    conversationId: ConversationId,
    request: SendInput
  ) => Write<ChatMessage>;
  readonly unschedule: (
    session: Session,
    conversationId: ConversationId,
    scheduledId: ExternalId
  ) => Write<void>;
  readonly upload: (
    session: Session,
    workspaceId: ChatWorkspaceId,
    input: UploadRequest
  ) => Write<UploadedFile>;
  readonly uploadTarget: (
    session: Session,
    workspaceId: ChatWorkspaceId,
    input: UploadTargetInput
  ) => Write<UploadTarget>;
}

export class ChatWrites extends Context.Tag("@avazal/chat-sync/ChatWrites")<
  ChatWrites,
  ChatWritesShape
>() {}

const ownedBy = (message: ChatMessage, writer: ConversationWriter) => {
  const { author } = message;
  if (writer.identity === undefined) {
    return (
      author._tag === "Member" &&
      author.memberId === writer.viewer.memberId &&
      author.identityId === undefined
    );
  }
  return (
    author._tag !== "Unknown" &&
    author.identityId === writer.identity.persona.identityId
  );
};

const forwardContent = (note: RichText | null, url: string): RichText => ({
  blocks: [
    ...(note?.blocks ?? []),
    { _tag: "Section", inlines: [{ _tag: "Link", url }] },
  ],
});

const appBlocks = (message: ChatMessage) =>
  Option.fromNullable(
    message.attachments.find(
      (attachment) => attachment._tag === "ProviderBlocks"
    )
  ).pipe(Option.map((attachment) => attachment.payload));

export const ChatWritesLive = Layer.effect(
  ChatWrites,
  Effect.gen(function* () {
    const context = yield* WriteContext;
    const lookups = yield* ChatLookups;
    const store = yield* ChatStore;
    const announcements = yield* Effect.serviceOption(IngestAnnouncements);
    const threads = yield* AgentThreads;
    const now = Effect.map(
      Clock.currentTimeMillis,
      (millis) => new Date(millis)
    );

    const stored = storedMessage(lookups);

    const claimThread = (
      writer: ConversationWriter,
      request: SendInput,
      message: ChatMessage
    ) => {
      const identity = writer.identity;
      if (identity === undefined) {
        return Effect.void;
      }
      const thread = {
        organizationId: writer.viewer.workspace.organizationId,
        conversationId: writer.conversationId,
      };
      const roots = [
        request.threadRootId ?? message.id,
        ...(writer.viewer.conversation.kind === "dm"
          ? [WHOLE_CONVERSATION]
          : []),
      ];
      return Effect.forEach(
        roots,
        (rootId) =>
          threads.claim(identity.persona.identityId, { ...thread, rootId }),
        { discard: true }
      );
    };

    const live = (writer: ConversationWriter, messageId: ExternalId) =>
      Effect.flatMap(stored(writer, messageId), (message) =>
        message.deletedAt === null
          ? Effect.succeed(message)
          : Effect.fail(new WriteNotFound())
      );

    const own = (
      writer: ConversationWriter,
      messageId: ExternalId,
      verb: string
    ) =>
      Effect.flatMap(live(writer, messageId), (message) =>
        ownedBy(message, writer)
          ? Effect.succeed(message)
          : Effect.fail(
              new Rejected({ reason: `You can only ${verb} your own messages` })
            )
      );

    const apply = (
      writer: ConversationWriter,
      changes: readonly ChatChange[]
    ) =>
      Effect.gen(function* () {
        if (writer.provider.provider !== "local") {
          yield* store.apply(writer.workspaceId, changes);
          return;
        }
        yield* store.apply(writer.workspaceId, changes, { live: true });
        if (Option.isSome(announcements)) {
          const events = yield* announcementsOf(
            {
              id: writer.workspaceId,
              organizationId: writer.scope.organizationId,
            },
            { appEvents: [], changes },
            (id) =>
              Effect.succeed(
                id === writer.conversationExternalId
                  ? Option.some(writer.conversationId)
                  : Option.none()
              )
          );
          yield* announcements.value.announce(events).pipe(Effect.ignoreLogged);
        }
      });

    const landed = (writer: ConversationWriter, sent: SentMessage) =>
      Effect.gen(function* () {
        yield* apply(writer, sent.changes);
        return yield* stored(writer, sent.messageId).pipe(
          Effect.orElseFail(
            () =>
              new Rejected({
                reason: "Sent, but not stored yet",
                outcome: "delivered",
              })
          )
        );
      });

    const sendIn = (writer: ConversationWriter, request: SendInput) =>
      Effect.flatMap(
        writer.run((session) =>
          session.send(writer.conversationExternalId, {
            content: request.content,
            broadcast: request.broadcast,
            fileIds: request.fileIds,
            ...(request.threadRootId === undefined
              ? {}
              : { threadRootId: request.threadRootId }),
            ...(request.unfurl === undefined ? {} : { unfurl: request.unfurl }),
          })
        ),
        (sent) => landed(writer, sent)
      ).pipe(Effect.tap((message) => claimThread(writer, request, message)));

    const sentBy = (writer: ConversationWriter, sent: SentMessage) =>
      Effect.gen(function* () {
        const latest =
          (yield* Clock.currentTimeMillis) + Duration.toMillis(CLOCK_SKEW);
        const own = sent.changes.some(
          (change) =>
            change._tag === "MessageUpserted" &&
            change.message.id === sent.messageId &&
            change.message.author._tag === "Member" &&
            change.message.author.memberId === writer.viewer.memberId &&
            change.message.sentAt.getTime() <= latest
        );
        return own
          ? sent
          : yield* new Rejected({ reason: "That message wasn't sent by you" });
      });

    const recordSent: ChatWritesShape["recordSent"] = (
      session,
      conversationId,
      request
    ) =>
      Effect.gen(function* () {
        const writer = yield* context.inConversation(session, conversationId);
        const sent = yield* writer.run((chat) =>
          chat.sentMessage(writer.conversationExternalId, request.message)
        );
        return yield* landed(writer, yield* sentBy(writer, sent));
      }).pipe(
        Effect.withSpan("ChatWrites.recordSent"),
        Effect.annotateLogs({ conversationId })
      );

    const send: ChatWritesShape["send"] = (session, conversationId, request) =>
      Effect.flatMap(
        context.inConversation(session, conversationId),
        (writer) => sendIn(writer, request)
      ).pipe(Effect.withSpan("ChatWrites.send"));

    const edit: ChatWritesShape["edit"] = (session, target, content) =>
      Effect.gen(function* () {
        const writer = yield* context.inConversation(
          session,
          target.conversationId
        );
        const message = yield* own(writer, target.messageId, "edit");
        const changes = yield* writer.run((chat) =>
          chat.edit(writer.conversationExternalId, target.messageId, content)
        );
        yield* apply(
          writer,
          contentUpdate(
            message,
            writer.conversationExternalId,
            changes,
            yield* now
          )
        );
        return yield* stored(writer, target.messageId);
      }).pipe(Effect.withSpan("ChatWrites.edit"));

    const remove: ChatWritesShape["remove"] = (session, target) =>
      Effect.gen(function* () {
        const writer = yield* context.inConversation(
          session,
          target.conversationId
        );
        yield* own(writer, target.messageId, "delete");
        yield* writer.run((chat) =>
          chat.remove(writer.conversationExternalId, target.messageId)
        );
        yield* store.apply(writer.workspaceId, [
          {
            _tag: "MessageDeleted",
            conversationId: writer.conversationExternalId,
            messageId: target.messageId,
            deletedAt: yield* now,
          },
        ]);
      }).pipe(Effect.withSpan("ChatWrites.remove"));

    const react: ChatWritesShape["react"] = (session, target, emoji, on) =>
      Effect.gen(function* () {
        const writer = yield* context.inConversation(
          session,
          target.conversationId
        );
        yield* live(writer, target.messageId);
        yield* writer.run((chat) =>
          on
            ? chat.react(writer.conversationExternalId, target.messageId, emoji)
            : chat.unreact(
                writer.conversationExternalId,
                target.messageId,
                emoji
              )
        );
        yield* apply(writer, [
          {
            _tag: on ? "ReactionAdded" : "ReactionRemoved",
            conversationId: writer.conversationExternalId,
            messageId: target.messageId,
            emoji,
            memberId: writer.viewer.memberId,
            at: yield* now,
          },
        ]);
      }).pipe(Effect.withSpan("ChatWrites.react"));

    const pin: ChatWritesShape["pin"] = (session, target, pinned) =>
      Effect.gen(function* () {
        const writer = yield* context.inConversation(
          session,
          target.conversationId
        );
        if (!writer.capabilities.pins) {
          return yield* new Rejected({ reason: "Pins are not available here" });
        }
        yield* live(writer, target.messageId);
        yield* writer.run((chat) =>
          pinned
            ? chat.pin(writer.conversationExternalId, target.messageId)
            : chat.unpin(writer.conversationExternalId, target.messageId)
        );
        yield* store.apply(writer.workspaceId, [
          {
            _tag: "MessagePinned",
            conversationId: writer.conversationExternalId,
            messageId: target.messageId,
            pinned,
          },
        ]);
      }).pipe(Effect.withSpan("ChatWrites.pin"));

    const permalinkOf = (writer: ConversationWriter, messageId: ExternalId) =>
      Effect.zipRight(
        live(writer, messageId),
        writer.run((chat) =>
          chat.permalink(writer.conversationExternalId, messageId)
        )
      );

    const link: ChatWritesShape["link"] = (session, target) =>
      Effect.flatMap(
        context.inConversation(session, target.conversationId),
        (writer) => permalinkOf(writer, target.messageId)
      ).pipe(Effect.withSpan("ChatWrites.link"));

    const forward: ChatWritesShape["forward"] = (session, target, request) =>
      Effect.gen(function* () {
        const source = yield* context.inConversation(
          session,
          target.conversationId
        );
        const destination = yield* context.inConversation(
          session,
          request.conversationId
        );
        if (destination.workspaceId !== source.workspaceId) {
          return yield* new WriteNotFound();
        }
        const url = yield* permalinkOf(source, target.messageId);
        return yield* sendIn(destination, {
          content: forwardContent(request.note, url),
          broadcast: false,
          fileIds: [],
        });
      }).pipe(Effect.withSpan("ChatWrites.forward"));

    const act: ChatWritesShape["act"] = (session, target, action) =>
      Effect.gen(function* () {
        const writer = yield* context.inConversation(
          session,
          target.conversationId
        );
        const message = yield* live(writer, target.messageId);
        const ownApp = writer.viewer.workspace.ownAppId;
        if (
          message.author._tag !== "App" ||
          ownApp === null ||
          message.author.appId !== ownApp
        ) {
          return yield* new Rejected({
            reason: "Only Avazal's own app acts here",
          });
        }
        const changes = yield* writer.guard(
          writer.provider.act({
            conversationId: writer.conversationExternalId,
            messageId: target.messageId,
            actorMemberId: writer.viewer.memberId,
            actionId: action.actionId,
            blockId: action.blockId,
            value: action.value,
            payload: Option.getOrNull(appBlocks(message)),
            workspaceExternalId: ExternalId.make(
              writer.viewer.workspace.externalId
            ),
          })
        );
        yield* store.apply(
          writer.workspaceId,
          contentUpdate(message, writer.conversationExternalId, changes, null)
        );
      }).pipe(Effect.withSpan("ChatWrites.act"));

    const { schedule, scheduled, unschedule } = yield* scheduledWrites;

    const upload: ChatWritesShape["upload"] = (session, workspaceId, input) =>
      Effect.gen(function* () {
        const writer = yield* context.inWorkspace(session, workspaceId);
        const fileId = yield* writer.run((chat) => chat.upload(input));
        return {
          fileId,
          name: input.name,
          mimeType: input.mimeType,
          size: input.bytes.byteLength,
        } satisfies UploadedFile;
      }).pipe(Effect.withSpan("ChatWrites.upload"));

    const uploadTarget: ChatWritesShape["uploadTarget"] = (
      session,
      workspaceId,
      input
    ) =>
      Effect.gen(function* () {
        const writer = yield* context.inWorkspace(session, workspaceId);
        return yield* writer.run((chat) =>
          chat.uploadTarget === undefined
            ? Effect.fail(
                new Rejected({
                  reason: "This workspace takes uploads directly",
                })
              )
            : chat.uploadTarget({ name: input.name, length: input.size })
        );
      }).pipe(Effect.withSpan("ChatWrites.uploadTarget"));

    const reads = yield* readWrites;

    return ChatWrites.of({
      send,
      recordSent,
      edit,
      remove,
      react,
      pin,
      link,
      forward,
      act,
      schedule,
      scheduled,
      unschedule,
      upload,
      uploadTarget,
      ...reads,
    });
  })
);
