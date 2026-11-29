// Visual QA — logs in as the demo user and screenshots every major page at
// mobile and desktop widths into qa/<page>-<width>.png
//
// Usage: npm run start (in another shell) then:
//   node --env-file=.env.local scripts/qa-screenshots.mjs [baseUrl]

import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";

const BASE = process.argv[2] ?? "http://localhost:3100";
const EMAIL = "dylan.miner@yale.edu";
const PASSWORD = "yale-passport-2026";

const WIDTHS = [375, 390, 430, 768, 1280, 1440];
const PAGES = [
  ["discover", "/discover"],
  ["connect", "/connect"],
  ["concierge", "/concierge"],
  ["profile", "/profile"],
  ["notifications", "/notifications"],
];

const out = new URL("../qa/", import.meta.url).pathname;
await mkdir(out, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();

// Login once (password path) — session persists in the context.
await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
await page.screenshot({ path: `${out}/login-1440.png`, fullPage: true });
await page.fill('input[name="email"]', EMAIL);
await page.fill('input[name="password"]', PASSWORD);
await page.click('button[type="submit"]:has-text("Sign in")');
await page.waitForURL(/discover/, { timeout: 15000 });
await page.waitForLoadState("networkidle");

for (const width of WIDTHS) {
  const mobile = width < 768;
  await page.setViewportSize({ width, height: mobile ? 844 : 900 });
  for (const [name, path] of PAGES) {
    await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" });
    if (name === "discover") {
      // Dylan's home city is empty — QA the populated view instead.
      await page.selectOption('select[aria-label="Explore a city"]', "Boston");
      await page.waitForTimeout(300);
    }
    await page.waitForTimeout(600); // fonts/images settle
    await page.screenshot({ path: `${out}/${name}-${width}.png`, fullPage: true });
    console.log(`${name}-${width}.png`);
  }
}

// mobile login band too
const page2 = await browser.newPage({ viewport: { width: 390, height: 844 } });
await page2.goto(`${BASE}/login`, { waitUntil: "networkidle" });
await page2.screenshot({ path: `${out}/login-390.png`, fullPage: true });

await browser.close();
console.log(`\nDone — screenshots in ${out}`);
