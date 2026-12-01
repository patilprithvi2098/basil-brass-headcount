// Captures stills and one walkthrough clip of the LIVE site for the demo video.
// Run: node scripts/capture-demo.mjs   → demo-assets/
// Uses installed Chrome with a clean temporary profile. Uploads only S08 (no host, so no email is sent).
import { chromium } from '@playwright/test';
import { mkdirSync, renameSync } from 'node:fs';

const SITE = process.env.SITE || 'https://basil-brass-headcount-cyan.vercel.app';
const OUT = 'demo-assets';
const EVENTS = [ // order = card order; first one opens
  'f3910fd1-740b-44d9-85c2-8b6038951d5d', // S06 odd replies, 6 seated
  'a0ffe113-4d28-43b4-a0ac-96e87e94db80', // S02 capacity, waitlist
  '8d5b9ef5-3534-4383-9136-07af24da17b9', // S03 silent VIP
  'd346c43e-e04e-4343-b02c-c3087cbbc8f9', // S01 happy path
  '8a035fb3-1f94-43f3-95fa-57823732fa1e', // S07 exact fill
];
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome' });
const ctx = await browser.newContext({
  viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2,
  recordVideo: { dir: OUT, size: { width: 1600, height: 900 } },
});
const page = await ctx.newPage();
const pause = (ms = 1800) => page.waitForTimeout(ms);
let n = 0;
const shot = async (name, opts = {}) => { await page.screenshot({ path: `${OUT}/${String(++n).padStart(2, '0')}-${name}.png`, ...opts }); };

// 1. First visit: only the sample event
await page.goto(SITE); await page.waitForLoadState('networkidle'); await pause(2500);
await shot('first-visit');

// 2. A bad file: clear error, nobody emailed
await page.setInputFiles('#file', 'test-files/stress/S08.xlsx'); await pause(800);
await page.locator('#form button[type=submit], #form button').last().click();
await page.locator('#result').filter({ hasText: /Event/ }).waitFor({ timeout: 15000 }); await pause(2500);
await shot('bad-file-error');

// 3. Real events from the live test run
await page.evaluate((ids) => localStorage.setItem('bb-events', JSON.stringify(ids)), EVENTS);
await page.reload(); await page.waitForLoadState('networkidle'); await pause(3000);
await shot('card-flow');
for (let i = 0; i < 3; i++) { await page.click('#next'); await pause(1400); }
await shot('card-flow-moved');
for (let i = 0; i < 3; i++) { await page.click('#prev'); await pause(1000); }
await pause(1500);
await page.locator('#detail').scrollIntoViewIfNeeded(); await pause(1500);
await shot('event-detail');

// 4. Seating plan split view
await page.click('#planbtn'); await pause(2500);
await page.locator('#split').scrollIntoViewIfNeeded(); await pause(1200);
await shot('seating-plan');
const picks = page.locator('#plan .pick');
for (let i = 0; i < Math.min(3, await picks.count()); i++) { await picks.nth(i * 2).click(); await pause(1500); }
await shot('seat-picked');

// 5. Dropdowns
for (const id of ['dietbox', 'replybox']) {
  await page.click(`#${id} summary`); await pause(1800);
  await page.locator(`#${id}`).scrollIntoViewIfNeeded(); await pause(800);
  await shot(`dropdown-${id}`);
}

// 6. Waitlist event (S02) and silent VIP (S03)
for (const [i, name] of [[1, 'waitlist-S02'], [2, 'silent-vip-S03']]) {
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'smooth' })); await pause(1200);
  await page.click(`.card[data-i="${i}"]`); await pause(2500);
  await page.locator('#detail').scrollIntoViewIfNeeded(); await pause(1500);
  await shot(name);
}
await page.click('#needbox summary').catch(() => {}); await pause(1800);
await page.locator('#needbox').scrollIntoViewIfNeeded(); await pause(1000);
await shot('needs-you-S03');

const video = page.video();
await ctx.close(); await browser.close();
renameSync(await video.path(), `${OUT}/walkthrough.webm`);
console.log(`done: ${n} stills + walkthrough.webm in ${OUT}/`);
