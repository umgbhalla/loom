import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { expectHydrated } from "../hydration";
import { sendButton, skipOnboarding, stackQuery } from "../support";

const SERVER_ERROR = /level=ERROR/;
const SEND_PATH = /\/v1\/mail\/compose\/[^/]+\/send$/;
const LANE_PORT = /^6\d{3}$/;
const filename = "local-store.bin";
const bytes = Buffer.from([0, 255, 128, 13, 10, 31, 254, 1]);
const root = fileURLToPath(new URL("../../../..", import.meta.url));

const signIn = async (page: Page) => {
  await skipOnboarding(page);
  await page.goto("/w/chat");
  const username = page.getByLabel("Username");
  await expectHydrated(username);
  await username.fill(`store-${randomUUID().slice(0, 8)}`);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(username).toBeHidden();
};

const linkFakeGmail = async (page: Page, origin: string) => {
  const link = await page.request.post("/api/auth/oauth2/link", {
    headers: { origin },
    data: { providerId: "gmail", callbackURL: `${origin}/w/inbox` },
  });
  expect(link.ok()).toBe(true);
  const { url } = (await link.json()) as { url: string };
  await page.goto(url);
  await page.waitForURL((target) => target.origin === origin);
};

const compareDownload = async (page: Page) => {
  const signed = page.waitForResponse(
    (response) =>
      new URL(response.url()).searchParams.has("grant") &&
      response.request().method() === "GET" &&
      response.url().includes("/attachments/")
  );
  const downloading = page.waitForEvent("download");
  const button = page.getByRole("button", { name: `Download ${filename}` });
  await expectHydrated(button);
  await button.click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe(filename);
  expect(await readFile(await download.path())).toEqual(bytes);
  const result = await signed;
  expect(result.status()).toBe(200);
  const invalid = new URL(result.url());
  invalid.searchParams.set("grant", "invalid");
  expect((await page.request.get(invalid.href)).status()).toBe(404);
};

const jobs = (id: string) =>
  stackQuery<{ id: string }>(
    "select id from queue_messages where queue = 'avazal-outbox' and group_id = $1",
    [id]
  );

test("a username user uploads, queues delivery and downloads across a local restart", async ({
  page,
  baseURL,
}, info) => {
  if (
    !(
      baseURL &&
      process.env.LOCAL_STATE_DIR &&
      LANE_PORT.test(process.env.LOCAL_PG_PORT ?? "") &&
      LANE_PORT.test(new URL(baseURL).port) &&
      process.env.DATABASE_URL
    )
  ) {
    throw new Error(
      "Use an isolated local stack with LOCAL_STATE_DIR, LOCAL_PG_PORT, and DATABASE_URL"
    );
  }
  await test.step("sign in with a username and connect the local mail fixture", async () => {
    await signIn(page);
    await linkFakeGmail(page, new URL(baseURL).origin);
    await page.goto("/w/inbox");
    await expect(page.getByText("Nothing needs a reply")).toBeVisible();
  });

  const subject = `Local store ${randomUUID()}`;
  await test.step("upload bytes in the composer", async () => {
    await page.keyboard.press("c");
    const to = page.getByLabel("To", { exact: true });
    await to.fill("recipient@example.test");
    await to.press("Enter");
    await page.getByPlaceholder("Subject").fill(subject);
    await page
      .getByRole("textbox", { name: "Message" })
      .fill("Local attachment test.");
    const uploaded = page.waitForResponse(
      (response) =>
        response.request().method() === "PUT" &&
        response.url().includes("/content?grant=")
    );
    await page.locator("input[type=file]").setInputFiles({
      name: filename,
      mimeType: "application/octet-stream",
      buffer: bytes,
    });
    expect((await uploaded).status()).toBe(204);
    await expect(page.getByRole("list", { name: "Attachments" })).toContainText(
      filename
    );
  });

  const outboxId =
    await test.step("observe a Postgres job and one successful outbox delivery", async () => {
      const sending = page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          SEND_PATH.test(new URL(response.url()).pathname)
      );
      await sendButton(page).click();
      const sent = await sending;
      expect(sent.status()).toBe(202);
      const { outboxId: id } = (await sent.json()) as { outboxId: string };
      expect(id).toBeTruthy();
      await expect.poll(async () => (await jobs(id)).length).toBe(1);
      await expect
        .poll(() =>
          stackQuery(
            "select status, attempts, last_error is null as clean from mail_outbox where id = $1",
            [id]
          )
        )
        .toEqual([{ status: "sent", attempts: 1, clean: true }]);
      await expect.poll(() => jobs(id)).toEqual([]);
      return id;
    });

  await test.step("reload and download the sent attachment byte for byte", async () => {
    const threads = () =>
      stackQuery<{ thread_id: string }>(
        `select m.thread_id from mail_messages m join mail_outbox o
       on m.account_id = o.account_id and m.provider_message_id = o.provider_message_id
       where o.id = $1`,
        [outboxId]
      );
    await expect
      .poll(async () => (await threads()).length, { timeout: 60_000 })
      .toBe(1);
    const [thread] = await threads();
    await page.goto(`/w/inbox?tab=other&thread=${thread?.thread_id}`);
    await expect(page.locator("[data-subject]")).toContainText(subject);
    await page.reload();
    await compareDownload(page);
    expect(
      await readFile(`${process.env.LOCAL_STATE_DIR}/server.log`, "utf8")
    ).not.toMatch(SERVER_ERROR);
  });

  await test.step("restart the stack and download the same bytes", async () => {
    for (const command of ["local:down", "local:up"]) {
      const output = execFileSync("bun", ["run", command], {
        cwd: root,
        timeout: 240_000,
      });
      await info.attach(command, { body: output, contentType: "text/plain" });
    }
    await page.reload();
    await compareDownload(page);
    expect(
      await readFile(`${process.env.LOCAL_STATE_DIR}/server.log`, "utf8")
    ).not.toMatch(SERVER_ERROR);
  });
});
