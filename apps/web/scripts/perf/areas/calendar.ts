import { scopesFor } from "@avazal/schema/providers/capability";
import type { Page } from "@playwright/test";
import { sweep } from "../../../e2e/mail-queue";
import {
  CHAT_SIDEBAR,
  type Interaction,
  open,
  STEP_MS,
  settle,
  WEEK,
} from "../scenarios";

const CONTROL = process.env.E2E_GMAIL_CONTROL_URL;
const OWNER = process.env.E2E_GMAIL_OWNER ?? "olive@northwind.example";
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const SYNC_MS = 60_000;
const POLL_MS = 1000;
const EVENT = "Perf standup";
const EVENT_BLOCK = `[data-week-view] [data-event="${EVENT}"]`;
const PANE = "[data-event-pane]";
const atHome = (url: URL) => url.pathname === "/";

const control = async (path: string, body: unknown) => {
  const response = await fetch(`${CONTROL}${path}`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`gmail fake ${path} failed: ${response.status}`);
  }
};

const startOfWeek = (now: number) => {
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  return day.getTime() - ((day.getDay() + 6) % 7) * DAY_MS;
};

const seedEvents = async () => {
  const monday = startOfWeek(Date.now());
  const titles = [EVENT, "Design review", "Customer call", "Pilot sync"];
  for (const week of [0, 1, 2]) {
    for (const [index, title] of titles.entries()) {
      const start =
        monday + (week * 7 + index) * DAY_MS + (9 + index) * HOUR_MS;
      await control("/calendar/event", {
        calendarId: OWNER,
        summary: title,
        description: `${title} agenda`,
        start: { dateTime: new Date(start).toISOString() },
        end: { dateTime: new Date(start + HOUR_MS).toISOString() },
      });
    }
  }
};

const eventsShown = async (page: Page) => {
  await page.goto("/w/calendar", { timeout: STEP_MS });
  return page
    .locator(EVENT_BLOCK)
    .first()
    .waitFor({ timeout: POLL_MS * 3 })
    .then(() => true)
    .catch(() => false);
};

const connectCalendar = async (page: Page) => {
  await control("/sign-in-as", { email: "perf.calendar@northwind.example" });
  const url = await page.evaluate(
    async (scopes) => {
      const response = await fetch("/api/auth/oauth2/link", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          providerId: "gmail",
          scopes,
          callbackURL: `${location.origin}/`,
        }),
      });
      if (!response.ok) {
        throw new Error(`Calendar link failed: ${response.status}`);
      }
      return ((await response.json()) as { readonly url: string }).url;
    },
    [...scopesFor(["mail", "calendar"])]
  );
  await page.goto(url, { timeout: STEP_MS });
  await page.waitForURL(atHome, { timeout: STEP_MS });
  await control("/sign-in-as", { email: null });
};

let connected: Promise<string | null> | null = null;

const connect = async (page: Page) => {
  if (CONTROL === undefined) {
    return "E2E_GMAIL_CONTROL_URL is not set, so there is no Google fake to connect";
  }
  await page.goto("/w", { timeout: STEP_MS });
  if (await eventsShown(page)) {
    return null;
  }
  await seedEvents();
  await connectCalendar(page);
  const deadline = Date.now() + SYNC_MS;
  while (Date.now() < deadline) {
    sweep();
    if (await eventsShown(page)) {
      return null;
    }
  }
  return "the connected Google Calendar did not sync within a minute";
};

const calendarSeeded = (page: Page) => {
  connected ??= connect(page);
  return connected;
};

const openWeek = (page: Page) => open(page, "/w/calendar", EVENT_BLOCK);

const closeEvent = async (page: Page) => {
  await page
    .getByRole("button", { name: "Close event" })
    .click({ timeout: STEP_MS });
  await settle(page);
};

export const CALENDAR: readonly Interaction[] = [
  {
    name: "calendar next week",
    seeded: calendarSeeded,
    setup: openWeek,
    act: (page) =>
      page
        .getByRole("button", { name: "Next week" })
        .click({ timeout: STEP_MS }),
    target: { selector: WEEK },
  },
  {
    name: "calendar next week (seen before)",
    seeded: calendarSeeded,
    setup: async (page) => {
      await openWeek(page);
      await page
        .getByRole("button", { name: "Next week" })
        .click({ timeout: STEP_MS });
      await settle(page);
      await page
        .getByRole("button", { name: "Previous week" })
        .click({ timeout: STEP_MS });
      await settle(page);
    },
    act: (page) =>
      page
        .getByRole("button", { name: "Next week" })
        .click({ timeout: STEP_MS }),
    target: { selector: WEEK },
  },
  {
    name: "calendar week → day view",
    seeded: calendarSeeded,
    setup: openWeek,
    act: (page) =>
      page
        .getByRole("group", { name: "Calendar view" })
        .getByRole("button", { name: "Day" })
        .click({ timeout: STEP_MS }),
    target: { selector: WEEK },
  },
  {
    name: "calendar open event",
    seeded: calendarSeeded,
    setup: openWeek,
    act: (page) =>
      page.locator(EVENT_BLOCK).first().click({ timeout: STEP_MS }),
    target: { selector: PANE, text: EVENT },
    cleanup: closeEvent,
  },
  {
    name: "object pane open (Cmd K event)",
    seeded: calendarSeeded,
    setup: async (page) => {
      await open(page, "/w/chat", CHAT_SIDEBAR);
      await page.keyboard.press("ControlOrMeta+k");
      await page.keyboard.type(EVENT);
      await page
        .locator("[role=dialog] [role=option]", { hasText: EVENT })
        .first()
        .waitFor({ timeout: STEP_MS });
      await settle(page);
    },
    act: (page) =>
      page
        .locator("[role=dialog] [role=option]", { hasText: EVENT })
        .first()
        .click({ timeout: STEP_MS }),
    target: { selector: PANE, text: EVENT },
    cleanup: closeEvent,
  },
];
