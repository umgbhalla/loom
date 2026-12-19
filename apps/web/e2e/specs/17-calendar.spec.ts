import { scopesFor } from "@avazal/schema/providers/capability";
import { expect, type Page, test } from "@playwright/test";
import {
  layoutScore,
  recordShifts,
  settle,
  shiftReport,
  takeShifts,
} from "../layout-shift";
import { sweep } from "../mail-queue";
import { gmailControl, threadRow } from "../support";

const calendarToggle = (page: Page, name: string) =>
  page.locator("[data-design=calendar-toggle]").filter({ hasText: name });

const atMailHome = (url: URL) => url.pathname === "/w";
const SYNC_TIMEOUT_MS = 60_000;
const LIVE_TIMEOUT_MS = 5000;
const COLD_LOAD_MS = 20_000;
const STAMP = Date.now();
const LONDON = "Europe/London";
const NEW_YORK = "America/New_York";
const SYDNEY = "Australia/Sydney";
const PRIMARY = process.env.E2E_GMAIL_OWNER ?? "olive@northwind.example";
const TEAM = `team-${STAMP}`;
const LANES = process.env.E2E_LANES_DIR ?? "test-results/calendar-lanes";
const ASK = `Planning sync ${STAMP}`;
const DAY_MS = 86_400_000;
const ELEVEN = /11:00/;
const DAY_VIEW = /view=day/;

const lane = (page: Page, name: string) =>
  page.screenshot({ path: `${LANES}/${name}.png` });

const zoneOffsetMs = (at: number, timeZone: string) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(new Date(at))
      .map((part) => [part.type, part.value])
  );
  const wall = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second)
  );
  return wall - at;
};

const wallTime = (date: string, time: string, timeZone: string) => {
  const guess = Date.parse(`${date}T${time}:00Z`);
  return new Date(guess - zoneOffsetMs(guess, timeZone)).toISOString();
};

const clockIn = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));

const isoDate = (millis: number) => new Date(millis).toISOString().slice(0, 10);

const londonToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: LONDON }).format(new Date());

const THIS_THURSDAY = (() => {
  const today = Date.parse(`${londonToday()}T00:00:00Z`);
  const weekday = new Date(today).getUTCDay();
  return isoDate(today + ((4 - weekday + 7) % 7) * DAY_MS);
})();
const FRIDAY = isoDate(Date.parse(`${THIS_THURSDAY}T00:00:00Z`) + DAY_MS);

const SYNCED_DAYS_BACK = 25;
const SYNCED_DAYS_AHEAD = 175;

const dstShift = (timeZone: string) => {
  const noon = Date.parse(`${londonToday()}T12:00:00Z`);
  const shift = Array.from(
    { length: SYNCED_DAYS_BACK + SYNCED_DAYS_AHEAD },
    (_, day) => noon + (day - SYNCED_DAYS_BACK) * DAY_MS
  ).find(
    (day) =>
      zoneOffsetMs(day, timeZone) !== zoneOffsetMs(day - DAY_MS, timeZone)
  );
  return shift === undefined
    ? []
    : [{ timeZone, sunday: Date.parse(`${isoDate(shift)}T00:00:00Z`) }];
};

const [DST] = [NEW_YORK, SYDNEY].flatMap(dstShift);
const DST_FRIDAY = isoDate(DST.sunday - 2 * DAY_MS);
const DST_SUNDAY = isoDate(DST.sunday);
const DST_WEEK = isoDate(DST.sunday - 6 * DAY_MS);

const timed = (
  calendarId: string,
  summary: string,
  date: string,
  start: string,
  end: string,
  timeZone = LONDON,
  extra: Record<string, unknown> = {}
) =>
  gmailControl("/calendar/event", {
    calendarId,
    summary,
    start: { dateTime: wallTime(date, start, timeZone) },
    end: { dateTime: wallTime(date, end, timeZone) },
    ...extra,
  }) as Promise<{ readonly id: string }>;

const block = (page: Page, title: string) =>
  page.locator(`[data-week-view] [data-event="${title}"]`);

test.describe.configure({ mode: "serial" });

let page: Page;
let standup: { readonly id: string };

const openCalendar = async (target: Page, week?: string) => {
  await target.goto(
    week === undefined ? "/w/calendar" : `/w/calendar?date=${week}`
  );
  await expect(target.locator("[data-week-view]")).toBeVisible({
    timeout: COLD_LOAD_MS,
  });
};

test.beforeAll(async ({ browser }) => {
  test.setTimeout(180_000);
  await gmailControl("/calendar/calendar", {
    id: TEAM,
    summary: "Team",
    timeZone: LONDON,
  });
  await gmailControl("/calendar/event", {
    calendarId: PRIMARY,
    summary: "Ben out",
    eventType: "outOfOffice",
    start: { date: THIS_THURSDAY },
    end: { date: FRIDAY },
  });
  standup = await timed(PRIMARY, "Standup", THIS_THURSDAY, "09:00", "09:30");
  await timed(PRIMARY, "Design review", THIS_THURSDAY, "14:00", "15:00");
  await timed(PRIMARY, "Customer call", THIS_THURSDAY, "14:30", "15:30");
  await timed(PRIMARY, "Focus", THIS_THURSDAY, "10:00", "11:30", LONDON, {
    transparency: "transparent",
  });
  await timed(TEAM, "Team planning", FRIDAY, "11:00", "12:00");
  await timed(
    PRIMARY,
    "DST Friday",
    DST_FRIDAY,
    "09:00",
    "10:00",
    DST.timeZone
  );
  await timed(
    PRIMARY,
    "DST Sunday",
    DST_SUNDAY,
    "09:00",
    "10:00",
    DST.timeZone
  );
  await gmailControl("/deliver", {
    subject: ASK,
    from: "Maya Chen <maya@harborlight.example>",
    labelIds: ["INBOX", "UNREAD"],
    internalDate: Date.now() - 60_000,
    text: "Can we meet on Thursday? The afternoon works for me.",
  });

  const baseURL = test.info().project.use.baseURL;
  const origin = new URL(baseURL ?? "").origin;
  const context = await browser.newContext({
    baseURL,
    storageState: { cookies: [], origins: [] },
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
    timezoneId: LONDON,
    recordVideo: { dir: `${LANES}/video`, size: { width: 1440, height: 1000 } },
  });
  page = await context.newPage();
  await gmailControl("/sign-in-as", {
    email: `cal.${STAMP}@northwind.example`,
  });
  const signedUp = await page.request.post("/api/auth/sign-up/email", {
    headers: { origin },
    data: {
      email: `cal.${STAMP}@avazal.test`,
      password: "correct-horse-battery-staple",
      name: "Cal Endar",
    },
  });
  expect(signedUp.status()).toBe(200);
  const link = await page.request.post("/api/auth/oauth2/link", {
    headers: { origin },
    data: {
      providerId: "gmail",
      scopes: [...scopesFor(["mail", "calendar"])],
      callbackURL: `${origin}/w`,
    },
  });
  const { url } = (await link.json()) as { url: string };
  await page.goto(url);
  await page.waitForURL(atMailHome);
  await expect(async () => {
    sweep();
    await openCalendar(page);
    await expect(block(page, "Standup")).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: SYNC_TIMEOUT_MS });
});

test.afterAll(async () => {
  await gmailControl("/sign-in-as", { email: null });
  await page.context().close();
});

test("lane 1: the inbox still renders as on trunk", async () => {
  await page.goto("/w?tab=needs_reply");
  await expect(threadRow(page, ASK)).toBeVisible({ timeout: SYNC_TIMEOUT_MS });
  await lane(page, "regression");
});

test("lane 2: the week view places timed events at their wall-clock offset", async () => {
  await openCalendar(page);
  const grid = page.locator("[data-week-view] .relative").nth(1);
  const top = await block(page, "Standup").evaluate(
    (node) => (node as HTMLElement).style.top
  );
  expect(Number.parseFloat(top)).toBeCloseTo((9 / 24) * 100, 1);
  await expect(block(page, "Standup")).toContainText("09:00");
  await expect(block(page, "Team planning")).toBeVisible();
  await expect(grid).toBeAttached();
  await lane(page, "week");
});

test("lane 9: overlapping events split the column into lanes", async () => {
  const widths = await Promise.all(
    ["Design review", "Customer call"].map((title) =>
      block(page, title).evaluate((node) => (node as HTMLElement).style.width)
    )
  );
  expect(widths).toEqual(["calc(50% - 4px)", "calc(50% - 4px)"]);
  await block(page, "Design review").scrollIntoViewIfNeeded();
  await lane(page, "overlap");
});

test("lane 3: hiding a calendar hides its events", async () => {
  await openCalendar(page);
  const team = calendarToggle(page, "Team");
  await team.click();
  await expect(team).toHaveAttribute("aria-pressed", "false");
  await expect(block(page, "Team planning")).toHaveCount(0);
  await lane(page, "hidden");
  await page.reload();
  await expect(block(page, "Standup")).toBeVisible();
  await expect(block(page, "Team planning")).toHaveCount(0);
  await calendarToggle(page, "Team").click();
  await expect(block(page, "Team planning")).toBeVisible();
});

test("lane 4: a thread that mentions Thursday shows Thursday with the all-day OOO chip", async () => {
  await page.goto("/w?tab=needs_reply");
  await threadRow(page, ASK).click();
  await expect(page.locator("[data-subject]")).toContainText(ASK);
  await page.getByRole("button", { name: "Side pane" }).click();
  const pane = page.getByRole("complementary", { name: "Calendar" });
  await expect(pane).toBeVisible();
  await expect(pane).toContainText("Thursday");
  await expect(pane.locator('[data-all-day="Ben out"]')).toBeVisible();
  await expect(pane.locator('[data-event="Standup"]')).toBeVisible();
  await lane(page, "ooo");
});

test("lane 5: moving an event in Google updates the open week within five seconds", async () => {
  await openCalendar(page);
  await expect(block(page, "Standup")).toContainText("09:00");
  await gmailControl("/calendar/move", {
    calendarId: PRIMARY,
    eventId: standup.id,
    start: { dateTime: wallTime(THIS_THURSDAY, "11:00", LONDON) },
    end: { dateTime: wallTime(THIS_THURSDAY, "11:30", LONDON) },
  });
  const moved = Date.now();
  await expect(block(page, "Standup")).toContainText(ELEVEN, {
    timeout: LIVE_TIMEOUT_MS,
  });
  test.info().annotations.push({
    type: "live update ms",
    description: String(Date.now() - moved),
  });
  await lane(page, "live");
});

test("lane 6 and 7: a viewer in another zone sees the same instants in their zone, across its DST change", async ({
  browser,
}) => {
  const context = await browser.newContext({
    baseURL: test.info().project.use.baseURL,
    storageState: await page.context().storageState(),
    viewport: { width: 1440, height: 1000 },
    timezoneId: DST.timeZone,
  });
  const viewer = await context.newPage();
  await openCalendar(viewer, THIS_THURSDAY);
  await expect(block(viewer, "Standup")).toContainText(
    clockIn(wallTime(THIS_THURSDAY, "11:00", LONDON), DST.timeZone)
  );
  await lane(viewer, "tz");
  await openCalendar(viewer, DST_WEEK);
  await expect(block(viewer, "DST Friday")).toContainText("09:00");
  await expect(block(viewer, "DST Sunday")).toContainText("09:00");
  await lane(viewer, "dst");
  await context.close();
});

test("lane 10: loading and paging the week shifts nothing", async () => {
  await recordShifts(page);
  await openCalendar(page);
  await expect(block(page, "Standup")).toBeVisible();
  await settle(page);
  await page.getByRole("button", { name: "Next week" }).click();
  await settle(page);
  await page.getByRole("button", { name: "Previous week" }).click();
  await expect(block(page, "Standup")).toBeVisible();
  await settle(page);
  const shifts = await takeShifts(page);
  expect(layoutScore(shifts), shiftReport(shifts)).toBe(0);
  await lane(page, "cls");
});

test("lane 11: switching the week to one day moves nothing that stays", async () => {
  await recordShifts(page);
  await openCalendar(page, THIS_THURSDAY);
  await expect(block(page, "Standup")).toBeVisible();
  await settle(page);
  await takeShifts(page);
  const views = page.getByRole("group", { name: "Calendar view" });
  await views.getByRole("button", { name: "Day" }).click();
  await expect(page).toHaveURL(DAY_VIEW);
  await settle(page);
  const shifts = await takeShifts(page);
  const moved = shifts.reduce((total, shift) => total + shift.value, 0);
  expect(moved, shiftReport(shifts)).toBe(0);
  await views.getByRole("button", { name: "Week" }).click();
  await settle(page);
});

test("lane 8: without a calendar grant the page says how to connect", async ({
  page: ungranted,
}) => {
  await ungranted.goto("/w/calendar");
  await expect(
    ungranted.getByRole("button", { name: "Connect Google Calendar" })
  ).toBeVisible();
  await lane(ungranted, "empty");
});
