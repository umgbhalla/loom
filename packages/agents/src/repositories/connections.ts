import { SealedTables } from "@avazal/crypto/sealing/sealed-tables";
import { Database } from "@avazal/db/client";
import { agentConnection, agentDevice } from "@avazal/db/schema";
import {
  clientOf,
  issuedToken,
  type OAuthTokens,
} from "@avazal/harnesses/client-of";
import type { HarnessClient } from "@avazal/harnesses/harness";
import { rejected } from "@avazal/harnesses/harness-error";
import type { AgentRejected } from "@avazal/harnesses/schema/agent-rejected";
import type { HarnessId } from "@avazal/harnesses/schema/harness";
import type { Secret } from "@avazal/harnesses/schema/secret";
import {
  type ConnectionAccessKind,
  PERSONAL_ONLY,
} from "@avazal/schema/agents/connections/access";
import type {
  AuthorizeInput,
  ConnectInput,
  Connection,
  ConnectionStatus,
} from "@avazal/schema/agents/connections/connection";
import {
  harnessOfKey,
  harnessOfProvider,
} from "@avazal/schema/agents/connections/providers";
import { HARNESS_INFO } from "@avazal/schema/agents/runs/catalog";
import {
  ConnectionNotFound,
  KeyNotRecognised,
  type OAuthUnsupported,
} from "@avazal/schema/agents/runs/errors";
import { AgentConnectionId } from "@avazal/schema/agents/runs/ids";
import { KEY_AGENT_NAMES } from "@avazal/schema/agents/runs/routes";
import { makeBrandedId } from "@avazal/schema/ids/make-id";
import type { Member } from "@avazal/schema/principal";
import { HttpClient } from "@effect/platform";
import {
  and,
  asc,
  eq,
  getTableColumns,
  notInArray,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import {
  Array as Arr,
  Clock,
  Context,
  Effect,
  Layer,
  Match,
  type Option,
  Redacted,
} from "effect";
import { deviceClient } from "../harness/device/device-client";
import { RepoAccess, usesRepos } from "../ports/repo-access";
import { Harnesses } from "../services/harnesses";
import {
  type ConnectionRow,
  type DeviceSeen,
  keyHint,
  viewOf,
} from "./connection-rows";
import { makeConnectionTokens } from "./connection-tokens";
import { DeviceCommands, DeviceCommandsLive } from "./device-commands";
import { type DeviceRow, DevicesLive, isOnline } from "./devices";
import { makeLinkDevice } from "./link-device";
import {
  OAuthFlows,
  OAuthFlowsLive,
  type OAuthFlowsShape,
} from "./oauth-flows";
import { SealedConnections } from "./sealed-rows";

export interface Resolved {
  readonly client: HarnessClient;
  readonly connection: Connection;
}

export interface Holder {
  readonly organizationId: string;
  readonly userId: string;
}

export interface ConnectionsShape {
  readonly authorize: (
    member: Member,
    input: AuthorizeInput,
    redirectUri: string
  ) => Effect.Effect<
    { readonly url: string },
    OAuthUnsupported | AgentRejected
  >;
  readonly connect: (
    member: Member,
    input: ConnectInput
  ) => Effect.Effect<Connection, KeyNotRecognised | AgentRejected>;
  readonly list: (holder: Holder) => Effect.Effect<readonly Connection[]>;
  readonly mark: (id: string, status: ConnectionStatus) => Effect.Effect<void>;
  readonly open: (
    organizationId: string,
    id: string
  ) => Effect.Effect<Option.Option<Resolved>>;
  readonly openAll: (
    holder: Holder,
    harness: HarnessId
  ) => Effect.Effect<readonly Resolved[]>;
  readonly remove: (
    member: Member,
    id: AgentConnectionId
  ) => Effect.Effect<void, ConnectionNotFound>;
  readonly resolve: (
    holder: Holder,
    id: AgentConnectionId
  ) => Effect.Effect<Resolved, ConnectionNotFound>;
}

export class Connections extends Context.Tag("@avazal/agents/Connections")<
  Connections,
  ConnectionsShape
>() {}

const notFound = () =>
  new ConnectionNotFound({
    message: "No agent connection with that id is yours.",
  });

const { secret: _secret, ...listed } = getTableColumns(agentConnection);

const MAX_OPEN = 20;

interface Routed {
  readonly harness: HarnessId;
  readonly hint: string;
  readonly scopes: readonly string[] | null;
  readonly secret: Secret;
  readonly shared?: boolean;
}

const ACCESS_OF_SECRET = {
  Key: "key",
  OAuth: "oauth",
  Routine: "routine",
} as const satisfies Record<Secret["_tag"], ConnectionAccessKind>;

const inputRoute = (
  flows: OAuthFlowsShape,
  member: Member,
  input: Exclude<ConnectInput, { _tag: "LinkDevice" }>
) =>
  Match.valueTags(input, {
    PasteKey: ({ key, shared }) =>
      Effect.map(
        Effect.orElseFail(
          harnessOfKey(key),
          () =>
            new KeyNotRecognised({
              message: `That key is not a ${KEY_AGENT_NAMES} key. Check you copied the whole key.`,
            })
        ),
        (harness): Routed => ({
          harness,
          hint: keyHint(key),
          scopes: null,
          secret: { _tag: "Key", key: Redacted.make(key) },
          shared,
        })
      ),
    PasteRoutine: ({ fireUrl, token }) =>
      Effect.succeed<Routed>({
        harness: "claude",
        hint: "",
        scopes: null,
        secret: { _tag: "Routine", fireUrl, token },
      }),
    OAuthCallback: ({ state, code }) =>
      Effect.map(
        flows.exchange(member, state, code),
        ({ provider, secret, scopes, shared }): Routed => ({
          harness: harnessOfProvider(provider),
          hint: "",
          scopes,
          secret,
          shared,
        })
      ),
  });

const visibleTo = (holder: Holder) =>
  and(
    eq(agentConnection.organizationId, holder.organizationId),
    or(
      eq(agentConnection.ownerUserId, holder.userId),
      eq(agentConnection.shared, true)
    )
  );

const usableBy = (holder: Holder) =>
  and(
    visibleTo(holder),
    or(
      eq(agentConnection.ownerUserId, holder.userId),
      notInArray(agentConnection.accessKind, [...PERSONAL_ONLY])
    )
  );

const onDevice = eq(agentConnection.deviceId, agentDevice.id);

export const ConnectionsLive = Layer.effect(
  Connections,
  Effect.gen(function* () {
    const db = yield* Database;
    const sealed = yield* SealedTables;
    const harnesses = yield* Harnesses;
    const commands = yield* DeviceCommands;
    const flows = yield* OAuthFlows;
    const repos = yield* RepoAccess;
    const http = yield* HttpClient.HttpClient;
    const tokens = yield* makeConnectionTokens;
    const linkDevice = yield* makeLinkDevice;
    const now = Effect.map(Clock.currentTimeMillis, (ms) => new Date(ms));

    const seen = (device: DeviceRow | null, at: Date): DeviceSeen | null =>
      device === null ? null : { row: device, online: isOnline(device, at) };

    const select = (where: SQL | undefined) =>
      Effect.promise(() =>
        db
          .select({ connection: listed, device: agentDevice })
          .from(agentConnection)
          .leftJoin(agentDevice, onDevice)
          .where(where)
          .orderBy(asc(agentConnection.createdAt))
      );

    const httpClientFor = (
      harness: HarnessId,
      secret: Secret,
      oauth: OAuthTokens
    ) =>
      harnesses.get(harness).pipe(
        Effect.orDieWith(() => new Error(`harness ${harness} is off`)),
        Effect.flatMap((found) => clientOf(found, secret, oauth)),
        Effect.provideService(HttpClient.HttpClient, http)
      );

    const clientFor = (
      connection: Connection,
      row: ConnectionRow & { readonly secret: Secret | null },
      device: DeviceRow | null
    ) => {
      if (connection.access._tag === "Device" && device !== null) {
        return Effect.succeed(
          deviceClient(device, connection.access.cli, commands)
        );
      }
      return row.secret === null
        ? Effect.die(new Error(`connection ${connection.id} has no secret`))
        : httpClientFor(connection.harness, row.secret, tokens.tokenOf(row));
    };

    const openRows = (
      organizationId: string,
      where: SQL | undefined,
      limit: number,
      first: readonly SQL[] = []
    ) =>
      Effect.gen(function* () {
        const rows = yield* Effect.promise(() =>
          db
            .select({ connection: agentConnection, device: agentDevice })
            .from(agentConnection)
            .leftJoin(agentDevice, onDevice)
            .where(
              and(eq(agentConnection.organizationId, organizationId), where)
            )
            .orderBy(...first, asc(agentConnection.createdAt))
            .limit(limit)
        );
        const opened = yield* sealed.open(
          SealedConnections,
          rows.map(({ connection }) => connection)
        );
        const at = yield* now;
        return yield* Effect.forEach(opened, (row, index) => {
          const device = rows[index]?.device ?? null;
          const connection = viewOf(row, row.ownerUserId, seen(device, at));
          return Effect.map(
            clientFor(connection, row, device),
            (client): Resolved => ({ connection, client })
          );
        });
      });

    const openRow = (organizationId: string, where: SQL | undefined) =>
      Effect.map(openRows(organizationId, where, 1), Arr.head);

    const insert = Effect.fn("Connections.insert")(function* (
      member: Member,
      { harness, secret, hint, scopes, shared }: Routed
    ) {
      const client = yield* httpClientFor(harness, secret, issuedToken);
      const probe = yield* Effect.mapError(client.probe, rejected);
      const accessKind = ACCESS_OF_SECRET[secret._tag];
      const targets = usesRepos(harnesses.get(harness))
        ? yield* repos.targets(member.organizationId)
        : probe.targets;
      const id = yield* makeBrandedId(AgentConnectionId, "acred");
      const at = yield* now;
      const row = {
        id,
        organizationId: member.organizationId,
        ownerUserId: member.userId,
        provider: HARNESS_INFO[harness].provider,
        accessKind,
        label: HARNESS_INFO[harness].name,
        principal: probe.principal,
        hint,
        shared: shared === true && !PERSONAL_ONLY.has(accessKind),
        status: "ok",
        targets,
        scopes: scopes === null ? null : [...scopes],
        expiresAt: secret._tag === "OAuth" ? secret.expiresAt : null,
        deviceId: null,
        createdAt: at,
        updatedAt: at,
      };
      const [sealedRow] = yield* sealed.seal(SealedConnections, [
        { ...row, secret },
      ]);
      if (sealedRow === undefined) {
        return yield* Effect.die(new Error("sealing returned no row"));
      }
      yield* Effect.promise(() => db.insert(agentConnection).values(sealedRow));
      return viewOf(row, member.userId);
    });

    return Connections.of({
      list: (member) =>
        Effect.zipWith(select(visibleTo(member)), now, (rows, at) =>
          rows.map(({ connection, device }) =>
            viewOf(connection, member.userId, seen(device, at))
          )
        ).pipe(Effect.withSpan("Connections.list")),
      authorize: (member, input, redirectUri) =>
        flows.begin(member, input, redirectUri).pipe(
          Effect.withSpan("Connections.authorize", {
            attributes: { provider: input.provider },
          })
        ),
      connect: (member, input) =>
        input._tag === "LinkDevice"
          ? linkDevice(member, input.deviceId, input.cli)
          : Effect.flatMap(inputRoute(flows, member, input), (routed) =>
              insert(member, routed)
            ),
      remove: (member, id) =>
        Effect.promise(() =>
          db
            .delete(agentConnection)
            .where(
              and(
                eq(agentConnection.organizationId, member.organizationId),
                eq(agentConnection.ownerUserId, member.userId),
                eq(agentConnection.id, id)
              )
            )
            .returning({ id: agentConnection.id })
        ).pipe(
          Effect.filterOrFail(Arr.isNonEmptyReadonlyArray, notFound),
          Effect.asVoid,
          Effect.withSpan("Connections.remove")
        ),
      resolve: (holder, id) =>
        openRow(
          holder.organizationId,
          and(eq(agentConnection.id, id), usableBy(holder))
        ).pipe(
          Effect.flatten,
          Effect.orElseFail(notFound),
          Effect.annotateLogs({ connectionId: id }),
          Effect.withSpan("Connections.resolve")
        ),
      openAll: (holder, harness) =>
        openRows(
          holder.organizationId,
          and(
            visibleTo(holder),
            eq(agentConnection.provider, HARNESS_INFO[harness].provider),
            eq(agentConnection.status, "ok")
          ),
          MAX_OPEN,
          [sql`${agentConnection.ownerUserId} = ${holder.userId} desc`]
        ).pipe(Effect.withSpan("Connections.openAll")),
      open: (organizationId, id) =>
        openRow(organizationId, eq(agentConnection.id, id)).pipe(
          Effect.withSpan("Connections.open")
        ),
      mark: (id, status) =>
        Effect.flatMap(now, (at) =>
          Effect.promise(() =>
            db
              .update(agentConnection)
              .set({ status, updatedAt: at })
              .where(eq(agentConnection.id, id))
          )
        ).pipe(Effect.asVoid, Effect.withSpan("Connections.mark")),
    });
  })
).pipe(
  Layer.provide(OAuthFlowsLive),
  Layer.provideMerge(Layer.mergeAll(DevicesLive, DeviceCommandsLive))
);
