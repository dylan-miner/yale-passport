import { chromium } from "playwright";
const browser = await chromium.launch();
const TABS = ["discover","concierge","connect","profile"];
for (const width of [1440, 768, 390]) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 } })).newPage();
  await page.goto("http://localhost:3200", { waitUntil: "networkidle" });
  for (const tab of TABS) {
    const sel = width < 768
      ? `nav.fixed button:has-text("${tab}")`
      : `header nav button:has-text("${tab}")`;
    await page.locator(sel).dispatchEvent("click");
    await page.waitForTimeout(600);
    await page.screenshot({ path: `proto-shots/${tab}-${width}.png`, fullPage: true });
  }
  if (width === 1440) {
    await page.locator(`header nav button:has-text("discover")`).dispatchEvent("click");
    await page.waitForTimeout(300);
    for (const v of ["People","Events","Communities"]) {
      await page.locator(`.passport-subnav button:has-text("${v}")`).dispatchEvent("click");
      await page.waitForTimeout(400);
      await page.screenshot({ path: `proto-shots/discover-${v.toLowerCase()}-${width}.png`, fullPage: true });
    }
  }
  await page.close();
}
await browser.close();
console.log("done");
