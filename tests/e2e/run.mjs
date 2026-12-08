// Playwright reproduction for the ServexGroup accessibility bug.
// Persistent Chromium profile; storage and cache are NEVER cleared between steps.
// Usage (see tests/e2e/README.md):
//   REAL=1 PORT=8443 NODE_TLS_REJECT_UNAUTHORIZED=0 node tests/e2e/run.mjs <before|after> <desktop|mobile> <profileDir> [rounds]
// Exits 1 if any navigation fails, if the credit opens a sized popup, or if the new page keeps window.opener.
// Needs Playwright (not a site dependency): `npm i -g playwright` or set PLAYWRIGHT_DIR to a node_modules folder.
import { createRequire } from 'node:module';
const require = createRequire(process.env.PLAYWRIGHT_DIR ? process.env.PLAYWRIGHT_DIR + '/' : import.meta.url);
const { chromium, devices } = require('playwright');

const [mode = 'before', form = 'desktop', profile = '/tmp/pw-profile', roundsArg = '20'] = process.argv.slice(2);
const ROUNDS = Number(roundsArg);
const ctxOpts = form === 'mobile' ? { ...devices['Pixel 7'] } : { viewport: { width: 1280, height: 800 } };
delete ctxOpts.defaultBrowserType;
const ctx = await chromium.launchPersistentContext(profile, {
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }), headless: true, ignoreHTTPSErrors: true,
  args: ['--no-proxy-server', '--host-resolver-rules=MAP servexgroup.com 127.0.0.1:' + (process.env.PORT||8443) + ', MAP www.servexgroup.com 127.0.0.1:' + (process.env.PORT||8443) + ', MAP creditbar.am 127.0.0.1:' + (process.env.PORT||8443) + ', MAP *.googletagmanager.com ~NOTFOUND'],
  ...ctxOpts,
});
// Remap :443 -> :8443 transparently
await ctx.route(/^https:\/\/(www\.)?(servexgroup\.com|creditbar\.am)\//, (r) => r.continue());

const results = [];
let creditDom = null;
const consoleErrors = [];
const watch = (p, label) => {
  p.on('console', (m) => { if (m.type() === 'error') consoleErrors.push({ label, text: m.text().slice(0, 200) }); });
  p.on('pageerror', (e) => consoleErrors.push({ label, text: 'pageerror: ' + String(e).slice(0, 200) }));
  p.on('requestfailed', (r) => { if (!/googletagmanager/.test(r.url())) consoleErrors.push({ label, text: `requestfailed ${r.url()} ${r.failure()?.errorText}` }); });
};
async function checkServex(p) {
  await p.waitForLoadState('load', { timeout: 15000 }).catch(() => {});
  const info = await p.evaluate(() => ({
    href: location.href, title: document.title, h1: !!document.querySelector('h1'),
    css: [...document.styleSheets].some((s) => { try { return s.cssRules.length > 0; } catch { return false; } }),
    opener: window.opener !== null, w: innerWidth, h: innerHeight,
    nav: performance.getEntriesByType('navigation')[0]?.transferSize,
  })).catch((e) => ({ error: String(e).slice(0, 160) }));
  info.ok = !info.error && /servexgroup\.com\/?$/.test(info.href) && /Servex Group/.test(info.title) && info.h1 && info.css;
  return info;
}
const step = async (name, fn) => { const t = Date.now(); let r; try { r = await fn(); } catch (e) { r = { ok: false, error: String(e).slice(0, 200) }; } results.push({ name, ms: Date.now() - t, ...r }); };

// Warm the profile: a prior visit so cookies/localStorage/HTTP cache exist.
const warm = await ctx.newPage(); watch(warm, 'warm');
await warm.goto('https://servexgroup.com/'); await warm.evaluate(() => localStorage.setItem('servex-consent', 'granted'));
await warm.goto('https://servexgroup.com/brand'); await warm.close();

const cb = await ctx.newPage(); watch(cb, 'creditbar');
for (let i = 1; i <= ROUNDS; i++) {
  // 1 + 4: direct navigation with existing cookies and cached assets
  await step(`direct#${i}`, async () => { const p = await ctx.newPage(); watch(p, 'direct'); const resp = await p.goto('https://servexgroup.com/'); const r = await checkServex(p); r.status = resp?.status(); await p.close(); return r; });
  // 2 + 3: navigation through the CreditBar logo, repeatedly in the same session
  await step(`logo#${i}`, async () => {
    await cb.goto(process.env.REAL ? 'https://creditbar.am/about' : `https://creditbar.am/?mode=${mode}`);
    const sel = process.env.REAL ? '[aria-label="Built by Servex Group"]' : '#credit';
    await cb.locator(sel).scrollIntoViewIfNeeded();
    if (i === 1) creditDom = await cb.locator(sel).evaluate((e) => ({ tag: e.tagName, href: e.getAttribute('href'), target: e.getAttribute('target'), rel: e.getAttribute('rel') }));
        const [popup] = await Promise.all([ctx.waitForEvent('page', { timeout: 10000 }), cb.locator(sel).click()]);
    watch(popup, 'logo-popup');
    const r = await checkServex(popup);
    r.openedAs = (r.w <= 520 && form === 'desktop') ? 'small-popup-window' : 'tab';
    await popup.close(); // 6: close and reopen
    return r;
  });
  // 5: new deployment every 5 rounds (new ETags; HTML must revalidate)
  if (i % 5 === 0) { await fetch('https://127.0.0.1:' + (process.env.PORT||8443) + '/__deploy', { method: 'POST' }).catch(() => {}); results.push({ name: `deploy after #${i}`, ok: true }); }
}
// 6: close every tab, reopen fresh tab in the same profile
await cb.close();
await step('reopen-after-closing-all-tabs', async () => { const p = await ctx.newPage(); const resp = await p.goto('https://servexgroup.com/'); const r = await checkServex(p); r.status = resp?.status(); return r; });
await ctx.close();

const fails = results.filter((r) => r.ok === false);
const popupKinds = [...new Set(results.filter((r) => r.name.startsWith('logo')).map((r) => r.openedAs))];
console.log(JSON.stringify({ mode, form, creditDom, attempts: results.length, fails: fails.length, popupKinds,
  sampleLogo: results.find((r) => r.name === 'logo#1'), sampleDirect: results.find((r) => r.name === 'direct#1'),
  failures: fails.slice(0, 5), consoleErrors: consoleErrors.slice(0, 10), consoleErrorCount: consoleErrors.length }, null, 2));

const logo = results.filter((r) => r.name.startsWith('logo'));
const popupBug = logo.some((r) => r.opener || (r.w === 500 && r.h === 650));
if (fails.length || (mode === 'after' && popupBug)) process.exit(1);
