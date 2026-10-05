// End-to-end: real extension (content script + side panel + background) in headless Chromium,
// a fixture youtube.com page served via route interception, and the real backend on :8000.
// Run: cd tools/e2e && node e2e.mjs   (backend must be running; fixture mode is fine)
import { chromium } from 'playwright';
import path from 'node:path';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const ext = path.resolve('../../extension/dist/chrome-mv3');
const fixture = fs.readFileSync(path.resolve('fixtures/watch.html'), 'utf8');
const wav = fs.readFileSync(path.resolve('fixtures/silence.wav'));
const results = [];
const check = (name, fn) => Promise.resolve().then(fn).then(() => { results.push(['PASS', name]); console.error('PASS', name); }, async (e) => { results.push(['FAIL', `${name}: ${e.message}`]); console.error('FAIL', name, e.message.split('\n')[0]); await recover(); });
async function recover() {
  try {
    if (typeof panel === 'undefined' || panel.isClosed()) return;
    if (process.env.E2E_DEBUG) console.error('--- main text:', (await panel.locator('main').innerText().catch(() => '')).slice(0, 900));
    await panel.keyboard.press('Escape').catch(() => {});
    await panel.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
    await ctx.setOffline(false).catch(() => {});
    await panel.locator('nav[aria-label="Sections"] [role=tab]').filter({ hasText: /Settings|সেটিংস/ }).first().click({ timeout: 3000 }).catch(() => {});
    await panel.selectOption('#ui-language', 'en', { timeout: 3000 }).catch(() => {});
    await panel.locator('nav[aria-label="Sections"] [role=tab]').filter({ hasText: /Learn/ }).first().click({ timeout: 3000 }).catch(() => {});
  } catch { /* best effort */ }
}

const ctx = await chromium.launchPersistentContext('/tmp/pw-e2e-' + Date.now(), {
  headless: true,
  channel: 'chromium',
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--no-sandbox'],
  timeout: 60000,
  ignoreDefaultArgs: ['--disable-extensions'],
});
await ctx.route('https://www.youtube.com/**', (route) => {
  if (route.request().url().includes('/fixture/silence.wav')) {
    const range = route.request().headers()['range'];
    const m = range && range.match(/bytes=(\d+)-(\d*)/);
    const start = m ? Number(m[1]) : 0;
    const end = m && m[2] ? Number(m[2]) : wav.length - 1;
    const body = wav.subarray(start, end + 1);
    return route.fulfill({ status: m ? 206 : 200, body, headers: { 'Content-Type': 'audio/wav', 'Accept-Ranges': 'bytes', 'Content-Length': String(body.length), ...(m ? { 'Content-Range': `bytes ${start}-${end}/${wav.length}` } : {}) } });
  }
  return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fixture });
});

let sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker', { timeout: 20000 }));
const id = new URL(sw.url()).host;

const yt = await ctx.newPage();
const ytErrors = [];
yt.on('pageerror', (e) => ytErrors.push(String(e)));
await yt.goto('https://www.youtube.com/watch?v=rfscVS0vtbw');
await yt.waitForTimeout(1200);
const tabs = await sw.evaluate(() => chrome.tabs.query({}));
let ytTab = null;
for (const t of tabs) {
  const ok = await sw.evaluate((tid) => chrome.tabs.sendMessage(tid, { type: 'GET_CONTEXT' }).then((r) => r?.type === 'CONTEXT', () => false), t.id);
  if (ok) ytTab = t;
}
assert.ok(ytTab, 'youtube tab found via content script');

const panel = await ctx.newPage();
const panelErrors = [];
panel.on('pageerror', (e) => panelErrors.push(String(e)));
panel.on('console', (m) => { if (m.type() === 'error') panelErrors.push(m.text()); });
await panel.setViewportSize({ width: 360, height: 900 }); // narrow side panel
await panel.addInitScript(() => {
  window.__copied = [];
  window.__spoken = [];
  // Headless Chromium ships no voices; shim a Bengali + English voice so the Listen flow is testable.
  const voices = [
    { lang: 'en-US', name: 'Test English', localService: true, default: true },
    { lang: 'bn-BD', name: 'Test Bangla', localService: true, default: false },
  ];
  let current = null;
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
    getVoices: () => voices,
    addEventListener() {},
    removeEventListener() {},
    speak(u) { current = u; window.__spoken.push({ text: u.text, lang: u.lang, voice: u.voice?.name }); },
    cancel() { if (current) { const u = current; current = null; u.onend?.(); } },
    get speaking() { return !!current; },
  } });
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; this.voice = null; this.lang = ''; this.rate = 1; this.onend = null; this.onerror = null; } };
  const orig = navigator.clipboard?.writeText?.bind(navigator.clipboard);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.__copied.push(t); if (orig) await orig(t).catch(() => {}); } }, configurable: true });
});
await panel.goto(`chrome-extension://${id}/sidepanel.html?tabId=${ytTab.id}`);
await panel.waitForSelector('h1');
await panel.waitForTimeout(1500);
const main = () => panel.locator('main').innerText();
const header = () => panel.locator('header').innerText();
const mainTabs = () => panel.locator('nav[aria-label="Sections"] [role=tab]');
const tab = (name) => mainTabs().filter({ hasText: name }).first().click();

await check('context strip: video title, no-transcript chip, Bengali default, quota', async () => {
  const h = await header();
  assert.match(h, /Learn Python - Full Course/);
  assert.match(h, /No transcript yet/);
  assert.match(h, /বাংলা/);
  assert.match(h, /credits left|AI · /);
  assert.deepEqual(await mainTabs().allTextContents(), ['Learn', 'Practice', 'Revision', 'Saved', 'Settings']);
});

await check('Stuck here? without a source → honest caption-availability hint', async () => {
  await panel.getByRole('button', { name: /Stuck here\?/ }).click();
  await panel.waitForTimeout(300);
  assert.match(await main(), /Caption availability varies/);
});

await check('collect transcript → chips update; Stuck here? on the current cue builds a 15–30 s window', async () => {
  await yt.click('#show-transcript');
  await panel.getByRole('button', { name: 'Collect from transcript panel' }).click();
  await panel.waitForTimeout(600);
  assert.match(await header(), /YouTube transcript panel · Full transcript/);
  await yt.evaluate(() => { window.__fixture.t = 36; window.__fixture.play(); });
  await panel.waitForTimeout(1600);
  await panel.getByRole('button', { name: /Stuck here\?/ }).click();
  await panel.waitForSelector('#learning-card', { timeout: 15000 });
  await panel.waitForSelector('#learning-card :text("A simple explanation")', { timeout: 15000 });
  const card = await panel.locator('#learning-card').innerText();
  assert.match(card, /Original passage/i);
  assert.match(card, /YouTube transcript panel/);
  assert.match(card, /⏱ 0:28–0:50|⏱ 0:19–0:43|⏱ 0:28–0:43|⏱ 0:19–0:50/); // window around 0:34
  assert.match(card, /Use range to count/);
  assert.match(card, /Example/i);
  assert.match(card, /for i in range\(3\)/);
  assert.match(card, /AI-generated · FIXTURE/);
  await yt.evaluate(() => window.__fixture.pause());
});

await check('More detailed → detailed mode with separated extras/assumptions; Simpler returns', async () => {
  await panel.getByRole('button', { name: 'More detailed' }).click();
  await panel.waitForSelector('#learning-card :text("detailed explanation")', { timeout: 15000 });
  const card = await panel.locator('#learning-card').innerText();
  assert.match(card, /Extra examples \(beyond this passage\)/);
  assert.match(card, /Assumed, not stated/);
  await panel.getByRole('button', { name: 'Simpler' }).click();
  await panel.waitForSelector('#learning-card :text("A simple explanation")', { timeout: 15000 });
  assert.doesNotMatch(await panel.locator('#learning-card').innerText(), /Assumed, not stated/);
});

await check('seek from the learning card timestamp moves the YouTube player', async () => {
  await yt.evaluate(() => { window.__fixture.t = 5; });
  await panel.locator('#learning-card button:has-text("⏱")').first().click();
  await yt.waitForTimeout(600);
  const t = await yt.evaluate(() => window.__fixture.t);
  assert.ok(t >= 19 && t < 32, `player at ${t}`);
  await yt.evaluate(() => window.__fixture.pause());
});

await check('explicit selection (shift-click) overrides playhead; untimed warning absent', async () => {
  const opts = panel.locator('[role=option]');
  await opts.nth(3).click();
  await opts.nth(4).click({ modifiers: ['Shift'] });
  assert.match(await main(), /2 lines selected/);
  await panel.getByRole('button', { name: /Stuck here\?/ }).click();
  await panel.waitForTimeout(800);
  const card = await panel.locator('#learning-card').innerText();
  assert.match(card, /⏱ 0:28–0:43/);
  assert.match(card, /A for loop repeats/);
});

await check('Listen: reads the explanation aloud in the learning language, pauses the video, never reads code; Stop works; honest no-voice message', async () => {
  await yt.evaluate(() => { window.__fixture.play(); });
  await yt.waitForTimeout(300);
  await panel.locator('#learning-card').getByRole('button', { name: 'Listen' }).click();
  await panel.waitForTimeout(500);
  const spoken = await panel.evaluate(() => window.__spoken);
  assert.equal(spoken.length, 1);
  assert.equal(spoken[0].voice, 'Test Bangla');
  assert.match(spoken[0].text, /A simple explanation would appear here/);
  assert.doesNotMatch(spoken[0].text, /range\(3\)|print\(i\)/);
  assert.equal(await yt.evaluate(() => !window.__fixture.playing), true, 'video paused before speaking');
  await panel.locator('#learning-card').getByRole('button', { name: 'Stop' }).click();
  await panel.waitForTimeout(200);
  assert.equal(await panel.locator('#learning-card').getByRole('button', { name: 'Listen' }).count(), 1);
  // Tamil has no voice in the shim → honest message, no English fallback
  await tab('Settings');
  await panel.selectOption('#settings-learning-language', 'ta');
  await tab('Learn');
  await panel.locator('[role=option]').nth(3).click();
  await panel.getByRole('button', { name: /Stuck here\?/ }).click();
  await panel.waitForSelector('#learning-card button:has-text("Listen")', { timeout: 15000 });
  await panel.locator('#learning-card').getByRole('button', { name: 'Listen' }).click();
  await panel.waitForTimeout(300);
  assert.match(await panel.locator('#learning-card').innerText(), /No தமிழ் voice is installed/);
  assert.equal((await panel.evaluate(() => window.__spoken)).length, 1);
  await tab('Settings');
  await panel.selectOption('#settings-learning-language', 'bn');
  await tab('Learn');
  await panel.locator('[role=option]').nth(3).click();
  await panel.locator('[role=option]').nth(4).click({ modifiers: ['Shift'] });
  await panel.getByRole('button', { name: /Stuck here\?/ }).click();
  await panel.waitForSelector('#learning-card :text("A simple explanation")', { timeout: 15000 });
});

await check('Save card → Saved tab shows note with timestamp; persists across reload', async () => {
  await panel.getByRole('button', { name: 'Save card' }).click();
  await panel.waitForTimeout(400);
  await tab('Saved');
  await panel.waitForTimeout(300);
  assert.match(await main(), /A for loop repeats/);
  assert.match(await main(), /0:28/);
  await panel.reload();
  await panel.waitForSelector('h1');
  await tab('Saved');
  await panel.waitForTimeout(500);
  assert.match(await main(), /A for loop repeats/);
  await tab('Learn');
});

await check('Practise this → one question; wrong answer → feedback + revision card', async () => {
  await panel.getByRole('button', { name: 'Collect from transcript panel' }).click();
  await panel.waitForTimeout(500);
  const opts = panel.locator('[role=option]');
  await opts.nth(3).click();
  await opts.nth(4).click({ modifiers: ['Shift'] });
  await panel.getByRole('button', { name: /Stuck here\?/ }).click();
  await panel.waitForSelector('#learning-card button:has-text("Practise this")', { timeout: 15000 });
  await panel.getByRole('button', { name: 'Practise this' }).click();
  await panel.waitForSelector('#panel-practice input[type=radio]', { timeout: 15000 });
  assert.match(await main(), /Based only on the selected passage/);
  assert.equal(await panel.locator('#panel-practice input[type=radio]').count(), 4);
  await panel.locator('#panel-practice input[type=radio]').nth(2).check(); // wrong (fixture correct = 0)
  await panel.getByRole('button', { name: 'Check answer' }).click();
  await panel.waitForTimeout(500);
  const text = await main();
  assert.match(text, /Not quite\./);
  assert.match(text, /Why/i);
  assert.match(text, /Saved as a revision card/);
  assert.match(await header(), /Revision\s*1/);
});

await check('correct answer → no card created', async () => {
  await panel.getByRole('button', { name: 'Another question' }).click();
  await panel.waitForSelector('#panel-practice input[type=radio]', { timeout: 15000 });
  await panel.locator('#panel-practice input[type=radio]').nth(0).check();
  await panel.getByRole('button', { name: 'Check answer' }).click();
  await panel.waitForTimeout(400);
  assert.match(await main(), /Correct!/);
  const stored = await sw.evaluate(() => chrome.storage.local.get('revisionCards'));
  assert.equal(stored.revisionCards.length, 1);
  assert.equal(stored.revisionCards[0].timestampMs, 28000);
  assert.equal(stored.revisionCards[0].status, 'due');
});

await check('Revision queue: retry (correct → mastered), show mastered, reopen, delete; survives reload', async () => {
  await tab('Revision');
  await panel.waitForTimeout(300);
  assert.match(await main(), /1 due/);
  await panel.getByRole('button', { name: 'Retry' }).click();
  await panel.locator('#panel-revision input[type=radio]').nth(0).check();
  await panel.getByRole('button', { name: 'Check answer' }).click();
  await panel.waitForTimeout(400);
  assert.match(await main(), /Correct!/);
  await panel.reload();
  await panel.waitForSelector('h1');
  await tab('Revision');
  await panel.waitForTimeout(500);
  assert.match(await main(), /0 due/);
  assert.match(await main(), /1 mastered/);
  await panel.getByLabel('Show mastered').check();
  assert.match(await main(), /1 attempts/);
  await panel.getByRole('button', { name: 'Retry' }).click(); // reopen
  await panel.waitForTimeout(200);
  assert.match(await main(), /1 due/);
  await panel.getByRole('button', { name: 'Delete' }).click();
  await panel.waitForTimeout(200);
  assert.match(await main(), /No cards yet/);
  await tab('Learn');
});

await check('Share lesson: explicit, preview, copies only public fields, PNG export works', async () => {
  await panel.getByRole('button', { name: 'Collect from transcript panel' }).click();
  await panel.waitForTimeout(500);
  const opts = panel.locator('[role=option]');
  await opts.nth(3).click();
  await panel.getByRole('button', { name: /Stuck here\?/ }).click();
  await panel.waitForSelector('#learning-card button:has-text("Share lesson")', { timeout: 15000 });
  await panel.getByRole('button', { name: 'Practise this' }).click();
  await panel.waitForSelector('#panel-practice input[type=radio]', { timeout: 15000 });
  await panel.locator('#panel-practice input[type=radio]').nth(1).check();
  await panel.getByRole('button', { name: 'Check answer' }).click();
  await tab('Learn');
  await panel.getByRole('button', { name: 'Share lesson' }).click();
  await panel.waitForSelector('[role=dialog]');
  const dlg = await panel.locator('[role=dialog]').innerText();
  assert.match(dlg, /Preview/i);
  assert.match(dlg, /watch\?v=rfscVS0vtbw&t=28s/);
  assert.match(dlg, /plain YouTube link/);
  await panel.getByRole('button', { name: 'Copy lesson text' }).click();
  await panel.getByRole('button', { name: 'Copy timestamped video link' }).click();
  const copied = await panel.evaluate(() => window.__copied);
  assert.equal(copied.length, 2);
  assert.match(copied[0], /A for loop repeats/);
  assert.match(copied[0], /\[FIXTURE\] What does the selected passage say\?/);
  assert.doesNotMatch(copied[0], /Wrong A.*chosen|attempt|Not quite/);
  assert.equal(copied[1], 'https://www.youtube.com/watch?v=rfscVS0vtbw&t=28s');
  const dl = panel.waitForEvent('download', { timeout: 5000 });
  await panel.getByRole('button', { name: 'Download image' }).click();
  const file = await dl;
  assert.match(file.suggestedFilename(), /tutorly-lesson-28s\.png/);
  await panel.keyboard.press('Escape');
  assert.equal(await panel.locator('[role=dialog]').count(), 0);
});

await check('quota exhausted → actionable message; revision/saved remain usable', async () => {
  await panel.route('http://localhost:8000/v1/explain', (route) => route.fulfill({ status: 429, contentType: 'application/json', headers: { 'Retry-After': '3600' }, body: JSON.stringify({ error: { code: 'quota_exceeded', message: 'Daily limit reached for AI requests (0 left today) on the guest plan.' } }) }));
  await panel.locator('[role=option]').nth(5).click();
  await panel.getByRole('button', { name: /Stuck here\?/ }).click();
  await panel.waitForSelector('[role=status]:has-text("Daily limit reached")', { timeout: 10000 });
  assert.match(await main(), /Revision and saved cards still work/);
  await panel.unroute('http://localhost:8000/v1/explain');
  await panel.getByRole('button', { name: 'Dismiss' }).click();
});

await check('credits exhausted (402) → "buy a credit pack" message; nothing else breaks', async () => {
  await panel.route('http://localhost:8000/v1/explain', (route) => route.fulfill({ status: 402, contentType: 'application/json', body: JSON.stringify({ error: { code: 'credits_exhausted', message: 'You have 0 credits left and this needs 1.', balance: 0, needed: 1 } }) }));
  await panel.locator('[role=option]').nth(5).click();
  await panel.getByRole('button', { name: /Stuck here\?/ }).click();
  await panel.waitForSelector('[role=alert]:has-text("free credits are used up")', { timeout: 10000 });
  assert.match(await main(), /Buy a credit pack in Settings/);
  await panel.unroute('http://localhost:8000/v1/explain');
  await panel.getByRole('button', { name: 'Dismiss' }).click();
});

await check('provider billing failure → clear server-owner message', async () => {
  await panel.route('http://localhost:8000/v1/explain', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { code: 'provider_billing', message: 'x' } }) }));
  await panel.locator('[role=option]').nth(6).click();
  await panel.getByRole('button', { name: /Stuck here\?/ }).click();
  await panel.waitForSelector('[role=alert]', { timeout: 10000 });
  assert.match(await panel.locator('[role=alert]').innerText(), /billing problem on the server/);
  await panel.unroute('http://localhost:8000/v1/explain');
  await panel.getByRole('button', { name: 'Dismiss' }).click();
});

await check('language switch to Urdu → RTL explanation, card invalidated; Arabic RTL too', async () => {
  await tab('Settings');
  await panel.selectOption('#settings-learning-language', 'ur');
  await panel.waitForTimeout(300);
  assert.match(await header(), /اردو/);
  assert.match(await main(), /What works in اردو/);
  await tab('Learn');
  assert.equal(await panel.locator('#learning-card').count(), 0); // invalidated on language change
  await panel.locator('[role=option]').nth(3).click();
  await panel.getByRole('button', { name: /Stuck here\?/ }).click();
  await panel.waitForSelector('#learning-card [dir="rtl"][lang="ur"]', { timeout: 15000 });
  await tab('Settings');
  await panel.selectOption('#settings-learning-language', 'ar');
  await panel.waitForTimeout(200);
  assert.match(await header(), /العربية/);
  await panel.selectOption('#settings-learning-language', 'bn');
});

await check('interface language → Bengali (complete table); other UI locales not offered', async () => {
  const uiOptions = await panel.locator('#ui-language option').allTextContents();
  assert.deepEqual(uiOptions, ['English', 'বাংলা']);
  await panel.selectOption('#ui-language', 'bn');
  await panel.waitForTimeout(300);
  assert.deepEqual((await mainTabs().allTextContents()).map((t) => t.replace(/\d+$/, '')), ['শিখুন', 'অনুশীলন', 'রিভিশন', 'সংরক্ষিত', 'সেটিংস']);
  await tab('শিখুন');
  assert.match(await main(), /আটকে গেছেন\?/);
  await tab('সেটিংস');
  await panel.selectOption('#ui-language', 'en');
  await panel.waitForTimeout(200);
});

await check('plans/credits: packs from config in USD, one-time trial shown, checkout disabled, no sponsor slot without content', async () => {
  await tab('Settings');
  const text = await main();
  const plansApi = await fetch('http://localhost:8000/v1/plans').then((r) => r.json());
  if (plansApi.model === 'credits') {
    assert.match(text, /Credits/);
    assert.match(text, /credits left/);
    assert.match(text, /Free trial: \d+ credits, one time/);
    assert.match(text, /Credit packs/i);
    for (const p of plansApi.packs) {
      assert.match(text, new RegExp(`${p.name}[\\s\\S]*\\$${(p.price.amountMinor / 100).toFixed(2)}[\\s\\S]*· ${p.credits} credits`));
    }
    assert.doesNotMatch(text, /[০-৯]+\$/);
    assert.doesNotMatch(text, /Monthly[\s\S]*Yearly/); // subscription cards hidden in credits mode
  } else {
    const priced = plansApi.plans.find((p) => p.id === 'monthly').price;
    assert.match(text, /Free[\s\S]*Monthly[\s\S]*Yearly/);
    if (priced) {
      assert.match(text, new RegExp(`₹${Math.round(priced.amountMinor / 100)}\\s*/ month`));
      assert.match(text, /Best value/i);
    } else {
      assert.match(text, /Price not announced yet/);
    }
  }
  assert.match(text, /Subscriptions are not available yet|Purchases are not available yet|payments are not configured/);
  assert.doesNotMatch(text, /unlimited/i);
  assert.equal(await panel.locator('a[rel~="sponsored"]').count(), 0);
  await tab('Learn');
});

await check('theme toggle applies data-theme; reduced-motion safe', async () => {
  await tab('Settings');
  await panel.getByRole('radio', { name: 'Dark' }).click();
  assert.equal(await panel.evaluate(() => document.documentElement.getAttribute('data-theme')), 'dark');
  await panel.getByRole('radio', { name: 'System' }).click();
  assert.equal(await panel.evaluate(() => document.documentElement.getAttribute('data-theme')), null);
  await tab('Learn');
});

await check('SPA navigation clears transcript, card and practice; captionless video message', async () => {
  await yt.click('#nav');
  await panel.waitForTimeout(1800);
  assert.match(await header(), /Second Video/);
  assert.equal(await panel.locator('[role=option]').count(), 0);
  assert.equal(await panel.locator('#learning-card').count(), 0);
  await yt.click('#nav-nocaptions');
  await panel.waitForTimeout(1800);
  await panel.getByRole('button', { name: 'Collect from transcript panel' }).click();
  await panel.waitForTimeout(500);
  assert.match(await main(), /does not seem to offer a transcript/);
});

await check('live captions → partial scope chip', async () => {
  await panel.getByRole('button', { name: 'Record live captions' }).click();
  await yt.click('#cc');
  await yt.evaluate(() => window.__fixture.play());
  await panel.waitForTimeout(4500);
  await panel.getByRole('button', { name: 'Stop recording' }).click();
  await panel.waitForTimeout(500);
  assert.match(await header(), /Live captions · Partial/);
  await yt.evaluate(() => window.__fixture.pause());
});

await check('bad SRT → error; VTT import; pasted text untimed → no timestamp on card', async () => {
  await panel.setInputFiles('input[type=file]', { name: 'bad.srt', mimeType: 'text/plain', buffer: Buffer.from('this is not srt at all') });
  await panel.waitForTimeout(400);
  assert.match(await main(), /No SRT timing lines/);
  const vtt = 'WEBVTT\n\n00:00.000 --> 00:02.000\nImported one\n\n00:02.000 --> 00:04.000\nImported two\n';
  await panel.setInputFiles('input[type=file]', { name: 'caps.vtt', mimeType: 'text/vtt', buffer: Buffer.from(vtt) });
  await panel.waitForTimeout(400);
  assert.match(await header(), /Imported VTT · Full transcript/);
  await panel.getByRole('button', { name: 'Paste text' }).click();
  await panel.locator('#paste-text').fill('Pasted paragraph one about loops and more words here.\n\nPasted paragraph two.');
  await panel.getByRole('button', { name: 'Use this text' }).click();
  await panel.waitForTimeout(300);
  assert.match(await header(), /Pasted text · No timestamps/);
  await panel.locator('[role=option]').nth(0).click();
  await panel.getByRole('button', { name: /Stuck here\?/ }).click();
  await panel.waitForSelector('#learning-card :text("No timestamp (pasted text)")', { timeout: 15000 });
  assert.equal(await panel.locator('#learning-card button:has-text("⏱")').count(), 0);
});

await check('long script: 5,000-cue VTT renders within 5 s', async () => {
  let vtt = 'WEBVTT\n\n';
  for (let i = 0; i < 5000; i++) {
    const s = i * 2, e = s + 2;
    const f = (x) => `${String(Math.floor(x / 3600)).padStart(2, '0')}:${String(Math.floor((x % 3600) / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}.000`;
    vtt += `${f(s)} --> ${f(e)}\nCue number ${i} ${'বাংলা '.repeat(3)}\n\n`;
  }
  const t0 = Date.now();
  await panel.setInputFiles('input[type=file]', { name: 'long.vtt', mimeType: 'text/vtt', buffer: Buffer.from(vtt) });
  await panel.locator('[role=option]').nth(4999).waitFor({ state: 'attached', timeout: 10000 });
  const ms = Date.now() - t0;
  assert.ok(ms < 5000, `took ${ms} ms`);
});

await check('offline → banner, Stuck here? disabled', async () => {
  await ctx.setOffline(true);
  await panel.waitForTimeout(500);
  assert.match(await main(), /appear to be offline/);
  assert.equal(await panel.getByRole('button', { name: /Stuck here\?/ }).isDisabled(), true);
  await ctx.setOffline(false);
  await panel.waitForTimeout(300);
});

await check('MV3 background: timestamped tab opens after message; durable state intact', async () => {
  const before = new Set(ctx.pages());
  const newPage = ctx.waitForEvent('page', { timeout: 5000 });
  const resp = await panel.evaluate(() => chrome.runtime.sendMessage({ type: 'OPEN_VIDEO_AT', videoId: 'rfscVS0vtbw', ms: 61000 }));
  assert.equal(resp?.ok, true, `background replied ${JSON.stringify(resp)}`);
  const opened = [await newPage];
  // Pages opened by chrome.tabs.create attach after navigation starts, so route interception can miss them
  // (youtube.com is unreachable from the sandbox → error page). The navigation history keeps the requested URL.
  await panel.waitForTimeout(500);
  const cdp = await ctx.newCDPSession(opened[0]);
  const hist = await cdp.send('Page.getNavigationHistory');
  const urls = hist.entries.map((e) => e.url);
  assert.ok(urls.some((u) => /youtube\.com\/watch\?v=rfscVS0vtbw&t=61s/.test(u)), `opened ${urls.join(', ')} (${opened[0].url()})`);
  assert.equal(ctx.pages().filter((p) => !before.has(p)).length, 1);
  await opened[0].close();
  const stored = await sw.evaluate(() => chrome.storage.local.get(['localNotes', 'revisionCards', 'preferences']));
  assert.equal(stored.localNotes.length, 1);
  assert.equal(stored.preferences.contentLanguage, 'bn');
});

await check('no page errors in content script or panel', async () => {
  assert.deepEqual(ytErrors, []);
  assert.deepEqual(panelErrors.filter((e) => !/favicon|status of (402|429|503)/.test(e)), []);
});

try {
  await panel.setViewportSize({ width: 420, height: 1100 });
  await tab('Learn');
  await panel.screenshot({ path: '/tmp/e2e-panel.png', fullPage: true });
} catch (e) { console.error('screenshot skipped:', e.message.split('\n')[0]); }
await ctx.close();
for (const [s, n] of results) console.log(s, n);
const failed = results.filter(([s]) => s === 'FAIL').length;
console.log(`\n${results.length - failed}/${results.length} e2e checks passed`);
process.exit(failed ? 1 : 0);
