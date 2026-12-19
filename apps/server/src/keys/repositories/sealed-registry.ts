import { ArtifactObjects } from "@avazal/agents/repositories/artifact-content";
import { AgentsSealedTables } from "@avazal/agents/repositories/sealed-rows";
import { AiSealedTables } from "@avazal/ai/repositories/sealing/sealed-registry";
import { AmbientSealedTables } from "@avazal/ambient/repositories/sealed-rows";
import { AuthSealedTables } from "@avazal/auth/repositories/sealed-registry";
import { CalendarSealedTables } from "@avazal/calendar/repositories/sealed-registry";
import { ChatSealedTables } from "@avazal/chat/repositories/sealing/sealed-registry";
import { ContactsSealedTables } from "@avazal/contacts/repositories/sealing/sealed-registry";
import { sealedRegistry } from "@avazal/crypto/sealing/sealed-registry";
import {
  DocumentSealedBlobs,
  DocumentSealedTables,
} from "@avazal/documents/repositories/sealed-registry";
import { QueueMessages } from "@avazal/jobs/queue-body";
import { LinearSealedTables } from "@avazal/linear/repositories/sealed-rows";
import {
  MailSealedBlobs,
  MailSealedTables,
} from "@avazal/mail/repositories/sealing/sealed-registry";

export const SealedTablesRegistry = sealedRegistry(
  [
    ...DocumentSealedTables,
    ...ChatSealedTables,
    ...MailSealedTables,
    ...AiSealedTables,
    ...ContactsSealedTables,
    ...CalendarSealedTables,
    ...AuthSealedTables,
    ...AgentsSealedTables,
    ...AmbientSealedTables,
    ...LinearSealedTables,
    QueueMessages,
  ],
  [...MailSealedBlobs, ...DocumentSealedBlobs, ArtifactObjects]
);
