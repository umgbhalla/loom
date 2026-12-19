import { expect } from "bun:test";
import { ChatProviders } from "@avazal/chat/ports/chat-provider";
import { Database } from "@avazal/db/client";
import {
  chatMessage,
  chatReaction,
  member,
  organization,
  user,
} from "@avazal/db/schema";
import { plain } from "@avazal/fixtures/chat-board-builders";
import { signUp } from "@avazal/testing/auth-session";
import { it } from "@avazal/testing/effect-test";
import { and, eq } from "drizzle-orm";
import { Effect, Layer } from "effect";
import { apiClient, UnusedPushVerifier } from "../../../tests/api-client";
import { conversationNamed } from "../../../tests/chat/chat-read-harness";
import { json, uploadForm } from "../../../tests/chat/chat-write-harness";
import {
  API_ORIGIN,
  authSession,
  servicesHarness,
  TEST_OUTBOX_CONFIG,
} from "../../../tests/worker/worker-harness";
import { makeFetch } from "../../app";

const LocalHarness = servicesHarness(
  { enabled: false },
  TEST_OUTBOX_CONFIG,
  true
).pipe(Layer.provideMerge(UnusedPushVerifier));

const connect = (name: string) =>
  Effect.gen(function* () {
    const session = yield* authSession;
    expect((yield* signUp(session, `${name}@local.avazal`)).status).toBe(200);
    const call = yield* apiClient(session);
    const response = yield* call("/v1/chat/workspaces");
    expect(response.status).toBe(200);
    expect(response.body).toHaveLength(1);
    const [connection] = response.body;
    expect(connection.workspace.provider).toBe("local");
    expect(connection.workspace.name).toBe("loom");
    return { session, call, connection };
  });

const legacyWorkspace = "personal-local-before-shared-chat";
const pathOf = (conversationId: string) =>
  `/v1/chat/conversations/${conversationId}`;

it.live(LocalHarness, 180_000)("local chat provider", (it) => {
  it.effect(
    "settles concurrent first sign-ins in one workspace with one owner",
    () =>
      Effect.gen(function* () {
        const [one, two] = yield* Effect.all(
          [connect("first-local"), connect("second-local")],
          { concurrency: 2 }
        );
        expect(one.connection.workspace.id).toBe(two.connection.workspace.id);
        const db = yield* Database;
        const roles = yield* Effect.promise(() =>
          db
            .select({ role: member.role })
            .from(member)
            .innerJoin(organization, eq(organization.id, member.organizationId))
            .innerJoin(user, eq(user.id, member.userId))
            .where(eq(organization.slug, "local"))
        );
        expect(roles.map(({ role }) => role).sort()).toEqual([
          "member",
          "owner",
        ]);
      }).pipe(Effect.scoped)
  );

  it.effect(
    "stores sends, thread replies, edits, deletes, and idempotent reactions",
    () =>
      Effect.gen(function* () {
        const providers = yield* ChatProviders;
        expect(providers.registered).toContain("local");
        const a = yield* connect("zeus");
        const b = yield* connect("ada");
        expect(a.connection.workspace.id).toBe(b.connection.workspace.id);
        const general = yield* conversationNamed(
          a.call,
          a.connection.workspace.id,
          "general"
        );
        expect(
          yield* conversationNamed(b.call, b.connection.workspace.id, "general")
        ).toBe(general);

        const messages = `${pathOf(general)}/messages`;
        const content = plain("Local channel message");
        const sent = yield* a.call(messages, json("POST", { content }));
        expect(sent.status).toBe(201);
        expect(sent.body.author).toEqual({
          _tag: "Member",
          memberId: a.connection.account.memberId,
        });
        expect(sent.body.content).toEqual(content);

        const replyText = plain("Local thread reply");
        const reply = yield* b.call(
          messages,
          json("POST", { content: replyText, threadRootId: sent.body.id })
        );
        expect(reply.status).toBe(201);
        expect(reply.body.thread.rootId).toBe(sent.body.id);
        const root = `${messages}/${sent.body.id}`;
        const thread = yield* a.call(`${root}/replies`);
        expect(thread.status).toBe(200);
        expect(
          thread.body.replies.some(
            (entry: { id: string }) => entry.id === reply.body.id
          )
        ).toBe(true);

        const edited = yield* a.call(
          root,
          json("PATCH", { content: plain("Edited in local chat") })
        );
        expect(edited.status).toBe(200);
        expect(edited.body.content).toEqual(plain("Edited in local chat"));
        expect(Date.parse(edited.body.editedAt)).toBeGreaterThan(0);

        const reaction = `${root}/reactions/rocket`;
        expect((yield* b.call(reaction, json("PUT"))).status).toBe(204);
        expect((yield* b.call(reaction, json("PUT"))).status).toBe(204);
        const db = yield* Database;
        const matching = () =>
          db
            .select()
            .from(chatReaction)
            .where(
              and(
                eq(chatReaction.conversationId, general),
                eq(chatReaction.messageId, sent.body.id)
              )
            );
        expect(
          (yield* Effect.promise(matching)).map((row) => row.memberExternalId)
        ).toEqual([b.connection.account.memberId]);
        expect((yield* b.call(reaction, json("DELETE"))).status).toBe(204);
        expect(yield* Effect.promise(matching)).toEqual([]);

        expect((yield* b.call(root, json("DELETE"))).status).toBe(422);
        expect((yield* a.call(root, json("DELETE"))).status).toBe(204);
        const [row] = yield* Effect.promise(() =>
          db
            .select({
              deletedAt: chatMessage.deletedAt,
            })
            .from(chatMessage)
            .where(
              and(
                eq(chatMessage.conversationId, general),
                eq(chatMessage.externalId, sent.body.id)
              )
            )
        );
        expect(row?.deletedAt).toBeInstanceOf(Date);
      }).pipe(Effect.scoped)
  );

  it.effect(
    "keeps channel membership and attached bytes in the shared stores",
    () =>
      Effect.gen(function* () {
        const owner = yield* connect("local-owner");
        const guest = yield* connect("local-member");
        const workspace = owner.connection.workspace.id;
        const guestId = guest.connection.account.memberId;
        const privateChannel = yield* owner.call(
          `/v1/chat/workspaces/${workspace}/conversations`,
          json("POST", { name: "local-private", private: true })
        );
        expect(privateChannel.status).toBe(201);
        const path = pathOf(privateChannel.body.id);
        expect((yield* guest.call(path)).status).toBe(404);
        const invited = yield* owner.call(
          `${path}/members`,
          json("POST", { memberIds: [guestId] })
        );
        expect(invited.status).toBe(200);
        expect(
          invited.body.members.map(
            (person: { externalId: string }) => person.externalId
          )
        ).toContain(guestId);
        expect((yield* guest.call(path)).status).toBe(200);

        const form = new FormData();
        form.set(
          "file",
          new File(["Local attachment bytes"], "local.txt", {
            type: "text/plain",
          })
        );
        const uploaded = yield* uploadForm(owner.session, workspace, form);
        expect(uploaded.status).toBe(201);
        const file = uploaded.body.fileId;
        const fetch = yield* makeFetch;
        const download = () =>
          Effect.promise(() =>
            fetch(
              new Request(
                `${API_ORIGIN}/v1/chat/workspaces/${workspace}/files/${encodeURIComponent(file)}?variant=full`,
                {
                  headers: { cookie: guest.session.jar.header() },
                }
              )
            )
          );
        expect((yield* download()).status).toBe(404);
        expect(
          (yield* owner.call(
            `${path}/messages`,
            json("POST", { content: plain("Here is a file"), fileIds: [file] })
          )).status
        ).toBe(201);
        const response = yield* download();
        expect(response.status).toBe(200);
        expect(yield* Effect.promise(() => response.text())).toBe(
          "Local attachment bytes"
        );
        expect(
          (yield* owner.call(`${path}/members/${guestId}`, json("DELETE")))
            .status
        ).toBe(200);
        expect((yield* guest.call(path)).status).toBe(404);
        expect((yield* download()).status).toBe(404);
      }).pipe(Effect.scoped)
  );
  it.effect(
    "keeps a legacy personal workspace accessible and defaults new sessions to loom",
    () =>
      Effect.gen(function* () {
        const { connection, session } = yield* connect("legacy-person");
        const db = yield* Database;
        const personId = connection.account.memberId;
        const now = new Date();
        yield* Effect.promise(() =>
          db.transaction(async (tx) => {
            await tx.insert(organization).values({
              id: legacyWorkspace,
              slug: legacyWorkspace,
              name: "Local",
              createdAt: now,
            });
            await tx.insert(member).values({
              id: legacyWorkspace,
              organizationId: legacyWorkspace,
              userId: personId,
              role: "owner",
              createdAt: now,
            });
            await tx
              .update(user)
              .set({ emailVerified: false })
              .where(eq(user.id, personId));
          })
        );
        const returning = yield* authSession;
        const login = yield* Effect.promise(() =>
          returning.post("/api/auth/sign-in/email", {
            email: "legacy-person@local.avazal",
            password: "correct-horse-battery",
          })
        );
        expect(login.status).toBe(200);
        const call = yield* apiClient(returning);
        const signedIn = yield* Effect.promise(async () =>
          (await returning.get("/api/auth/get-session")).json()
        );
        expect(signedIn.user.emailVerified).toBe(true);
        expect((yield* call("/v1/chat/workspaces")).body[0].workspace.id).toBe(
          connection.workspace.id
        );
        const select = yield* Effect.promise(() =>
          session.post("/api/auth/organization/set-active", {
            organizationId: legacyWorkspace,
          })
        );
        expect(select.status).toBe(200);
        const legacyCall = yield* apiClient(session);
        const [personal] = (yield* legacyCall("/v1/chat/workspaces")).body;
        expect(personal.workspace.name).toBe("Local");
        expect(personal.workspace.provider).toBe("local");
        expect(
          yield* conversationNamed(legacyCall, personal.workspace.id, "general")
        ).toBeDefined();
      }).pipe(Effect.scoped)
  );
});
