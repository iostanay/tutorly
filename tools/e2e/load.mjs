// Loads the built extension into headless Chromium (Playwright channel "chromium") and
// renders the side panel + popup pages. Used as the "loads unpacked in Chrome" check.
import { chromium } from 'playwright';
import path from 'node:path';

const ext = path.resolve('../../extension/dist/chrome-mv3');
const ctx = await chromium.launchPersistentContext('/tmp/pw-profile-' + Date.now(), {
  headless: true,
  channel: 'chromium',
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--no-sandbox'],
  timeout: 60000, ignoreDefaultArgs: ['--disable-extensions'],
});
let sw = ctx.serviceWorkers()[0];
if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 20000 });
const id = new URL(sw.url()).host;
console.log('extension id:', id, '| service worker:', sw.url());

const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(`chrome-extension://${id}/sidepanel.html`);
await page.waitForSelector('h1', { timeout: 10000 });
await page.waitForTimeout(1500);
console.log('sidepanel h1:', await page.textContent('h1'));
console.log('tabs:', await page.locator('nav[aria-label="Sections"] [role=tab]').allTextContents());
console.log('learn:', (await page.locator('main').innerText()).slice(0, 300).replace(/\n/g, ' | '));
await page.click('[role=tab]:has-text("Settings")');
await page.waitForTimeout(2500);
console.log('settings:', (await page.locator('main').innerText()).slice(0, 700).replace(/\n/g, ' | '));
await page.screenshot({ path: '/tmp/sidepanel.png', fullPage: true });

const pop = await ctx.newPage();
await pop.goto(`chrome-extension://${id}/popup.html`);
await pop.waitForSelector('h1');
await pop.waitForTimeout(1500);
console.log('popup:', (await pop.locator('main').innerText()).replace(/\n/g, ' | '));
await pop.screenshot({ path: '/tmp/popup.png' });
console.log('console errors:', errors);
await ctx.close();
