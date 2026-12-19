import { AuthConfigLive } from "@avazal/auth/config";
import { BrandLookupLive } from "@avazal/brand/brand-lookup";
import { CalendarConfigLive } from "@avazal/calendar/services/calendar-config";
import { DatabaseLive } from "@avazal/db/client";
import { WorkspaceCryptoLive } from "@avazal/db/keys/workspace-crypto";
import { DatabaseConfigLive } from "@avazal/db-client/database-config";
import { EmailLive } from "@avazal/email";
import { EmailConfigLive } from "@avazal/email/config";
import { GmailConfigLive } from "@avazal/gmail/config";
import { GmailQuotaLive } from "@avazal/gmail/transport/quota";
import { JobQueueLive } from "@avazal/jobs";
import { QueueBackendLive } from "@avazal/jobs/queue-backend";
import { LinearConfigLive } from "@avazal/linear/linear-config";
import { SlackConfigLive } from "@avazal/slack/config";
import { FetchHttpClient } from "@effect/platform";
import { Layer } from "effect";
import { PushVerifierLive } from "../adapters/push-verifier";
import { DevSandboxLive } from "../dev/dev-sandbox";
import { OrganizationDeletionLive } from "../keys/repositories/organization-deletion-live";
import { DueWakesLive } from "../worker/due-wakes";

const DataLive = WorkspaceCryptoLive.pipe(
  Layer.provideMerge(DatabaseLive.pipe(Layer.provideMerge(DatabaseConfigLive)))
);

const BaseInfrastructureLive = Layer.mergeAll(
  DataLive,
  OrganizationDeletionLive.pipe(Layer.provide(DataLive)),
  EmailLive.pipe(Layer.provide(EmailConfigLive)),
  AuthConfigLive,
  GmailConfigLive,
  LinearConfigLive,
  CalendarConfigLive,
  GmailQuotaLive,
  FetchHttpClient.layer,
  JobQueueLive,
  PushVerifierLive,
  DevSandboxLive,
  SlackConfigLive,
  DueWakesLive
).pipe(Layer.provideMerge(QueueBackendLive.pipe(Layer.provide(DataLive))));

export const InfrastructureLive = BrandLookupLive.pipe(
  Layer.provideMerge(BaseInfrastructureLive)
);
