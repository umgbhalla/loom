import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { chatSidebar, composer, message, sidebarLink } from "../chat";
import { expectHydrated } from "../hydration";

const evidence = new URL(
  "../../../../.e2e/local-chat-evidence/",
  import.meta.url
);
const generalBox = "Message #general";
const slackText = /Slack|@local\.avazal/i;
const connectorText = /\b(?:Slack|Gmail|Google|GitHub|bot)\b|@local\.avazal/i;
const missingScreen = /Couldn't load|Something went wrong|Page not found/i;
const notifications = /^Notifications/;
const zeusDm = /Message zeus/i;

const capture = async (page: Page, step: string, forbidden = slackText) => {
  const body = await page.locator("body").innerText();
  expect(body).not.toMatch(forbidden);
  await writeFile(new URL(`${step}.txt`, evidence), body);
  await page.screenshot({
    path: fileURLToPath(new URL(`${step}.png`, evidence)),
  });
};

const signIn = async (page: Page, name: string) => {
  await page.goto("/w/chat");
  const username = page.getByRole("textbox", { name: "Username" });
  const continueButton = page.getByRole("button", { name: "Continue" });
  await expect(async () => {
    await username.fill("");
    await username.pressSequentially(name);
    await expect(continueButton).toBeEnabled({ timeout: 1000 });
  }).toPass({ timeout: 60_000 });
  await continueButton.click();
  await expectHydrated(sidebarLink(page, "general"));
  await expect(composer(page, generalBox)).toBeVisible();
  const response = await page.request.get("/api/auth/get-session");
  expect((await response.json()).user.emailVerified).toBe(true);
};

const send = async (page: Page, boxName: string | RegExp, text: string) => {
  const box = page.getByRole("textbox", { name: boxName });
  await box.click();
  await page.keyboard.insertText(text);
  await box.press("Enter");
};

const marker = () => process.env.LOCAL_CHAT_MARKER ?? `cedar${Date.now()}`;
const rootText = (stamp: string) => `${stamp} local channel message`;
const replyText = (stamp: string) => `${stamp} local thread reply`;
const dmText = (stamp: string) => `${stamp} local direct message`;

test.beforeAll(async () => {
  await mkdir(evidence, { recursive: true });
});

test("two local users share chat, live messages, threads, notifications, DMs, and search", async ({
  browser,
  page: zeus,
}) => {
  const stamp = marker();
  const peer = await browser.newContext();
  const ada = await peer.newPage();
  await signIn(zeus, "zeus");
  await signIn(ada, "ada");

  await test.step("Both users land in the same Local workspace and general channel", async () => {
    const workspace = async (page: Page) => {
      const response = await page.request.get("/v1/chat/workspaces");
      expect(response.ok()).toBe(true);
      const [connection] = await response.json();
      expect(connection.workspace.provider).toBe("local");
      expect(connection.workspace.name).toBe(
        process.env.LOCAL_WORKSPACE_NAME ?? "loom"
      );
      return connection.workspace.id;
    };
    expect(await workspace(ada)).toBe(await workspace(zeus));
    expect(await sidebarLink(ada, "general").getAttribute("href")).toBe(
      await sidebarLink(zeus, "general").getAttribute("href")
    );
    await capture(zeus, "01-zeus-general");
    await capture(ada, "02-ada-general");
  });

  await test.step("Zeus sends and Ada receives live without navigating or reloading", async () => {
    const navigations: string[] = [];
    const originalUrl = ada.url();
    ada.on("framenavigated", (frame) => {
      if (frame === ada.mainFrame()) {
        navigations.push(frame.url());
      }
    });
    await expect(message(ada, rootText(stamp))).toHaveCount(0);
    await send(zeus, generalBox, rootText(stamp));
    await expect(message(zeus, rootText(stamp))).toBeVisible();
    await capture(zeus, "03-zeus-sent");
    await expect(message(ada, rootText(stamp))).toBeVisible();
    expect(ada.url()).toBe(originalUrl);
    expect(navigations).toEqual([]);
    await capture(ada, "04-ada-live");
  });

  await test.step("Ada replies in the thread and Zeus sees the notification", async () => {
    const root = message(ada, rootText(stamp));
    await root.hover({ position: { x: 30, y: 10 } });
    await root.hover({ position: { x: 70, y: 18 } });
    await root
      .getByRole("link", { name: "Reply to thread" })
      .click({ timeout: 10_000 });
    await send(ada, "Reply…", replyText(stamp));
    await expect(message(ada, replyText(stamp))).toBeVisible();
    await capture(ada, "05-ada-thread");
    await zeus
      .getByRole("navigation", { name: "Apps" })
      .getByRole("link", { name: notifications })
      .click();
    const activity = zeus.getByRole("navigation", {
      name: "Notifications",
      exact: true,
    });
    const notification = activity.getByText(rootText(stamp), { exact: true });
    await expect(notification).toBeVisible();
    await capture(zeus, "06-zeus-notification");
    await notification.click();
    await expect(message(zeus, replyText(stamp))).toBeVisible();
  });

  await test.step("Ada opens a DM to Zeus and Zeus receives it", async () => {
    await ada.getByRole("button", { name: "New message" }).click();
    await ada.getByRole("textbox", { name: "To" }).fill("zeus");
    const dialog = ada.getByRole("dialog", { name: "New message" });
    await dialog.getByText("zeus", { exact: true }).last().click();
    await dialog.getByRole("button", { name: "Message zeus" }).click();
    await send(ada, zeusDm, dmText(stamp));
    await expect(message(ada, dmText(stamp))).toBeVisible();
    await capture(ada, "07-ada-dm");
    await zeus
      .getByRole("navigation", { name: "Apps" })
      .getByRole("link", { name: "Home", exact: true })
      .click();
    await sidebarLink(zeus, "ada").click();
    await expect(message(zeus, dmText(stamp))).toBeVisible();
    await capture(zeus, "08-zeus-dm");
  });

  await test.step("Local search finds the channel message and notifications settings show native controls", async () => {
    await chatSidebar(zeus)
      .getByRole("button", { name: "Search", exact: true })
      .click();
    const search = zeus.getByRole("textbox", { name: "Search" });
    await search.fill(rootText(stamp));
    await search.press("Enter");
    await expect(zeus.locator("[data-design=chat-search]")).toContainText(
      rootText(stamp)
    );
    await capture(zeus, "09-zeus-search");
    await zeus.goto("/w/settings/notifications");
    await expect(zeus.getByText("In app", { exact: true })).toBeVisible();
    await capture(zeus, "10-notification-settings");
  });
  await peer.close();
});

test("chat history survives a local stack restart", async ({ page }) => {
  const stamp = process.env.LOCAL_CHAT_MARKER;
  test.skip(
    stamp === undefined,
    "Set LOCAL_CHAT_MARKER to the marker used before restarting the stack"
  );
  await signIn(page, "zeus");
  await expect(message(page, rootText(stamp ?? ""))).toBeVisible();
  await capture(page, "11-restarted-general");
  await sidebarLink(page, "ada").click();
  await expect(message(page, dmText(stamp ?? ""))).toBeVisible();
  await capture(page, "12-restarted-dm");
});

const settled = async (page: Page) => {
  await expect(page.locator("[data-skeleton]:visible")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText(missingScreen);
};

test("the unconnected workspace settles every rail destination and Settings page", async ({
  page,
}) => {
  await signIn(page, "zeus");
  const apps = page.getByRole("navigation", { name: "Apps" });
  await settled(page);
  const rail = await apps
    .getByRole("link")
    .evaluateAll((links) =>
      links.map((link) => link.getAttribute("aria-label")?.split(",")[0] ?? "")
    );
  expect([...new Set(rail)].sort()).toEqual(["Files", "Home", "Notifications"]);

  for (const name of rail) {
    await test.step(`Rail: ${name}`, async () => {
      await apps
        .getByRole("link", {
          name: name === "Notifications" ? notifications : name,
        })
        .click();
      if (name === "Home") {
        await expect(composer(page, generalBox)).toBeVisible();
      } else if (name === "Notifications") {
        await expect(
          page.getByRole("navigation", { name: "Notifications", exact: true })
        ).toBeVisible();
      } else {
        await expect(page.getByText("Your workspace documents")).toBeVisible();
      }
      await settled(page);
      await capture(page, `sweep-rail-${name.toLowerCase()}`, connectorText);
    });
  }

  await page.goto("/w/settings/profile");
  const settings = page.getByRole("navigation", { name: "Settings" });
  await expectHydrated(settings);
  await settled(page);
  const destinations = await settings.getByRole("link").evaluateAll((links) =>
    links.map((link) => ({
      href: link.getAttribute("href") ?? "",
      name: link.textContent?.trim() ?? "",
    }))
  );
  expect(destinations.map(({ name }) => name)).toEqual(
    expect.arrayContaining([
      "Profile",
      "Notifications",
      "Appearance",
      "Keyboard shortcuts",
      "General",
      "Members",
    ])
  );
  expect(destinations.map(({ name }) => name).join(" ")).not.toMatch(
    connectorText
  );
  for (const { href, name } of destinations) {
    await test.step(`Settings: ${name}`, async () => {
      await settings.getByRole("link", { name, exact: true }).click();
      await expect(page).toHaveURL((url) => url.pathname === href);
      await expect(
        page.getByRole("heading", { name, exact: true }).last()
      ).toBeVisible();
      await settled(page);
      await capture(
        page,
        `sweep-settings-${href.split("/").at(-1)}`,
        connectorText
      );
    });
  }
});

test("native documents are reachable from chat", async ({ page }) => {
  await signIn(page, "zeus");
  await page
    .getByRole("navigation", { name: "Apps" })
    .getByRole("link", { name: "Files" })
    .click();
  await page.getByRole("button", { name: "New document" }).click();
  const dialog = page.getByRole("dialog", { name: "New document" });
  const title = `Local document ${Date.now()}`;
  await dialog.getByRole("textbox", { name: "Name" }).fill(title);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(title, { exact: true }).first()).toBeVisible();
  await settled(page);
  await capture(page, "13-native-document");
});
