import {
  type AccountsConfigShape,
  accountsConfig,
} from "@avazal/accounts/accounts-config";
import { optionalRedacted, optionalString, slackApiUrl } from "@avazal/config";
import {
  type PublicOrigins,
  PublicOriginsConfig,
} from "@avazal/schema/public/origins";
import { Config, Context, Layer, Option, Redacted } from "effect";
import { SLACK_OPENID_DISCOVERY_URL } from "./connections/slack-signin-claims";

const DEV_ACCOUNTS = {
  url: "http://localhost:3005",
  trustedOrigins: ["http://localhost:3005", "http://localhost:3007"],
};

const oauthProvider = (prefix: string) =>
  Config.all({
    clientId: optionalString(`${prefix}_CLIENT_ID`),
    clientSecret: optionalRedacted(`${prefix}_CLIENT_SECRET`),
  }).pipe(Config.map(Option.all));

const googleSignInCredentials = Config.all({
  clientId: Config.option(Config.string("GOOGLE_SIGN_IN_CLIENT_ID")),
  clientSecret: Config.option(Config.redacted("GOOGLE_SIGN_IN_CLIENT_SECRET")),
}).pipe(
  Config.validate({
    message:
      "GOOGLE_SIGN_IN_CLIENT_ID and GOOGLE_SIGN_IN_CLIENT_SECRET must both be unset or both be non-empty.",
    validation: ({ clientId, clientSecret }) =>
      (Option.isNone(clientId) && Option.isNone(clientSecret)) ||
      (Option.exists(clientId, (value) => value.trim().length > 0) &&
        Option.exists(
          clientSecret,
          (value) => Redacted.value(value).trim().length > 0
        )),
  }),
  Config.map(Option.all)
);

interface OAuthProviderCredentials {
  readonly clientId: string;
  readonly clientSecret: Redacted.Redacted<string>;
}

export interface GithubConnectConfig extends OAuthProviderCredentials {
  readonly redirectUrl?: string | undefined;
}

interface GoogleSignInConfig extends OAuthProviderCredentials {
  readonly redirectUri?: string | undefined;
}

export interface GmailOAuthConfig extends OAuthProviderCredentials {
  readonly authorizationUrl: string;
  readonly tokenUrl: string;
  readonly userInfoUrl: string;
}

export interface SlackOAuthConfig extends OAuthProviderCredentials {
  readonly apiUrl: string;
  readonly authorizationUrl: string;
  readonly openIdDiscoveryUrl?: string | undefined;
  readonly redirectUrl?: string | undefined;
  readonly tokenUrl: string;
}

export interface AuthConfigShape extends AccountsConfigShape {
  readonly chatLocal?: boolean | undefined;
  readonly github: OAuthProviderCredentials | undefined;
  readonly githubConnect?: GithubConnectConfig | undefined;
  readonly gmail: GmailOAuthConfig | undefined;
  readonly google: GoogleSignInConfig | undefined;
  readonly localWorkspaceName?: string | undefined;
  readonly origins: PublicOrigins;
  readonly passwordSignIn?: boolean | undefined;
  readonly slack?: SlackOAuthConfig | undefined;
}

export class AuthConfig extends Context.Tag("@avazal/auth/AuthConfig")<
  AuthConfig,
  AuthConfigShape
>() {}

const gmailEndpoints = Config.all({
  authorizationUrl: Config.string("GMAIL_AUTHORIZATION_URL").pipe(
    Config.withDefault("https://accounts.google.com/o/oauth2/v2/auth")
  ),
  tokenUrl: Config.string("GMAIL_TOKEN_URL").pipe(
    Config.withDefault("https://oauth2.googleapis.com/token")
  ),
  userInfoUrl: Config.string("GMAIL_USERINFO_URL").pipe(
    Config.withDefault("https://openidconnect.googleapis.com/v1/userinfo")
  ),
});

const slackEndpoints = Config.all({
  apiUrl: slackApiUrl,
  authorizationUrl: Config.string("SLACK_AUTHORIZATION_URL").pipe(
    Config.withDefault("https://slack.com/oauth/v2/authorize")
  ),
  tokenUrl: Config.string("SLACK_TOKEN_URL").pipe(
    Config.withDefault("https://slack.com/api/oauth.v2.access")
  ),
  openIdDiscoveryUrl: Config.string("SLACK_OPENID_DISCOVERY_URL").pipe(
    Config.withDefault(SLACK_OPENID_DISCOVERY_URL)
  ),
  redirectUrl: optionalString("SLACK_REDIRECT_URL").pipe(
    Config.map(Option.getOrUndefined)
  ),
});

export const AuthConfigLive = Layer.effect(
  AuthConfig,
  Config.all({
    accounts: accountsConfig(DEV_ACCOUNTS),
    github: oauthProvider("GITHUB").pipe(Config.map(Option.getOrUndefined)),
    githubConnect: Config.all({
      credentials: oauthProvider("GITHUB_APP"),
      redirectUrl: optionalString("GITHUB_APP_REDIRECT_URL"),
    }).pipe(
      Config.map(({ credentials, redirectUrl }) =>
        Option.getOrUndefined(
          Option.map(credentials, (value) => ({
            ...value,
            redirectUrl: Option.getOrUndefined(redirectUrl),
          }))
        )
      )
    ),
    origins: PublicOriginsConfig,
    chatLocal: Config.boolean("CHAT_LOCAL").pipe(Config.withDefault(false)),
    localWorkspaceName: Config.string("LOCAL_WORKSPACE_NAME").pipe(
      Config.withDefault("loom"),
      Config.map((name) => name.trim() || "loom")
    ),
    passwordSignIn: Config.boolean("AUTH_PASSWORD_SIGN_IN").pipe(
      Config.withDefault(false)
    ),
    google: Config.all({
      credentials: Config.all([
        googleSignInCredentials,
        oauthProvider("GOOGLE"),
      ]).pipe(
        Config.map(([dedicated, legacy]) =>
          Option.orElse(dedicated, () => legacy)
        )
      ),
      redirectUri: optionalString("GOOGLE_REDIRECT_URI"),
    }).pipe(
      Config.map(({ credentials, redirectUri }) =>
        Option.getOrUndefined(
          Option.map(credentials, (value) => ({
            ...value,
            redirectUri: Option.getOrUndefined(redirectUri),
          }))
        )
      )
    ),
    gmail: Config.all({
      credentials: oauthProvider("GOOGLE"),
      endpoints: gmailEndpoints,
    }).pipe(
      Config.map(({ credentials, endpoints }) =>
        Option.getOrUndefined(
          Option.map(credentials, (value) => ({ ...value, ...endpoints }))
        )
      )
    ),
    slack: Config.all({
      credentials: oauthProvider("SLACK"),
      endpoints: slackEndpoints,
    }).pipe(
      Config.map(({ credentials, endpoints }) =>
        Option.getOrUndefined(
          Option.map(credentials, (value) => ({ ...value, ...endpoints }))
        )
      )
    ),
  }).pipe(Config.map(({ accounts, ...rest }) => ({ ...accounts, ...rest })))
);
