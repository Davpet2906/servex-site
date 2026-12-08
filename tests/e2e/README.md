# Navigation regression test (servexgroup.com and the CreditBar footer credit)

Reproduces the "small window that won't load" report in real Chromium with a **persistent profile**
(cookies, localStorage and HTTP cache are never cleared between steps).

Per round: direct visit, a click on the "Built by Servex Group" credit on CreditBar, closing the
new tab; a simulated deployment (new ETags) every 5 rounds; finally all tabs closed and reopened.
Desktop (1280x800) and mobile (Pixel 7) profiles.

## Run
1. `openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=t" -addext "subjectAltName=DNS:servexgroup.com,DNS:www.servexgroup.com,DNS:creditbar.am" -keyout key.pem -out cert.pem`
2. Build CreditBar's website: `npx expo export -p web --output-dir /tmp/cb` (in the CreditBar repo).
3. `SERVEX_DIR=$PWD EWB_JS=tests/e2e/ewb-extract.js KEY=key.pem CERT=cert.pem CB_DIR=/tmp/cb PORT=8443 node tests/e2e/server.mjs &`
4. `REAL=1 PORT=8443 NODE_TLS_REJECT_UNAUTHORIZED=0 node tests/e2e/run.mjs after desktop /tmp/pw-desktop 20`
   and the same with `mobile /tmp/pw-mobile`.

Chromium maps servexgroup.com, www.servexgroup.com and creditbar.am to the local server, which
applies this repo's `_headers` and Cloudflare's clean-URL and 404 rules. `ewb-extract.js` is the
popup code from expo-web-browser 58.0.7 (what CreditBar's footer used before the fix), for the
replica page served when `CB_DIR` is not set.
