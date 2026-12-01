import { test, expect } from "@playwright/test";
import { guardDialogs, hasHorizontalOverflow } from "./helpers";

test.beforeEach(async ({ page }) => {
  guardDialogs(page);
  await page.goto("/");
});

test("an empty browser shows the labelled sample event", async ({ page }) => {
  await expect(page.getByRole("button", { name: /Annual Client Dinner \(sample\)/ })).toBeVisible();
  await expect(page.locator("#count")).toHaveText("36");
  await expect(page.getByText("of 40 seats · Closed")).toBeVisible();
});

test("headcount opens the seating plan beside the details; a name finds its guest row", async ({ page }) => {
  await page.locator("#planbtn").click();
  await expect(page.locator("#planbtn")).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(".table")).toHaveCount(5);
  await expect(page.locator(".pick")).toHaveCount(36);
  const box = await page.locator("#plan").boundingBox();
  const side = await page.locator("#split aside").boundingBox();
  expect(side!.x).toBeGreaterThan(box!.x + box!.width - 1); // details sit to the right of the tables
  await page.locator(".pick", { hasText: /^Kabir Mehta$/ }).click();
  await expect(page.locator(".row.hit")).toContainText("Kabir Mehta");
  expect(await hasHorizontalOverflow(page)).toBe(false);
  // names never overlap each other
  const overlaps = await page.evaluate(() => {
    const r = [...document.querySelectorAll(".pick span")].map((e) => { const g = document.createRange(); g.selectNodeContents(e); return [...g.getClientRects()]; }).flat();
    let n = 0;
    for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) if (r[i].left < r[j].right && r[j].left < r[i].right && r[i].top < r[j].bottom && r[j].top < r[i].bottom) n++;
    return n;
  });
  expect(overlaps).toBe(0);
  await page.locator("#planbtn").click();
  await expect(page.locator("#plan")).toBeHidden();
});

test("details dropdowns show dietary needs and the silent VIP", async ({ page }) => {
  await page.getByText("Dietary needs").click();
  await expect(page.locator("#dietbox")).toContainText("Vegetarian");
  await expect(page.locator("#needbox")).toContainText("ESCALATION");
});

test("an event uploaded in this browser appears as a card with its real data", async ({ page }) => {
  const id = "11111111-1111-1111-1111-111111111111";
  await page.route(`**/api/event?id=${id}`, (r) => r.fulfill({ json: { ok: true, event: { id, code: "EV-09", name: "<b>Dealer Meet</b>", capacity: 10, host_email: "h@x.com", closes_at: new Date(Date.now() + 6e5).toISOString(), closed_at: null },
    guests: [{ guest_code: "G001", name: "Asha <img src=x onerror=alert(1)>", vip: false, state: "yes", party_size: 3, first_yes_at: new Date().toISOString(), dietary: [], final_status: null, final_seats: null, last_reply: "Yes, three of us", last_outcome: "attending" },
             { guest_code: "G002", name: "Ravi", vip: true, state: "pending", party_size: 0, first_yes_at: null, dietary: [], final_status: null, final_seats: null, last_reply: null, last_outcome: null }] } }));
  await page.evaluate((x) => localStorage.setItem("bb-events", JSON.stringify([x])), id);
  await page.reload();
  await expect(page.getByRole("button", { name: /<b>Dealer Meet<\/b>/ })).toBeVisible(); // shown as text, not markup
  await expect(page.locator("#count")).toHaveText("3");
  await expect(page.getByText("seats held so far, of 10")).toBeVisible();
  await expect(page.locator("#guestbox")).toContainText("Said yes");
  await expect(page.locator("#needbox")).toContainText("VIP with no reply yet");
  await expect(page.locator("#detail img")).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText("of 40 seats · Closed")).toBeVisible();
});
