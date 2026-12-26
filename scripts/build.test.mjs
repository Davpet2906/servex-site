import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { Script } from 'node:vm';

execFileSync(process.execPath, ['scripts/build.mjs'], { stdio: 'inherit' });
const read = file => readFileSync(file, 'utf8');
const pages = ['index.html', '404.html', 'brand.html', 'privacy.html', 'terms.html',
  ...['blog', 'pricing', 'checkout'].flatMap(dir => readdirSync(dir).filter(f => f.endsWith('.html')).map(f => join(dir, f)))];
for (const file of pages) test(file + ': SEO, scripts, links and size', () => {
  const src = read(file), out = read(join('dist', file));
  assert.ok(Buffer.byteLength(out) <= Buffer.byteLength(src));
  for (const pattern of [/<title>[^<]*<\/title>/g, /<link rel="canonical"[^>]*>/g, /\b(?:href|src|id)="[^"]+"/g]) {
    // Minifier retains quoted attributes and removes only comments (not visible links).
    assert.deepEqual([...out.matchAll(pattern)].map(m => m[0]),
      [...src.replace(/<!--[\s\S]*?-->/g, '').matchAll(pattern)].map(m => m[0]));
  }
  const json = html => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  assert.deepEqual(json(out), json(src));
  for (const m of out.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) if (!m[1].includes('ld+json')) new Script(m[2]);
});
test('scripts parse; static SEO, pricing and header files remain identical', () => {
  for (const file of ['site.js', 'consent.js', 'cart.js']) new Script(read(join('dist', file)));
  for (const f of ['catalog.json','robots.txt','sitemap.xml','_headers','logo.svg']) assert.deepEqual(read('dist/'+f),read(f));
  for (const f of ['src','scripts','templates','package.json','package-lock.json','.git','wrangler.jsonc','.dev.vars']) assert.ok(!existsSync('dist/'+f), f);
});
