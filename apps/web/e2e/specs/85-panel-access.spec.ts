import { scopesFor } from "@avazal/schema/providers/capability";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { sweep } from "../mail-queue";
import {
  addTeammate,
  grantsOf,
  ownerSession,
  PASSWORD,
  themedShots,
} from "../share";
import { gmailControl, stackQuery, threadRow } from "../support";

const STAMP = Date.now();
const PRIMARY = process.env.E2E_GMAIL_OWNER ?? "olive@northwind.example";
const SHOTS = process.env.PANEL_ACCESS_SHOTS;
const SYNC_TIMEOUT_MS = 60_000;
const TEAMMATE = "Priya Paneltest";
const ASK = `Rollout plan ${STAMP}`;
const KICKOFF = `Mintlify kickoff ${STAMP}`;
const SENDER = "Maya Chen";
const MAYA = `maya.${STAMP}@harborlight.example`;
const OWNER = `panel.${STAMP}@northwind.example`;
const HOUR_MS = 3_600_000;
const THREAD_URL = /thread=(mthr_[^&]+)/;

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1440, height: 1000 } });

let page: Page;
let threadId = "";

const atMailHome = (url: URL) => url.pathname === "/w";

const todayAt = (hour: number) => {
  const day = new Date();
  day.setUTCHours(hour, 0, 0, 0);
  return day.toISOString();
};

const sortIntoNeedsReply = async (thread: string) => {
  await stackQuery(
    `INSERT INTO mail_classifications (message_id, organization_id, tab, source, from_person, needs_reply)
     SELECT id, organization_id, 'needs_reply', 'rule', 1, 1 FROM mail_messages WHERE thread_id = $1
     ON CONFLICT (message_id) DO UPDATE SET tab = 'needs_reply', source = 'rule'`,
    [thread]
  );
  await stackQuery(
    `WITH latest AS (
       SELECT id, thread_id, account_id, organization_id FROM mail_messages
       WHERE thread_id = $1 ORDER BY internal_date DESC LIMIT 1
     ), bumped AS (
       UPDATE mail_accounts SET event_seq = event_seq + 1 FROM latest
       WHERE mail_accounts.id = latest.account_id RETURNING mail_accounts.event_seq AS seq
     )
     INSERT INTO mail_events (account_id, seq, organization_id, type, payload, created_at)
     SELECT latest.account_id, bumped.seq, latest.organization_id, 'message.classified',
       jsonb_build_object('_tag', 'message.classified', 'accountId', latest.account_id,
         'messageId', latest.id, 'threadId', latest.thread_id), now()
     FROM latest, bumped`,
    [thread]
  );
};

const share = async (panel: Locator, noun: string) => {
  await expect(panel.getByText("Only you")).toBeVisible({
    timeout: SYNC_TIMEOUT_MS,
  });
  await panel.getByRole("button", { name: "Share", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: `Share ${noun}` });
  await dialog
    .getByRole("combobox", { name: "Add people, channels or your workspace" })
    .fill("Priya Panel");
  await dialog.getByRole("option", { name: TEAMMATE }).click();
  await dialog.getByRole("button", { name: `Share with ${TEAMMATE}` }).click();
  await expect(dialog).toBeHidden();
  await expect(panel.getByText(`Shared with ${TEAMMATE}`)).toBeVisible();
};

const relevel = async (panel: Locator, noun: string, level: string) => {
  await panel.getByRole("button", { name: "Share", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: `Share ${noun}` });
  const row = dialog.getByRole("button", { name: `Access for ${TEAMMATE}` });
  await expect(row).toContainText("Can view");
  await row.click();
  await page.getByRole("menuitem", { name: level }).click();
  await expect(row).toContainText(level);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
};

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000);
  const asked = (await gmailControl("/deliver", {
    subject: ASK,
    from: `Pan Elowner <${OWNER}>`,
    to: MAYA,
    labelIds: ["SENT"],
    internalDate: Date.now() - HOUR_MS,
    text: "Shall I share the rollout plan with you?",
  })) as { threadId: string };
  await gmailControl("/deliver", {
    subject: `Re: ${ASK}`,
    from: `${SENDER} <${MAYA}>`,
    to: OWNER,
    threadId: asked.threadId,
    labelIds: ["INBOX", "UNREAD"],
    internalDate: Date.now() - 60_000,
    text: "Yes please, can you send it before Thursday?",
  });
  await gmailControl("/calendar/event", {
    calendarId: PRIMARY,
    summary: KICKOFF,
    start: { dateTime: todayAt(12) },
    end: {
      dateTime: new Date(Date.parse(todayAt(12)) + HOUR_MS).toISOString(),
    },
  });

  const baseURL = test.info().project.use.baseURL;
  const origin = new URL(baseURL ?? "").origin;
  const context = await browser.newContext({
    baseURL,
    storageState: { cookies: [], origins: [] },
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
  });
  page = await context.newPage();
  await gmailControl("/sign-in-as", {
    email: OWNER,
  });
  const signedUp = await page.request.post("/api/auth/sign-up/email", {
    headers: { origin },
    data: {
      email: `panel.${STAMP}@avazal.test`,
      password: PASSWORD,
      name: "Pan Elowner",
    },
  });
  expect(signedUp.status()).toBe(200);
  const link = await page.request.post("/api/auth/oauth2/link", {
    headers: { origin },
    data: {
      providerId: "gmail",
      scopes: [...scopesFor(["mail", "calendar"])],
      callbackURL: `${origin}/`,
    },
  });
  const { url } = (await link.json()) as { url: string };
  await page.goto(url);
  await page.waitForURL(atMailHome);
  let organizationId = "";
  await expect
    .poll(async () => {
      organizationId = (await ownerSession(page)).session.activeOrganizationId;
      return organizationId;
    })
    .toBeTruthy();
  await addTeammate(browser, organizationId, {
    email: `priya.panel.${STAMP}@avazal.test`,
    name: TEAMMATE,
  });
});

test.beforeEach(async () => {
  const previous = page;
  page = await previous.context().newPage();
  await previous.close();
});

test.afterAll(async () => {
  await gmailControl("/sign-in-as", { email: null });
  await page.context().close();
});

test("the thread reader shows who has access and shares from under the subject", async () => {
  await page.goto("/w?tab=all");
  await threadRow(page, ASK).click({ timeout: SYNC_TIMEOUT_MS });
  const article = page.locator("article");
  await expect(article.locator("h1")).toContainText(ASK);
  await share(article, "thread");
  await themedShots(page, SHOTS, "panel-thread");
  await relevel(article, "thread", "Can reply");
  threadId = THREAD_URL.exec(page.url())?.[1] ?? "";
  const grants = await grantsOf(page, "MailThread", threadId);
  expect(grants.grants.map((grant) => grant.level)).toEqual(["reply"]);
  await page.reload();
  await expect(
    page.locator("article").getByText(`Shared with ${TEAMMATE}`)
  ).toBeVisible({ timeout: SYNC_TIMEOUT_MS });
});

test("a failed access read says so and loads again on Try again", async () => {
  const grantsRead = "**/v1/access/grants?*";
  await page.route(grantsRead, (route) =>
    route.fulfill({ status: 500, json: { _tag: "ServerError" } })
  );
  await page.goto(`/w?tab=all&thread=${threadId}`);
  const article = page.locator("article");
  await expect(article.getByText("Couldn’t load who has access")).toBeVisible({
    timeout: SYNC_TIMEOUT_MS,
  });
  await themedShots(page, SHOTS, "panel-error");
  await page.unroute(grantsRead);
  await article.getByRole("button", { name: "Try again" }).click();
  await expect(article.getByText(`Shared with ${TEAMMATE}`)).toBeVisible();
});

test("the contact card shows who has access and shares the contact", async () => {
  await sortIntoNeedsReply(threadId);
  const open = page.getByRole("button", {
    name: `Open contact card for ${SENDER}`,
  });
  await expect(async () => {
    await page.goto("/w?tab=all");
    await expect(open).toBeVisible({ timeout: 10_000 });
  }).toPass({ timeout: SYNC_TIMEOUT_MS });
  await open.click();
  const card = page
    .getByRole("dialog")
    .filter({ hasText: "What you know about this person" });
  await share(card, "contact");
  await themedShots(page, SHOTS, "panel-contact");
  await relevel(card, "contact", "Can manage");
  await expect(card.getByText(`Shared with ${TEAMMATE}`)).toBeVisible();
});

test("the event pane shows who has access and shares the event", async () => {
  const block = page.locator(`[data-week-view] [data-event="${KICKOFF}"]`);
  await expect(async () => {
    sweep();
    await page.goto("/w/calendar");
    await expect(block).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: SYNC_TIMEOUT_MS });
  await block.click();
  const pane = page.locator("[data-event-pane]");
  await expect(pane.getByRole("heading", { name: KICKOFF })).toBeVisible();
  await share(pane, "event");
  await themedShots(page, SHOTS, "panel-event");
  await relevel(pane, "event", "Can manage");
  await expect(pane.getByText(`Shared with ${TEAMMATE}`)).toBeVisible();
});
