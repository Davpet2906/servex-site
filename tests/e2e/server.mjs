// Local HTTPS replicas for reproducing the ServexGroup popup bug in real Chromium.
//   servexgroup.com      -> files from the servex-site repo, with its _headers applied
//                           (Cloudflare Workers static-assets semantics: clean URLs, 404.html)
//   www.servexgroup.com  -> 301 to the apex (same as the Cloudflare redirect rule)
//   creditbar.am         -> footer replica: MODE=before uses the exact expo-web-browser
//                           openBrowserAsync() web code; MODE=after uses the fixed <a> link.
// Chromium maps the real hostnames here with --host-resolver-rules.
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';

const SERVEX = process.env.SERVEX_DIR;
const PORT = Number(process.env.PORT || 8443);
const ewbWeb = fs.readFileSync(process.env.EWB_JS, 'utf8');
let deployId = 1; // bumped by POST /__deploy to simulate a new deployment

function parseHeaders(file) {
  const rules = []; let cur = null;
  for (const raw of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    if (!/^\s/.test(raw)) { cur = { pat: raw.trim(), h: {} }; rules.push(cur); continue; }
    const i = raw.indexOf(':'); cur.h[raw.slice(0, i).trim()] = raw.slice(i + 1).trim();
  }
  return rules;
}
const match = (pat, p) => new RegExp('^' + pat.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$').test(p);
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.xml': 'application/xml', '.txt': 'text/plain' };

function serveServex(req, res) {
  const url = new URL(req.url, 'https://servexgroup.com');
  let p = decodeURIComponent(url.pathname);
  const cands = p.endsWith('/') ? [p + 'index.html'] : [p, p + '.html', p + '/index.html'];
  let file = cands.map((c) => path.join(SERVEX, c)).find((f) => f.startsWith(SERVEX) && fs.existsSync(f) && fs.statSync(f).isFile());
  let status = 200;
  if (!file) { file = path.join(SERVEX, '404.html'); status = 404; }
  const h = { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'public, max-age=0, must-revalidate', etag: `W/"${deployId}-${fs.statSync(file).mtimeMs}"` };
  for (const r of parseHeaders(path.join(SERVEX, '_headers'))) if (match(r.pat, p)) Object.assign(h, Object.fromEntries(Object.entries(r.h).map(([k, v]) => [k.toLowerCase(), v])));
  if (status === 200 && req.headers['if-none-match'] === h.etag) { res.writeHead(304, h); return res.end(); }
  res.writeHead(status, h); res.end(fs.readFileSync(file));
}

const page = (mode) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CreditBar replica (${mode})</title></head>
<body style="font-family:system-ui;padding:40px">
<h1>CreditBar footer replica — ${mode}</h1>
${mode === 'before'
  ? `<div role="link" id="credit" tabindex="0" style="cursor:pointer;display:inline-flex;gap:6px">Built by <img src="https://servexgroup.com/logo-mark.svg" width="14" height="14" alt=""> Servex Group</div>
<script>
// Verbatim logic of expo-web-browser 58.0.7 ExpoWebBrowser.web openBrowserAsync() + getPopupFeaturesString()
${ewbWeb}
document.getElementById('credit').addEventListener('click', () => { openBrowserAsync('https://servexgroup.com'); });
</script>`
  : `<a id="credit" href="https://servexgroup.com" target="_blank" rel="noopener noreferrer">Built by <img src="https://servexgroup.com/logo-mark.svg" width="14" height="14" alt=""> Servex Group</a>`}
</body></html>`;

https.createServer({ key: fs.readFileSync(process.env.KEY), cert: fs.readFileSync(process.env.CERT) }, (req, res) => {
  const host = (req.headers.host || '').split(':')[0];
  if (req.method === 'POST' && req.url === '/__deploy') { deployId++; res.end(String(deployId)); return; }
  if (host === 'www.servexgroup.com') { res.writeHead(301, { location: 'https://servexgroup.com' + req.url }); return res.end(); }
  if (host === 'servexgroup.com') return serveServex(req, res);
  if (host === 'creditbar.am' && process.env.CB_DIR) {
    const u = new URL(req.url, 'https://creditbar.am'); let f = path.join(process.env.CB_DIR, decodeURIComponent(u.pathname));
    if (!(fs.existsSync(f) && fs.statSync(f).isFile())) f = fs.existsSync(f + '.html') ? f + '.html' : path.join(process.env.CB_DIR, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': /_expo\/static/.test(f) ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate' });
    return res.end(fs.readFileSync(f));
  }
  if (host === 'creditbar.am') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=0, must-revalidate', 'referrer-policy': 'strict-origin-when-cross-origin' }); return res.end(page(new URL(req.url, 'https://x').searchParams.get('mode') || 'before')); }
  res.writeHead(421); res.end();
}).listen(PORT, '127.0.0.1', () => console.log('listening', PORT));
