import { AgentAccessLive } from "@avazal/auth/agents/agent-access";
import { OrganizationSettingsLive } from "@avazal/auth/organizations/organization-settings";
import { AutumnBillingLive } from "@avazal/billing/services/autumn-billing";
import { AutumnConfigLive } from "@avazal/billing/services/autumn-config";
import { DocumentContentStoreLive } from "@avazal/documents/repositories/content-store";
import { AttachmentStoreLive } from "@avazal/mail/services/attachments/s3-attachment-store";
import { Layer } from "effect";
import { ServerConfigLive } from "../config";
import { KeyLifecycleLive } from "../keys/repositories/key-lifecycle-live";
import { AccountConnectionsLive } from "./account-connections";
import { AgentsLive, withRunControl } from "./agents";
import { AiLive } from "./ai";
import {
  AmbientLive,
  withAssistant,
  withBrain,
  withTriggerDispatch,
  withTriggerTry,
} from "./ambient";
import { FeaturesLive } from "./features";
import { InfrastructureLive } from "./infrastructure";
import { TriggerDescribeLive } from "./trigger-describe";

const DomainLive = Layer.mergeAll(
  ServerConfigLive,
  OrganizationSettingsLive,
  KeyLifecycleLive,
  FeaturesLive.pipe(
    Layer.provide(DocumentContentStoreLive),
    Layer.provideMerge(AiLive),
    Layer.provideMerge(AgentAccessLive),
    Layer.provideMerge(AmbientLive),
    Layer.provideMerge(TriggerDescribeLive),
    Layer.provideMerge(AgentsLive),
    Layer.provideMerge(
      AccountConnectionsLive.pipe(Layer.provide(AttachmentStoreLive))
    ),
    Layer.provideMerge(AutumnBillingLive.pipe(Layer.provide(AutumnConfigLive))),
    withRunControl,
    withTriggerDispatch,
    withTriggerTry,
    withBrain
  )
).pipe(Layer.provideMerge(InfrastructureLive));

export const AppLive = withAssistant(DomainLive);
