import { readFileSync } from "node:fs";
import { expect, type Locator, type Page } from "@playwright/test";
import { Client } from "pg";
import { outboxMessages, sentMessages } from "./sealed-rows";
import { visualLines } from "./visual-lines";

export type Tab = "needs_reply" | "updates" | "other";

const HERO_PNG = readFileSync(
  new URL("./fixtures/remote.png", import.meta.url)
);
const SEED_TIMEOUT_MS = 120_000;
const REMOTE_IMAGE = /^https:\/\/(images|t)\.(avazal\.test|posthog\.example)\//;

export const skipOnboarding = (page: Page) =>
  page.addInitScript(() =>
    localStorage.setItem("avazal.onboarding.dismissed", "1")
  );

export const signInWithTestOrg = async (page: Page) => {
  await skipOnboarding(page);
  const response = await page.request.post("/api/dev/sign-in", {
    timeout: SEED_TIMEOUT_MS,
  });
  expect(response.ok(), "test org sign-in failed").toBe(true);
  await page.goto("/w");
  await expect(
    page.locator("[data-design=sidebar], [data-design=chat-sidebar]").first()
  ).toBeVisible({ timeout: SEED_TIMEOUT_MS });
};

const IMAGE_PROXY = "/v1/mail/image";

export const remoteImageOf = (url: string) => {
  const parsed = new URL(url);
  if (parsed.pathname.startsWith(`${IMAGE_PROXY}/`)) {
    const encoded = parsed.searchParams.get("u") ?? "";
    return Buffer.from(encoded, "base64url").toString();
  }
  return parsed.protocol === "https:" ? url : undefined;
};

export const serveRemoteImages = (page: Page) =>
  page.route(
    (url) => REMOTE_IMAGE.test(remoteImageOf(url.href) ?? ""),
    (route) => route.fulfill({ body: HERO_PNG, contentType: "image/png" })
  );

export const threadRow = (page: Page, subject: string) =>
  page.locator("[data-thread]").filter({ hasText: subject }).first();

export const openTab = async (page: Page, tab: Tab) => {
  await page.goto(`/w/inbox?tab=${tab}`, { waitUntil: "commit" });
  await expect(page.locator("[data-thread]").first()).toBeVisible();
};

export const openThread = async (page: Page, tab: Tab, subject: string) => {
  await openTab(page, tab);
  await threadRow(page, subject).click();
  await expect(page.locator("[data-subject]")).toContainText(subject);
};

export const emailFrame = (page: Page) =>
  page.frameLocator("[data-testid=email-frame] iframe").last();

export const newestBody = (page: Page): Locator =>
  page
    .locator(
      ":is([data-testid=email-frame], [data-testid=message-plain]):not([data-skeleton] *)"
    )
    .last();

export const visibleText = async (page: Page) => {
  const body = newestBody(page);
  await expect(body).toBeVisible();
  if ((await body.getAttribute("data-testid")) === "email-frame") {
    await expect(body.locator("iframe")).not.toHaveCSS("height", "0px");
    return emailFrame(page).locator("body").evaluate(visualLines);
  }
  return body.evaluate(visualLines);
};

export const unreadDots = (row: Locator) =>
  row.and(row.page().locator("[data-unread]"));

export const sentThreadId = async (subject: string) =>
  (await sentMessages(subject))[0]?.threadId;

export const stackQuery = async <Row extends Record<string, unknown>>(
  sql: string,
  values: readonly unknown[] = []
) => {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error(
      "stackQuery needs the e2e stack's DATABASE_URL, or pg falls back to the local default database"
    );
  }
  const client = new Client({ connectionString });
  await client.connect();
  try {
    return (await client.query<Row>(sql, [...values])).rows;
  } finally {
    await client.end();
  }
};

export const sessionToken = async (page: Page) => {
  const cookies = await page.context().cookies();
  const cookie = cookies.find(({ name }) => name.endsWith("session_token"));
  return decodeURIComponent(cookie?.value ?? "").split(".")[0];
};

export interface OutboxRow {
  readonly attempts: number;
  readonly from: string;
  readonly id: string;
  readonly lastError: unknown;
  readonly sendAt: Date;
  readonly status: string;
}

export const outboxRows = async (
  subject: string
): Promise<readonly OutboxRow[]> =>
  (await outboxMessages(subject)).map((row) => ({
    id: row.id,
    status: row.status,
    attempts: row.attempts,
    lastError: row.lastError,
    sendAt: row.sendAt,
    from: row.message.from.email,
  }));

export const toasts = (page: Page) => page.locator("[data-sonner-toast]");

export const sendButton = (page: Page) => page.locator("[data-design=send]");

export const setMailboxStatus = async (email: string, status: string) => {
  await stackQuery("UPDATE mail_accounts SET status = $2 WHERE email = $1", [
    email,
    status,
  ]);
};

export const persistTokenFailures = async (streak: {
  readonly failures: number;
  readonly minutes: number;
}) => {
  await stackQuery(
    "UPDATE mail_accounts SET token_failing_since = token_failing_since - make_interval(mins => $1), token_failures = GREATEST(token_failures, $2) WHERE token_failing_since IS NOT NULL",
    [streak.minutes, streak.failures]
  );
};

export const gmailControl = async (path: string, body?: unknown) => {
  const response = await fetch(`${process.env.E2E_GMAIL_CONTROL_URL}${path}`, {
    method: body === undefined ? "GET" : "POST",
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return response.status === 204 ? undefined : response.json();
};
