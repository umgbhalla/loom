import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, type Page, test } from "@playwright/test";

const EVIDENCE = resolve(
  import.meta.dirname,
  "../../../../.e2e/local-shell-evidence"
);
const GOOGLE = process.env.LOCAL_SHELL_GOOGLE === "1";
const CHAT = /\/w\/chat(?:[/?]|$)/;
const CONNECTOR_TEXT =
  /\b(?:Gmail|Google|Slack|GitHub|Avazal[ -]bot|Autumn|Charlie)\b/i;
const ROUTE_FAILURE = /not found|something went wrong/i;
const SIGNED_OUT = /\/w(?:\/chat)?\/?$/;
const GOOGLE_SIGN_IN = /continue with google/i;
const MAIL_HOME = /\/w\/?$/;
const HIDDEN_APPS = /email|calendar|agents/i;
const WORKSPACE_MENU = /workspace$/i;
const SETTINGS = [
  ["Profile", "profile"],
  ["Notifications", "notifications"],
  ["Appearance", "appearance"],
  ["Keyboard shortcuts", "keyboard"],
  ["General", "organization"],
  ["Members", "members"],
] as const;
const GOOGLE_SETTINGS = [
  ["Connected accounts", "mailboxes"],
  ["Drafts", "drafts"],
  ["Scheduling", "scheduling"],
] as const;
const CONNECTOR_SETTINGS = [
  "slack",
  "slack-import",
  "agents",
  "coding-agents",
  "triggers",
  "api-keys",
];
const SITE_ROUTES = [
  "home",
  "about",
  "contact",
  "developers",
  "pricing",
  "download",
  "privacy",
  "terms",
  "desktop/sign-in",
  "desktop/connect",
  "desktop/return",
  "staff",
  "staff/people",
  "staff/organizations",
  "settings",
  "settings/profile",
  "log",
];

const rail = (page: Page) => page.getByRole("navigation", { name: "Apps" });
const settings = (page: Page) =>
  page.getByRole("navigation", { name: "Settings" });
const shot = (page: Page, name: string) =>
  page.screenshot({
    path: resolve(EVIDENCE, `${name}.png`),
    animations: "disabled",
  });

const settled = async (page: Page) => {
  await expect(rail(page)).toBeVisible();
  await expect(page.locator("[data-skeleton]:visible")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: ROUTE_FAILURE })).toHaveCount(
    0
  );
  if (!GOOGLE) {
    await expect(page.locator("body")).not.toContainText(CONNECTOR_TEXT);
  }
};

const signIn = async (page: Page, username: string) => {
  const root = await page.goto("/", { waitUntil: "domcontentloaded" });
  expect(root?.ok()).toBe(true);
  await expect(page).toHaveURL(SIGNED_OUT);
  await expect(
    page.getByRole("heading", { name: "Sign in to Loom" })
  ).toBeVisible();
  await expect(page.getByText(GOOGLE_SIGN_IN)).toHaveCount(0);
  await page.getByRole("textbox", { name: "Username" }).fill(username);
  await page.getByRole("button", { name: "Continue" }).click();
  await settled(page);
};

test("local production shell follows configured connectors", async ({
  browser,
  page,
}) => {
  await mkdir(EVIDENCE, { recursive: true });
  const tooMany: string[] = [];
  page.on("response", (response) => {
    if (response.status() === 429) {
      tooMany.push(response.url());
    }
  });
  const prefix = GOOGLE ? "google" : "default";
  const username = `Shell ${Date.now()}`;
  await signIn(page, username);
  await shot(page, `${prefix}-root`);
  const workspace = await page.goto("/w", { waitUntil: "domcontentloaded" });
  expect(workspace?.ok()).toBe(true);
  await settled(page);
  if (GOOGLE) {
    await expect(page).toHaveURL(MAIL_HOME);
    await expect(rail(page).getByRole("link", { name: "Email" })).toBeVisible();
    await expect(
      rail(page).getByRole("link", { name: "Calendar" })
    ).toBeVisible();
  } else {
    await expect(page).toHaveURL(CHAT);
    await expect(
      rail(page).getByRole("link", { name: HIDDEN_APPS })
    ).toHaveCount(0);
  }
  await shot(page, `${prefix}-workspace`);

  const apps = GOOGLE
    ? ["Home", "Notifications", "Files", "Email", "Calendar"]
    : ["Home", "Notifications", "Files"];
  for (const app of apps) {
    await rail(page).getByRole("link", { name: app, exact: true }).click();
    await settled(page);
    await shot(page, `${prefix}-rail-${app.toLowerCase()}`);
  }
  await rail(page).getByRole("button", { name: "Toggle theme" }).click();
  await shot(page, `${prefix}-rail-theme`);
  await rail(page).getByRole("button", { name: WORKSPACE_MENU }).click();
  await expect(
    page.getByRole("menuitem", { name: "Workspace settings" })
  ).toBeVisible();
  await shot(page, `${prefix}-rail-workspace-menu`);
  await page.getByRole("menuitem", { name: "Workspace settings" }).click();
  await expect(settings(page)).toBeVisible();
  for (const [label, path] of GOOGLE
    ? [...SETTINGS, ...GOOGLE_SETTINGS]
    : SETTINGS) {
    await settings(page)
      .getByRole("link", { name: label, exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(`/w/settings/${path}/?$`));
    await expect(
      page.getByRole("heading", { name: label, exact: true })
    ).toBeVisible();
    await settled(page);
    await shot(page, `${prefix}-settings-${path}`);
  }

  if (!GOOGLE) {
    for (const path of [
      ...CONNECTOR_SETTINGS,
      ...GOOGLE_SETTINGS.map(([, path]) => path),
    ]) {
      await page.goto(`/w/settings/${path}`);
      await expect(page).toHaveURL(CHAT);
    }
    for (const path of [
      ...SITE_ROUTES,
      "w/agents",
      "w/calendar",
      "w/welcome",
    ]) {
      const response = await page.goto(`/${path}`);
      expect(response?.ok(), path).toBe(true);
      await expect(page, path).toHaveURL(CHAT);
    }
    await page.goto("/w", { waitUntil: "domcontentloaded" });
    await settled(page);
    const paint = await page.evaluate(
      () => performance.getEntriesByName("first-contentful-paint")[0]?.startTime
    );
    console.log(`Warm /w first contentful paint ${paint} ms`);
    expect(paint).toBeGreaterThan(0);
    expect(paint).toBeLessThan(1500);
    await page.reload();
    await settled(page);
    const second = await browser.newPage({ baseURL: page.url() });
    await signIn(second, `${username} Peer`);
    await shot(second, "default-second-user");
    await second.close();
    await writeFile(
      resolve(EVIDENCE, "warm-paint.json"),
      `${JSON.stringify({ firstContentfulPaintMs: paint, limitMs: 1500 })}\n`
    );
  }
  expect(tooMany).toEqual([]);
});
