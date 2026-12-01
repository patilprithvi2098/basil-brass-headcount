import { test, expect } from "@playwright/test";
import writeXlsxFile from "write-excel-file/node";
import { countWrites, guardDialogs, hasHorizontalOverflow, stubWrites, tabUntil, tabKey } from "./helpers";

// The upload route only reads the file and answers: no database, no email. Real requests are safe.
const TEMPLATE = "public/BasilBrass_Input_Template.xlsx";
const xlsx = (name: string, buffer: Buffer) => ({ name, mimeType: "application/octet-stream", buffer });

test.beforeEach(async ({ page }) => {
  guardDialogs(page);
  await page.goto("/");
});

test("empty submit sends nothing and says why", async ({ page }) => {
  const writes = countWrites(page, "/api/");
  await page.getByRole("button", { name: "Check file and send invites" }).click();
  await expect(page.getByRole("status")).toContainText("Choose an .xlsx file first");
  expect(writes.count).toBe(0);
});

const OK = { ok: true, eventId: "00000000-0000-0000-0000-000000000000", closesAt: "2026-12-01T12:00:00Z", event: { event_id: "EV-01", event_name: "Annual Client Dinner", venue_capacity: 60, host_email: "host@example.com", reminder_gap_minutes: 15, rsvp_window_minutes: 45 }, guests: [{ guest_id: "G001", name: "Neha Joshi", email: "neha.joshi@example.com", vip: true }] };

// A valid upload starts real emails, so it is stubbed here.
test("official template is accepted", async ({ page }) => {
  await stubWrites(page, "**/api/upload", { body: OK });
  await page.getByLabel("Excel file").setInputFiles(TEMPLATE);
  await page.getByRole("button", { name: "Check file and send invites" }).click();
  await expect(page.getByRole("status")).toContainText("Invites are going out");
  await expect(page.getByRole("status")).toContainText("EV-01 · Annual Client Dinner · 1 guest(s) · 60 seats");
  await expect(page.getByRole("status")).toContainText("emailed to host@example.com");
});

test("a non-Excel file gets a clear error", async ({ page }) => {
  await page.getByLabel("Excel file").setInputFiles(xlsx("notes.xlsx", Buffer.from("hello")));
  await page.getByRole("button", { name: "Check file and send invites" }).click();
  await expect(page.getByRole("status")).toContainText("not a readable .xlsx file");
  await expect(page.getByRole("status")).toContainText("No guest was emailed");
});

test("very long and hostile values are listed by row, not run, and do not overflow", async ({ page }) => {
  const long = "x".repeat(400);
  const rows = (...r: unknown[][]) => r.map((row) => row.map((value) => ({ value: String(value), type: String })));
  const buffer = await writeXlsxFile([
    { sheet: "Guests", data: rows(["guest_id", "name", "email", "vip"], [long, "<img src=x onerror=alert(1)>", long, long]) },
    { sheet: "Event", data: rows(["event_id", "event_name", "venue_capacity", "host_email", "reminder_gap_minutes", "rsvp_window_minutes"], ["EV-01", long, "-3", long, "abc", "0"]) },
  ] as any).toBuffer();
  await page.getByLabel("Excel file").setInputFiles(xlsx("long.xlsx", buffer));
  await page.getByRole("button", { name: "Check file and send invites" }).click();
  await expect(page.getByRole("status")).toContainText("Guests sheet, row 2");
  await expect(page.getByRole("status")).toContainText("venue_capacity must be a whole number");
  await expect(page.locator("#result img")).toHaveCount(0);
  expect(await hasHorizontalOverflow(page)).toBe(false);
});

test("a file over 1 MB is refused before upload", async ({ page }) => {
  const writes = countWrites(page, "/api/");
  await page.getByLabel("Excel file").setInputFiles(xlsx("big.xlsx", Buffer.alloc(1_100_000)));
  await page.getByRole("button", { name: "Check file and send invites" }).click();
  await expect(page.getByRole("status")).toContainText("larger than 1 MB");
  expect(writes.count).toBe(0);
});

test("double submit sends one request", async ({ page }) => {
  const writes = await stubWrites(page, "**/api/upload", { delayMs: 800, body: { ok: false, errors: [{ message: "stub" }] } });
  await page.getByLabel("Excel file").setInputFiles(TEMPLATE);
  const button = page.getByRole("button", { name: "Check file and send invites" });
  await button.click();
  await button.click({ force: true });
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toContainText("stub");
  expect(writes.count).toBe(1);
});

test("keyboard only", async ({ page }) => {
  await stubWrites(page, "**/api/upload", { body: OK });
  expect(await tabUntil(page, "#file")).toBe(true);
  await page.getByLabel("Excel file").setInputFiles(TEMPLATE);
  expect(await tabUntil(page, "button[type=submit]", 3)).toBe(true);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toContainText("Invites are going out");
  expect(await hasHorizontalOverflow(page)).toBe(false);
  await page.screenshot({ path: "test-results/screens-result.png", fullPage: true });
});
