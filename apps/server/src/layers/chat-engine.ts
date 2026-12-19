import {
  MessageArrivalsLive,
  ReactionArrivalsLive,
} from "@avazal/ai/services/ambient/message-arrivals";
import { ReceiptStoreLive } from "@avazal/ambient/repositories/receipt-store";
import { DraftEditsLive } from "@avazal/ambient/services/assistant/draft-edit";
import { MembershipLive } from "@avazal/auth/membership/membership";
import { SlackSurfaces } from "@avazal/chat/ports/slack-surfaces";
import { SlackActorsLive } from "@avazal/chat/repositories/accounts/slack-actors";
import { ChatPreferencesStoreLive } from "@avazal/chat/repositories/chat-preferences";
import { ChatDraftsLive } from "@avazal/chat/repositories/messages/chat-drafts";
import { ChatSyncLive } from "@avazal/chat-sync/services/chat-sync";
import { makeWorkspaceBotCredentials } from "@avazal/chat-sync/services/connections/bot-token";
import { ChatIngest } from "@avazal/chat-sync/services/ingest/ingest";
import { SlackConfig } from "@avazal/slack/config";
import { makeSlackSurfaces } from "@avazal/slack/provider/writes/slack-surfaces";
import { runSocketMode } from "@avazal/slack/transport/socket-mode";
import { SLACK_PROVIDER_ID } from "@avazal/slack/transport/wire";
import { Effect, Layer, Option } from "effect";
import { SlackLinksLive } from "../agents/slack-links";
import { AppEventsGateLive } from "../assistant/app-events";
import { AssistantIntentsLive } from "../assistant/assistant-intents";
import { AssistantPicksLive } from "../assistant/assistant-picks";
import { ReactionGateLive } from "../assistant/reaction-gate";
import {
  SlackInteractions,
  SlackInteractionsLive,
  socketRequest,
} from "../assistant/slack-interactions";
import { IngestAnnouncementsLive } from "../chat/ingest-announcements";
import { WorkspaceFeaturesLive } from "../workspace-features/workspace-features";

export const SlackSurfacesLive = Layer.effect(
  SlackSurfaces,
  Effect.flatMap(makeWorkspaceBotCredentials, makeSlackSurfaces)
);

const SlackMembersLive = Layer.mergeAll(
  SlackActorsLive,
  WorkspaceFeaturesLive,
  MembershipLive
);

const SlackInteractionsRouteLive = SlackInteractionsLive.pipe(
  Layer.provide(
    AssistantIntentsLive.pipe(
      Layer.provide(AssistantPicksLive),
      Layer.provide(
        DraftEditsLive.pipe(
          Layer.provide(Layer.mergeAll(ReceiptStoreLive, ChatDraftsLive))
        )
      )
    )
  ),
  Layer.provide(SlackMembersLive),
  Layer.provideMerge(SlackSurfacesLive)
);

const AppEventsRouteLive = AppEventsGateLive.pipe(
  Layer.provide(SlackMembersLive)
);

const SocketModeLive = Layer.scopedDiscard(
  Effect.gen(function* () {
    const config = yield* SlackConfig;
    if (!config.socketMode) {
      return;
    }
    const ingest = yield* ChatIngest;
    const interactions = yield* SlackInteractions;
    yield* Effect.forkScoped(
      runSocketMode(
        (payload) =>
          ingest
            .receive(
              SLACK_PROVIDER_ID,
              { headers: {}, rawBody: JSON.stringify(payload) },
              { trusted: true }
            )
            .pipe(
              Effect.catchAll((error) =>
                Effect.logWarning("socket event not ingested").pipe(
                  Effect.annotateLogs({ reason: error._tag })
                )
              ),
              Effect.asVoid
            ),
        (payload) =>
          interactions.receive(socketRequest(payload), { trusted: true }).pipe(
            Effect.map(Option.getOrUndefined),
            Effect.catchAll((error) =>
              Effect.as(
                Effect.logWarning("socket interaction refused").pipe(
                  Effect.annotateLogs({ reason: error._tag })
                ),
                undefined
              )
            )
          )
      )
    );
  })
);

export const ChatEngineLive = SocketModeLive.pipe(
  Layer.provideMerge(SlackInteractionsRouteLive),
  Layer.provideMerge(ChatSyncLive),
  Layer.provideMerge(
    IngestAnnouncementsLive.pipe(
      Layer.provide(
        Layer.mergeAll(
          MessageArrivalsLive,
          ReactionArrivalsLive,
          SlackLinksLive,
          ReactionGateLive.pipe(Layer.provide(ChatPreferencesStoreLive)),
          AppEventsRouteLive
        )
      )
    )
  )
);
