import { AuthConfig } from "@avazal/auth/config";
import { AvazalApi } from "@avazal/schema/api/avazal-api";
import {
  API_PATH,
  API_REFERENCE_PATH,
  MCP_PATH,
  OPENAPI_PATH,
  RUN_STATUS_PATH,
} from "@avazal/schema/public/endpoints";
import {
  HttpApiBuilder,
  HttpApp,
  type HttpRouter,
  HttpServer,
} from "@effect/platform";
import { Effect, Layer, Runtime, Scope } from "effect";
import { SlackLinksLive } from "../agents/slack-links";
import { errorEnvelope, unhandledResponse } from "../http/error-envelope";
import { makeHeavyGate } from "../http/heavy-gate";
import { SseSessionsLive } from "../http/hint-stream";
import { serverTiming } from "../http/server-timing";
import { streamThrottleFromConfig } from "../http/stream-throttle";
import { addPublicErrorCode } from "../public/error-code";
import type { makePublicApp } from "../public/public-api";
import { WorkspaceFeaturesLive } from "../workspace-features/workspace-features";
import { AccessApiLive } from "./access/access";
import { ResourceAccessRequestsApiLive } from "./access/resource-requests";
import { AgentAppsApiLive } from "./agents/apps";
import { AgentArtifactsApiLive } from "./agents/artifacts";
import { AgentConnectionsApiLive } from "./agents/connections";
import { AgentDecisionsApiLive } from "./agents/decisions";
import { AgentDevicesApiLive } from "./agents/devices";
import { AgentIdentitiesApiLive } from "./agents/identities";
import { AgentKeysApiLive } from "./agents/keys";
import { AgentPicturesApiLive } from "./agents/pictures";
import { AgentRunsApiLive } from "./agents/runs";
import { AmbientApiLive } from "./ambient/ambient";
import { TriggersApiLive } from "./ambient/triggers";
import { AssistantApiLive } from "./assistant/assistant";
import { AuthenticationLive } from "./authentication";
import { CalendarApiLive } from "./calendar";
import { ChangeRequestsApiLive } from "./change-requests";
import { ChatChannelsApiLive } from "./chat/channels";
import { ChatEventsApiLive } from "./chat/events";
import { ChatListFieldsApiLive } from "./chat/list-fields";
import { ChatReadApiLive } from "./chat/messages/read";
import { ChatSavedApiLive } from "./chat/messages/saved";
import { ChatSearchApiLive } from "./chat/messages/search";
import { ChatWriteApiLive } from "./chat/messages/write";
import { NoticesApiLive } from "./chat/notices";
import { ChatPeopleApiLive } from "./chat/people";
import { RealtimeApiLive } from "./chat/realtime";
import { ChatSlackColumnChecksApiLive } from "./chat/slack-column-checks";
import { ChatSurfacesApiLive } from "./chat/surfaces";
import { ChatWorkspacesApiLive } from "./chat/workspaces";
import { ContactsApiLive } from "./contacts";
import { DocumentsApiLive } from "./documents";
import { FeatureAccessLive } from "./feature-access";
import { GithubWorkApiLive } from "./github-work";
import { LinearApiLive } from "./linear";
import { LinearConnectionApiLive } from "./linear-connection";
import { LinearTasksApiLive } from "./linear-tasks";
import { LinksApiLive } from "./links";
import { AttachmentsApiLive } from "./mail/attachments";
import { ComposeApiLive } from "./mail/compose";
import { DraftsApiLive } from "./mail/drafts";
import { MailEventsApiLive } from "./mail/events";
import { ImagesApiLive } from "./mail/images";
import { InboxApiLive } from "./mail/inbox";
import { OutboxApiLive } from "./mail/outbox";
import { OpenGraphApiLive } from "./open-graph";
import { RefsApiLive } from "./refs";
import { SchedulingApiLive } from "./scheduling";
import { BillingApiLive } from "./settings/billing";
import { MailSettingsApiLive } from "./settings/mail";
import { OrganizationApiLive } from "./settings/organization";
import {
  PrincipalAuthenticationLive,
  SharedApiLive,
  SharedListsApiLive,
} from "./shared/shared";
import { StaffApiLive } from "./staff";
import { ViewablesApiLive } from "./viewables";
import { GithubWebhooksApiLive } from "./webhooks/github";
import { WebhooksApiLive } from "./webhooks/google";
import { LinearWebhooksApiLive } from "./webhooks/linear";
import { ChatWebhooksApiLive } from "./webhooks/slack";
import { WorkDevelopmentApiLive } from "./work-development";
import { WorkDocumentsApiLive } from "./work-documents";
import { WorkApiLive } from "./work-items";
import { WorkspaceFeaturesApiLive } from "./workspace-features";

const OPERATION_PATH = new RegExp(`^${API_PATH}/[a-z_]+\\.[a-z_]+$`);

const GroupsLive = Layer.mergeAll(
  DocumentsApiLive,
  InboxApiLive,
  DraftsApiLive,
  ComposeApiLive,
  OutboxApiLive,
  AttachmentsApiLive,
  ImagesApiLive,
  MailEventsApiLive,
  MailSettingsApiLive,
  OrganizationApiLive,
  AgentKeysApiLive,
  AgentAppsApiLive,
  AgentIdentitiesApiLive,
  AgentPicturesApiLive,
  AgentConnectionsApiLive,
  AgentDevicesApiLive,
  AgentRunsApiLive,
  AgentArtifactsApiLive,
  ViewablesApiLive,
  AgentDecisionsApiLive,
  TriggersApiLive,
  AmbientApiLive,
  AssistantApiLive,
  AccessApiLive,
  ResourceAccessRequestsApiLive,
  SharedApiLive,
  SharedListsApiLive,
  BillingApiLive,
  ChangeRequestsApiLive,
  WorkspaceFeaturesApiLive,
  StaffApiLive,
  SchedulingApiLive,
  ContactsApiLive,
  CalendarApiLive,
  RefsApiLive,
  LinksApiLive,
  ChatWorkspacesApiLive,
  ChatReadApiLive,
  ChatPeopleApiLive,
  ChatChannelsApiLive,
  ChatSearchApiLive,
  ChatSavedApiLive,
  ChatSurfacesApiLive,
  ChatListFieldsApiLive,
  ChatSlackColumnChecksApiLive,
  WorkApiLive,
  WorkDocumentsApiLive,
  WorkDevelopmentApiLive,
  GithubWorkApiLive,
  LinearConnectionApiLive,
  LinearApiLive,
  LinearTasksApiLive,
  ChatEventsApiLive,
  NoticesApiLive,
  ChatWriteApiLive,
  RealtimeApiLive,
  ChatWebhooksApiLive.pipe(Layer.provide(SlackLinksLive)),
  GithubWebhooksApiLive,
  LinearWebhooksApiLive,
  WebhooksApiLive,
  OpenGraphApiLive
);

const ApiLive = Layer.mergeAll(
  HttpApiBuilder.api(AvazalApi).pipe(
    Layer.provide(GroupsLive),
    Layer.provide(
      Layer.mergeAll(
        AuthenticationLive,
        FeatureAccessLive,
        PrincipalAuthenticationLive
      )
    ),
    Layer.provide(Layer.merge(WorkspaceFeaturesLive, SseSessionsLive))
  ),
  HttpServer.layerContext,
  HttpApiBuilder.Router.Live,
  HttpApiBuilder.Middleware.layer
);

type PublicAppServices = Effect.Effect.Context<
  ReturnType<typeof makePublicApp>
>;

const isPublicPath = (pathname: string) =>
  pathname === OPENAPI_PATH ||
  pathname === API_REFERENCE_PATH ||
  OPERATION_PATH.test(pathname);

export const makeDashboardApp = Effect.gen(function* () {
  const context = yield* Layer.build(ApiLive);
  const heavyGate = yield* makeHeavyGate();
  const streamThrottle = yield* streamThrottleFromConfig;
  return yield* Effect.gen(function* () {
    const app = errorEnvelope(
      serverTiming(streamThrottle(heavyGate(yield* HttpApiBuilder.httpApp)))
    );
    const runtime =
      yield* Effect.runtime<HttpRouter.HttpRouter.DefaultServices>();
    return {
      app: Effect.provide(app, context),
      handler: HttpApp.toWebHandlerRuntime(runtime)(app),
    };
  }).pipe(Effect.provide(context));
});

export const makeApiHandler = Effect.gen(function* () {
  const authConfig = yield* AuthConfig;
  const dashboard = yield* makeDashboardApp;
  const scope = yield* Effect.scope;
  const runtime = yield* Effect.runtime<PublicAppServices>();
  const publicApps = yield* Effect.cached(
    Effect.promise(() =>
      Promise.all([
        import("../public/public-api"),
        import("../public/mcp/mcp-handler"),
      ])
    ).pipe(
      Effect.flatMap(([{ makePublicApp }, { makeMcpHandler }]) =>
        Effect.map(makePublicApp(dashboard.app), (publicApi) => ({
          publicApi,
          mcp: makeMcpHandler(publicApi, authConfig),
        }))
      ),
      Scope.extend(scope)
    )
  );
  const loadPublicApps = () => Runtime.runPromise(runtime, publicApps);
  const publicApi = async (request: Request) =>
    (await loadPublicApps()).publicApi(request);
  const mcp = async (request: Request) => (await loadPublicApps()).mcp(request);
  return (request: Request) => {
    const { pathname } = new URL(request.url);
    if (pathname === MCP_PATH) {
      return mcp(request);
    }
    const poll = request.method === "GET" && pathname === RUN_STATUS_PATH;
    if (poll || (request.method === "POST" && OPERATION_PATH.test(pathname))) {
      return publicApi(request)
        .catch((error: unknown) =>
          Runtime.runSync(runtime)(unhandledResponse(error))
        )
        .then(addPublicErrorCode)
        .then((response) => {
          if (poll) {
            response.headers.set("cache-control", "no-store");
          }
          return response;
        });
    }
    return isPublicPath(pathname)
      ? publicApi(request)
      : dashboard.handler(request);
  };
});

export type ApiHandler = Effect.Effect.Success<typeof makeApiHandler>;
