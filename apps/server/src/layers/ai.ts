import { AiStoreLive } from "@avazal/ai/repositories/ai-store";
import { ComposeStoreLive } from "@avazal/ai/repositories/compose/compose-store";
import { DraftStoreLive } from "@avazal/ai/repositories/drafts/draft-store";
import { AmbientAiLive } from "@avazal/ai/services/ambient/ambient-live";
import { EventFitLive } from "@avazal/ai/services/ambient/github-fit";
import { ClassifierLive } from "@avazal/ai/services/classification/classify";
import { ComposeLive } from "@avazal/ai/services/compose/compose";
import { ForwardComposeLive } from "@avazal/ai/services/compose/forward-compose";
import { ReplySenderLive } from "@avazal/ai/services/compose/send-reply";
import { SendUndoLive } from "@avazal/ai/services/compose/send-undo";
import { DraftReplyLive } from "@avazal/ai/services/drafts/draft-reply";
import { DraftTriggerLive } from "@avazal/ai/services/drafts/draft-trigger";
import { DraftsLive } from "@avazal/ai/services/drafts/drafts";
import { InboxLive } from "@avazal/ai/services/inbox";
import { MailSettingsLive } from "@avazal/ai/services/mail-settings";
import { OutboxSourcesLive } from "@avazal/ai/services/outbox/outbox-sources-live";
import { ReadyMessagesLive } from "@avazal/ai/services/outbox/ready-messages-live";
import { AiQueueLive } from "@avazal/ai/services/queue/ai-queue";
import { ProposalChecksLive } from "@avazal/ai/services/scheduling/proposal-checks";
import { ContactBookLive } from "@avazal/contacts/services/contact-book";
import { ContactJobsLive } from "@avazal/contacts/services/contact-jobs";
import { ContactReadyMessages } from "@avazal/contacts/services/contact-ready-messages";
import { ContactSearchLive } from "@avazal/contacts/services/contact-search";
import { OutboxRepositoryLive } from "@avazal/mail/repositories/outbox/outbox";
import { ForwardAttachmentsLive } from "@avazal/mail/services/attachments/forward-attachments";
import { ReceivedAttachmentsLive } from "@avazal/mail/services/attachments/received-attachments";
import { AttachmentStoreLive } from "@avazal/mail/services/attachments/s3-attachment-store";
import { ImageLinksLive } from "@avazal/mail/services/media/image-links";
import { LinkMediaLive } from "@avazal/mail/services/media/link-media";
import { PageTitlesLive } from "@avazal/mail/services/media/page-titles";
import { RemoteImagesLive } from "@avazal/mail/services/media/remote-images";
import { OutboxLive } from "@avazal/mail/services/outbox/outbox";
import { OutboxConfigLive } from "@avazal/mail/services/outbox/outbox-config";
import { OutboxQueueLive } from "@avazal/mail/services/outbox/outbox-queue";
import { SendAsLive } from "@avazal/mail/services/outbox/send-as";
import { Layer } from "effect";
import { DemoContactProjectionLive } from "../dev/demo-contacts";
import { DraftModelConfigured, JevConfigured } from "./ai-models";
import { SchedulingLive } from "./scheduling";

export const AiServicesLive = Layer.mergeAll(
  InboxLive,
  EventFitLive,
  DraftReplyLive,
  ProposalChecksLive,
  DraftsLive,
  ReplySenderLive,
  ComposeLive,
  SendUndoLive,
  MailSettingsLive,
  ContactSearchLive,
  ContactBookLive,
  ReceivedAttachmentsLive,
  ImageLinksLive,
  RemoteImagesLive,
  PageTitlesLive,
  LinkMediaLive,
  ForwardComposeLive.pipe(Layer.provideMerge(ForwardAttachmentsLive))
).pipe(
  Layer.provideMerge(ClassifierLive),
  Layer.provideMerge(AmbientAiLive),
  Layer.provideMerge(DraftTriggerLive),
  Layer.provideMerge(OutboxLive),
  Layer.provideMerge(OutboxSourcesLive),
  Layer.provideMerge(
    Layer.mergeAll(
      OutboxRepositoryLive,
      AiStoreLive,
      DraftStoreLive,
      ComposeStoreLive,
      SendAsLive,
      SchedulingLive
    )
  )
);

const AiAdaptersLive = Layer.mergeAll(
  OutboxQueueLive,
  OutboxConfigLive,
  AttachmentStoreLive,
  DraftModelConfigured,
  JevConfigured,
  AiQueueLive,
  ContactJobsLive,
  DemoContactProjectionLive
);

export const AiLive = ContactReadyMessages.pipe(
  Layer.provide(ReadyMessagesLive),
  Layer.provideMerge(AiServicesLive),
  Layer.provideMerge(AiAdaptersLive)
);
