import { AuthConfig } from "@avazal/auth/config";
import {
  ChatProviders,
  makeChatProviders,
} from "@avazal/chat/ports/chat-provider";
import { ChatStoreLive } from "@avazal/chat/repositories/chat-store";
import { RateBudgetsLive } from "@avazal/chat/repositories/rate-budgets";
import { makeSlackProvider } from "@avazal/slack/provider/slack-provider";
import { SlackWireLive } from "@avazal/slack/transport/wire";
import { Effect, Layer } from "effect";
import { makeLocalProvider } from "../chat/local/local-provider";
import { makeChatSandboxProvider } from "../dev/chat-sandbox-provider";
import { DevSandbox } from "../dev/dev-sandbox";

export const ChatProvidersLive = Layer.effect(
  ChatProviders,
  Effect.gen(function* () {
    const slack = yield* makeSlackProvider;
    const { chatLocal } = yield* AuthConfig;
    const providers = [slack];
    if (chatLocal) {
      providers.push(yield* makeLocalProvider);
    }
    if ((yield* DevSandbox).enabled) {
      providers.push(yield* makeChatSandboxProvider);
    }
    return makeChatProviders(providers);
  })
).pipe(
  Layer.provideMerge(SlackWireLive),
  Layer.provideMerge(RateBudgetsLive),
  Layer.provide(ChatStoreLive)
);
