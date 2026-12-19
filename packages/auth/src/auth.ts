import { AccountsConfig } from "@avazal/accounts/accounts-config";
import { createAccounts } from "@avazal/accounts/create-accounts";
import { existingMember } from "@avazal/accounts/organizations/member-rows";
import { Billing } from "@avazal/billing/ports/billing";
import { BrandLookup } from "@avazal/brand/brand-lookup";
import { Database } from "@avazal/db/client";
import { schema } from "@avazal/db/schema";
import { Email } from "@avazal/email";
import { ac, roles } from "@avazal/schema/access/org-permissions";
import {
  DESKTOP_SCHEME,
  DEV_DESKTOP_SCHEME,
} from "@avazal/schema/desktop/bridge";
import { SIGN_IN_RESULT_PATH } from "@avazal/schema/errors";
import { isLocalUsernameEmail } from "@avazal/schema/local-username";
import { scopesFor } from "@avazal/schema/providers/capability";
import { apiOriginsOf } from "@avazal/schema/public/origins";
import { WORKSPACE_PATHS } from "@avazal/schema/public/workspace-path";
import { apiKey } from "@better-auth/api-key";
import { electron } from "@better-auth/electron";
import type { BetterAuthOptions } from "better-auth";
import { APIError } from "better-auth/api";
import {
  genericOAuth,
  multiSession,
  oneTimeToken,
  organization,
} from "better-auth/plugins";
import { eq } from "drizzle-orm";
import {
  Context,
  Effect,
  Layer,
  Option,
  Redacted,
  Runtime,
  Schema,
} from "effect";
import { AccountHooks, LinkRejected } from "./account-hooks";
import { AGENT_KEY_PATHS, agentKeyOptions } from "./agents/agent-key-options";
import { deleteSessionKeys } from "./agents/agent-key-rows";
import {
  AuthConfig,
  type AuthConfigShape,
  type GmailOAuthConfig,
} from "./config";
import {
  CHAT_PROVIDER_IDS,
  chatLinkOrigins,
  chatProviders,
} from "./connections/chat-providers";
import {
  GITHUB_CONNECT_PROVIDER_ID,
  githubConnectProvider,
  githubLinkOnly,
} from "./connections/github-provider";
import {
  gmailCredentialFields,
  guardGmailRefreshWrites,
} from "./connections/gmail-refresh-write";
import { googleIdentity } from "./connections/google-identity";
import { desktopLink } from "./desktop-link";
import { rememberDeviceSession } from "./device-session";
import { makeMemberResolver } from "./membership/ensure-membership";
import { makeLocalMemberResolver } from "./membership/local-membership";
import { MemberLifecycle } from "./membership/member-lifecycle";
import { sessionOrganizationId } from "./membership/member-queries";
import { membershipHooks } from "./membership/membership-hooks";
import { membershipPlugin } from "./membership/membership-plugin";
import { mcpIssuer } from "./oauth/mcp-provider";
import { OrganizationDeletion } from "./organizations/organization-deletion";
import { makeBrandWorkspace } from "./organizations/workspace-branding";
import { runUnwrapped } from "./run-unwrapped";

export const GMAIL_PROVIDER_ID = "gmail";
const GMAIL_SCOPES = [...scopesFor(["mail"])];
const HANDOFF_SECONDS = 600;
const MEMBERSHIP_LIMIT = 1000;

const gmailProvider = (gmail: GmailOAuthConfig) => ({
  providerId: GMAIL_PROVIDER_ID,
  clientId: gmail.clientId,
  clientSecret: Redacted.value(gmail.clientSecret),
  authorizationUrl: gmail.authorizationUrl,
  tokenUrl: gmail.tokenUrl,
  userInfoUrl: gmail.userInfoUrl,
  scopes: GMAIL_SCOPES,
  authorizationUrlParams: { include_granted_scopes: "true" },
  accessType: "offline",
  prompt: "consent" as const,
  pkce: true,
  disableSignUp: true,
  mapProfileToUser: (profile: Record<string, unknown>) => ({
    name: String(profile.name ?? profile.email ?? ""),
  }),
});

const socialSignIn = ({ github, google }: AuthConfigShape) => ({
  ...(google
    ? {
        google: {
          clientId: google.clientId,
          clientSecret: Redacted.value(google.clientSecret),
          prompt: "select_account" as const,
          ...(google.redirectUri ? { redirectURI: google.redirectUri } : {}),
        },
      }
    : {}),
  ...(github
    ? {
        github: {
          clientId: github.clientId,
          clientSecret: Redacted.value(github.clientSecret),
        },
      }
    : {}),
});

type HookContext = Parameters<
  NonNullable<
    NonNullable<
      NonNullable<
        NonNullable<BetterAuthOptions["databaseHooks"]>["account"]
      >["create"]
    >["after"]
  >
>[1];

const rejectLink = (error: unknown) =>
  new APIError("UNPROCESSABLE_ENTITY", {
    code: error instanceof LinkRejected ? error.code : "setup_failed",
    message: "The connection could not be set up",
  });

const attemptLink = (attempt: () => Promise<void>) =>
  Effect.tryPromise({ try: attempt, catch: (error) => error });

const isWrongAccount = (error: unknown) =>
  error instanceof LinkRejected && error.code === "wrong_account";

const makeAuth = Effect.gen(function* () {
  const config = yield* AuthConfig;
  const db = yield* Database;
  const email = yield* Email;
  const organizationDeletion = yield* OrganizationDeletion;
  const accountHooks = yield* AccountHooks;
  const organizationBrand = yield* BrandLookup;
  const memberLifecycle = yield* MemberLifecycle;
  const billing = yield* Billing;
  const runtime = yield* Effect.runtime<never>();
  const run = Runtime.runPromise(runtime);
  const clock = yield* Effect.clock;

  const resolveMember = makeMemberResolver(db, () => auth.api);
  const resolveLocalMember = makeLocalMemberResolver(
    db,
    () => auth.api,
    config.localWorkspaceName ?? "loom"
  );
  const linkOrganization = async (userId: string, context: HookContext) => {
    const token = await context?.getSignedCookie(
      context.context.authCookies.sessionToken.name,
      context.context.secret
    );
    const active = token
      ? await sessionOrganizationId(db, token, userId)
      : undefined;
    const resolved = await resolveMember(userId, active);
    return resolved?.organizationId;
  };

  const brandWorkspace = makeBrandWorkspace(
    organizationBrand,
    async (id, update) => {
      const context = await auth.$context;
      await context.adapter.update({
        model: "organization",
        where: [{ field: "id", value: id }],
        update,
      });
    }
  );

  const linkOrigins = {
    ...chatLinkOrigins(config),
    ...(config.githubConnect?.redirectUrl
      ? {
          [GITHUB_CONNECT_PROVIDER_ID]: new URL(
            config.githubConnect.redirectUrl
          ).origin,
        }
      : {}),
  };
  const organizations = organization({
    allowUserToCreateOrganization: async (creator) =>
      (await existingMember(db, creator.id)) !== undefined,
    disableOrganizationDeletion: true,
    membershipLimit: MEMBERSHIP_LIMIT,
    requireEmailVerificationOnInvitation: true,
    cancelPendingInvitationsOnReInvite: true,
    ac,
    roles,
    schema: {
      organization: {
        additionalFields: {
          autoJoinDomain: { type: "string", required: false, input: false },
        },
      },
    },
    sendInvitationEmail: ({ id, email: to, organization: org, inviter }) =>
      run(
        email.sendInvitation({
          email: to,
          inviterName: inviter.user.name || inviter.user.email,
          organizationName: org.name,
          url: `${config.url}${WORKSPACE_PATHS.acceptInvite}/${id}`,
        })
      ),
    organizationHooks: {
      ...membershipHooks(memberLifecycle),
      afterCreateOrganization: async ({ organization: org, user, member }) => {
        if (config.chatLocal) {
          await memberLifecycle.joined(member);
        }
        await run(
          billing.register({
            id: org.id,
            name: org.name,
            email: user.email,
          })
        );
        Runtime.runFork(runtime)(brandWorkspace(org, user.email));
      },
      beforeDeleteOrganization: ({ organization: org }) =>
        organizationDeletion.beforeDelete(org.id),
    },
  });
  const auth = yield* createAccounts({
    database: db,
    wrapAdapter: guardGmailRefreshWrites,
    schema,
    issuer: mcpIssuer(config),
    options: {
      accountAdditionalFields: gmailCredentialFields,
      trustedOrigins: [
        ...Object.values(linkOrigins),
        `${DESKTOP_SCHEME}:/`,
        `${DEV_DESKTOP_SCHEME}:/`,
      ],
      disabledPaths: [
        ...AGENT_KEY_PATHS,
        "/one-time-token/generate",
        "/one-time-token/verify",
      ],
      hooks: { before: githubLinkOnly },
      onAPIError: { errorURL: new URL(SIGN_IN_RESULT_PATH, config.url).href },
      emailAndPassword: { enabled: config.passwordSignIn === true },
      socialProviders: socialSignIn(config),
      databaseHooks: {
        user: {
          create: {
            before: async (user) =>
              config.chatLocal && isLocalUsernameEmail(user.email)
                ? { data: { ...user, emailVerified: true } }
                : undefined,
          },
          update: {
            before: (_user, context) =>
              Promise.resolve(
                context?.path === "/oauth2/callback/:providerId" &&
                  context.params?.providerId === GITHUB_CONNECT_PROVIDER_ID
                  ? false
                  : undefined
              ),
          },
        },
        account: {
          create: {
            after: (linked, context) =>
              runUnwrapped(
                attemptLink(() =>
                  accountHooks.onLinked(linked, () =>
                    linkOrganization(linked.userId, context)
                  )
                ).pipe(
                  Effect.tapError((error) =>
                    isWrongAccount(error)
                      ? Effect.promise(() =>
                          db
                            .delete(schema.account)
                            .where(eq(schema.account.id, linked.id))
                        )
                      : Effect.void
                  ),
                  Effect.mapError(rejectLink)
                ),
                runtime
              ),
          },
          update: {
            after: (account, context) =>
              runUnwrapped(
                attemptLink(() =>
                  accountHooks.onUpdated(account, () =>
                    linkOrganization(account.userId, context)
                  )
                ).pipe(Effect.mapError(rejectLink)),
                runtime
              ),
          },
          delete: { before: (account) => accountHooks.onUnlinking(account) },
        },
        session: {
          create: {
            before: async (session) => {
              const local = config.chatLocal
                ? await resolveLocalMember(session.userId)
                : undefined;
              if (local) {
                await memberLifecycle.joined({
                  organizationId: local.organizationId,
                  userId: session.userId,
                });
              }
              return {
                data: {
                  ...session,
                  activeOrganizationId:
                    local?.organizationId ??
                    (await existingMember(db, session.userId))
                      ?.organizationId ??
                    null,
                },
              };
            },
          },
          delete: {
            after: (ended) => deleteSessionKeys(db, ended.userId, ended.id),
          },
        },
      },
    },
    plugins: [
      organizations,
      genericOAuth({
        config: [
          ...(config.gmail ? [gmailProvider(config.gmail)] : []),
          ...(config.githubConnect
            ? [githubConnectProvider(config.githubConnect)]
            : []),
          ...chatProviders(config, run),
        ],
      }),
      googleIdentity,
      membershipPlugin(memberLifecycle),
      multiSession(),
      oneTimeToken({
        disableClientRequest: true,
        expiresIn: 1,
        storeToken: "hashed",
      }),
      apiKey(agentKeyOptions),
      rememberDeviceSession(),
      electron({
        cookiePrefix: "avazal",
        codeExpiresIn: HANDOFF_SECONDS,
        redirectCookieExpiresIn: HANDOFF_SECONDS,
      }),
      desktopLink({
        linkOrigins,
        now: () => clock.unsafeCurrentTimeMillis(),
        selfOrigins: apiOriginsOf(config.origins),
        providerIds: [
          GMAIL_PROVIDER_ID,
          GITHUB_CONNECT_PROVIDER_ID,
          ...CHAT_PROVIDER_IDS,
        ],
      }),
    ],
  }).pipe(Effect.provideService(AccountsConfig, config));
  return auth;
});

export type AuthInstance = Effect.Effect.Success<typeof makeAuth>;

const StoredState = Schema.parseJson(
  Schema.Struct({ errorURL: Schema.optional(Schema.String) })
);

export const consentErrorUrl = async (
  auth: Pick<AuthInstance, "$context">,
  state: string
) => {
  const context = await auth.$context;
  const stored = await context.internalAdapter.findVerificationValue(state);
  return stored
    ? Option.getOrUndefined(
        Schema.decodeUnknownOption(StoredState)(stored.value)
      )?.errorURL
    : undefined;
};

export class Auth extends Context.Tag("@avazal/auth/Auth")<
  Auth,
  AuthInstance
>() {}

export const AuthLive = Layer.effect(Auth, makeAuth);
