import { mkdir, readdir, readFile, writeFile, rm, copyFile, stat } from 'node:fs/promises';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { minify } from 'html-minifier-terser';
import CleanCSS from 'clean-css';
import { minify as minifyJS } from 'terser';
import { gzipSync, brotliCompressSync } from 'node:zlib';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = join(root, 'dist');
// Explicit public asset list: never upload source, build scripts, lockfiles or secrets.
const entries = ['index.html', '404.html', 'brand.html', 'privacy.html', 'terms.html',
  'blog', 'pricing', 'checkout', 'styles.css', 'cart.js', 'site.js', 'consent.js',
  'catalog.json', 'favicon.svg', 'logo.svg', 'logo-white.svg', 'logo-mark.svg',
  'logo-512.png', 'robots.txt', 'sitemap.xml', '_headers'];
const options = { collapseWhitespace: true, conservativeCollapse: true, removeComments: true,
  minifyCSS: true, minifyJS: { mangle: false, compress: false }, keepClosingSlash: true };
const metrics = { before: 0, after: 0, gzipBefore: 0, gzipAfter: 0, brBefore: 0, brAfter: 0 };
async function buildEntry(file) {
  const src = join(root, file), dest = join(output, file);
  if ((await stat(src)).isDirectory()) {
    for (const name of await readdir(src, { withFileTypes: true })) {
      if (name.isFile() && name.name.endsWith('.html')) await buildEntry(join(file, name.name));
    }
    return;
  }
  await mkdir(dirname(dest), { recursive: true });
  const extension = extname(file);
  if (!['.html', '.css', '.js'].includes(extension)) { await copyFile(src, dest); return; }
  const original = await readFile(src, 'utf8');
  let result;
  if (extension === '.html') {
    // JSON-LD stays data, not JavaScript; preserve every value and escape '<' in script data.
    const compact = original.replace(/(<script type="application\/ld\+json">)([\s\S]*?)(<\/script>)/g,
      (_, open, json, close) => open + JSON.stringify(JSON.parse(json)).replaceAll('<', '\\u003c') + close);
    result = await minify(compact, options);
  }
  // Use the same parsers as inline minification, without hand-written regex transforms.
  else if (extension === '.css') {
    const css = new CleanCSS({ level: 1, rebase: false }).minify(original);
    if (css.errors.length || css.warnings.length) throw new Error(css.errors.concat(css.warnings).join('\n'));
    result = css.styles;
  } else result = (await minifyJS(original, { mangle: false, compress: false })).code;
  await writeFile(dest, result);
  metrics.before += Buffer.byteLength(original); metrics.after += Buffer.byteLength(result);
  metrics.gzipBefore += gzipSync(original).length; metrics.gzipAfter += gzipSync(result).length;
  metrics.brBefore += brotliCompressSync(original).length; metrics.brAfter += brotliCompressSync(result).length;
}
await rm(output, { recursive: true, force: true });
for (const file of entries) await buildEntry(file);
console.log('Build totals for HTML/CSS/JS (bytes):', metrics);
