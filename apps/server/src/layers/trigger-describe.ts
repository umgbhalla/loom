import type { DraftModel } from "@avazal/ai/services/drafts/draft-model";
import { TriggerDescriberLive } from "@avazal/ai/services/triggers/trigger-describer-live";
import { TriggerLookupsLive } from "@avazal/ai/services/triggers/trigger-lookups-live";
import { DescribeRateLimitLive } from "@avazal/ambient/services/describe-rate-limit";
import { ChatLookupsLive } from "@avazal/chat/repositories/chat-lookups";
import { ChatReadsLive } from "@avazal/chat/repositories/chat-reads";
import { ChatDirectoryLive } from "@avazal/chat/repositories/members/chat-directory";
import { ChatSurfaceReadsLive } from "@avazal/chat/repositories/surfaces/surfaces";
import { Layer } from "effect";
import { DraftModelConfigured } from "./ai-models";

const LookupsLive = TriggerLookupsLive.pipe(
  Layer.provide(ChatSurfaceReadsLive),
  Layer.provide(ChatLookupsLive),
  Layer.provide(ChatDirectoryLive),
  Layer.provide(ChatReadsLive)
);

export const triggerDescribeWith = <E, R>(
  model: Layer.Layer<DraftModel, E, R>
) =>
  Layer.merge(
    TriggerDescriberLive.pipe(Layer.provide(LookupsLive), Layer.provide(model)),
    DescribeRateLimitLive
  );

export const TriggerDescribeLive = triggerDescribeWith(DraftModelConfigured);
