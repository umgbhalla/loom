import { accountsConfigLayer } from "@avazal/accounts/accounts-config";
import { LEDGER_API_URL, MCP_PATH } from "@avazal/ledger/api/endpoints";
import { Config, ConfigProvider, Context, Effect, Layer } from "effect";

export const SITE_ORIGIN = "https://www.avazal.com";
export const RESOURCE_METADATA_PATH = `/.well-known/oauth-protected-resource${MCP_PATH}`;

export const LEDGER_PATH = "/api/ledger";
export const AUTH_PATH = `${LEDGER_PATH}/auth`;
export const AUTH_SERVER_METADATA_PATH = `/.well-known/oauth-authorization-server${AUTH_PATH}`;

const SHARED_KEYS: ReadonlySet<string> = new Set([
  "ANTHROPIC_API_KEY",
  "BETTER_AUTH_SECRET",
  "BUILD_REVISION",
  "CONTEXT_API_KEY",
  "DATA_KMS_KEY_ID",
  "LOCAL_DATA_MASTER_KEY",
  "NODE_ENV",
  "TYPESAFE_API_KEY",
]);

const ledgerKey = (name: string) =>
  SHARED_KEYS.has(name) || name.startsWith("AWS_") || name.startsWith("LEDGER_")
    ? name
    : `LEDGER_${name}`;

export const withLedgerConfig = <A, E, R>(layer: Layer.Layer<A, E, R>) =>
  Layer.fresh(layer).pipe(
    Layer.locallyEffect((build) =>
      Effect.configProviderWith((provider) =>
        Effect.withConfigProvider(
          build,
          ConfigProvider.mapInputPath(provider, ledgerKey)
        )
      )
    )
  );

export interface LedgerApiConfigShape {
  readonly apiUrl: string;
  readonly resource: string;
  readonly resourceMetadata: string;
}

export class LedgerApiConfig extends Context.Tag(
  "@avazal/ledger-api/LedgerApiConfig"
)<LedgerApiConfig, LedgerApiConfigShape>() {}

const ledgerApiConfig = Config.url("API_URL").pipe(
  Config.withDefault(new URL(LEDGER_API_URL)),
  Config.map(
    ({ origin }): LedgerApiConfigShape => ({
      apiUrl: origin,
      resource: `${origin}${MCP_PATH}`,
      resourceMetadata: `${origin}${RESOURCE_METADATA_PATH}`,
    })
  )
);

export const LedgerApiConfigLive = Layer.effect(
  LedgerApiConfig,
  ledgerApiConfig
);

export const LedgerAccountsConfigLive = accountsConfigLayer({
  url: SITE_ORIGIN,
  trustedOrigins: [SITE_ORIGIN],
});
