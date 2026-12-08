// Regression checks for servexgroup.com accessibility (no dependencies).
// Run: node --test tests/site.test.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const root = new URL('..', import.meta.url).pathname;
const read = (f) => readFileSync(join(root, f), 'utf8');
const walk = (d) => readdirSync(join(root, d)).flatMap((f) => {
  const p = join(d, f);
  if (/^(\.git|node_modules|tests|templates|src)$/.test(f)) return [];
  return statSync(join(root, p)).isDirectory() ? walk(p) : [p];
});
const pages = walk('.').filter((f) => f.endsWith('.html'));

function headerRules() {
  const rules = []; let cur;
  for (const line of read('_headers').split('\n')) {
    if (!line.trim()) continue;
    if (!/^\s/.test(line)) { cur = { pattern: line.trim(), h: {} }; rules.push(cur); continue; }
    const i = line.indexOf(':'); cur.h[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
  }
  return rules;
}

test('CSP allows the Cloudflare Web Analytics beacon that Cloudflare injects', () => {
  const csp = headerRules().find((r) => r.pattern === '/*').h['content-security-policy'];
  assert.match(csp, /script-src [^;]*https:\/\/static\.cloudflareinsights\.com/);
  assert.match(csp, /connect-src [^;]*https:\/\/cloudflareinsights\.com/);
  // Protections stay in place
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.doesNotMatch(csp, /\*;|script-src \*/);
});

test('HTML is never cached long-term (no Cache-Control rule matches pages)', () => {
  for (const r of headerRules()) {
    if (!r.h['cache-control']) continue;
    assert.ok(/\.(css|svg|png|js)$/.test(r.pattern), `cache rule on ${r.pattern} could match HTML`);
  }
});

test('no service worker or web manifest is shipped', () => {
  for (const f of ['sw.js', 'service-worker.js', 'serviceworker.js', 'manifest.json', 'site.webmanifest']) assert.ok(!existsSync(join(root, f)), f);
  for (const p of pages) assert.doesNotMatch(read(p), /serviceWorker\.register/, p);
});

test('every page loads consent.js (which removes legacy service workers and storage) at the same version', () => {
  const versions = new Set();
  for (const p of pages) {
    const m = read(p).match(/\/consent\.js\?v=(\d+)/);
    assert.ok(m, `${p} does not load consent.js`);
    versions.add(m[1]);
  }
  assert.equal(versions.size, 1, `mixed consent.js versions: ${[...versions]}`);
  const js = read('consent.js');
  assert.match(js, /getRegistrations\(\)[\s\S]*unregister\(\)/);
  assert.match(js, /caches\.delete/);
  assert.match(js, /indexOf\('rmz\.'\) === 0/);
  assert.doesNotMatch(js, /localStorage\.clear\(\)/, 'must keep servex-consent and servex-cart-v1');
});

test('every page uses one stylesheet version', () => {
  const v = new Set(pages.map((p) => (read(p).match(/styles\.css\?v=(\d+)/) || [])[1]));
  assert.equal(v.size, 1, `mixed styles.css versions: ${[...v]}`);
});

test('canonical links use the apex https domain', () => {
  for (const p of pages.filter((p) => !/404/.test(p))) {
    const m = read(p).match(/<link rel="canonical" href="([^"]+)"/);
    if (m) assert.match(m[1], /^https:\/\/servexgroup\.com\//, p);
  }
});
