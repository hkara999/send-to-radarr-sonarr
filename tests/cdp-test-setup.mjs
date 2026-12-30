// First-run detection + settings page tests, in a throwaway browser profile over the DevTools protocol.
import { writeFileSync } from 'node:fs';
const port = process.argv[2];
const screenshotPath = process.argv[3] || '';
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const targets = async () => (await fetch(`${base}/json/list`)).json();

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const pending = new Map();
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
    ws.onerror = reject;
    ws.onopen = () => resolve({
      send: (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); }),
      close: () => ws.close()
    });
  });
}
async function evaluate(conn, expression, userGesture = false) {
  const r = await conn.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture });
  if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails.exception ?? r.result.exceptionDetails));
  return r.result.result.value;
}

let sw;
// Other built-in extensions can also have a background.js: pick ours by name.
for (let i = 0; i < 40 && !sw; i++) {
  await sleep(500);
  try {
    for (const t of (await targets()).filter((t) => t.type === 'service_worker' && t.url.endsWith('/background.js'))) {
      const c = await connect(t.webSocketDebuggerUrl);
      const name = await evaluate(c, 'chrome.runtime.getManifest().name').catch(() => '');
      c.close();
      if (name === 'Send to Radarr / Sonarr') { sw = t; break; }
    }
  } catch {}
}
if (!sw) { console.log('FAIL: extension service worker not found'); process.exit(1); }
const extId = new URL(sw.url).host;
const conn = await connect(sw.webSocketDebuggerUrl);
const ev = (e) => evaluate(conn, e);

let failed = 0;
const check = (label, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? '  ' + detail : ''}`); };
const hasMenu = (id) => ev(`chrome.contextMenus.update('${id}', {}).then(() => true, () => false)`);
const config = () => ev('loadConfig()');
const optionTabs = async () => (await targets()).filter((t) => t.type === 'page' && t.url.includes('/options.html'));
async function closeOptionTabs() { for (const t of await optionTabs()) await fetch(`${base}/json/close/${t.id}`); await sleep(300); }
async function waitFor(fn, ms = 15000) { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await fn(); if (v) return v; await sleep(250); } return v; }
async function rerunSetup() { await closeOptionTabs(); await ev('chrome.storage.local.clear()'); const ran = await ev('ensureSetup()'); await sleep(400); return ran; }

const m = await ev('chrome.runtime.getManifest()');
console.log(`version ${m.version}  permissions=${m.permissions.join(',')}  hosts=${m.host_permissions.join(',')}`);
check('A no "tabs" permission needed', !m.permissions.includes('tabs'));

// A. Fresh install: detection ran by itself.
const first = await waitFor(async () => { const c = await config(); return c.setupDone ? c : null; });
check('A first run finished on its own', Boolean(first));
check('A Radarr found and switched on', first?.apps.radarr.url === 'http://localhost:7878' && first.apps.radarr.enabled, JSON.stringify(first?.apps.radarr));
check('A Sonarr found and switched on', first?.apps.sonarr.url === 'http://localhost:8989' && first.apps.sonarr.enabled, JSON.stringify(first?.apps.sonarr));
check('A settings page opened as a welcome', Boolean(await waitFor(async () => (await optionTabs()).some((t) => t.url.endsWith('?firstrun=1')))));
await sleep(500);
check('A both menu entries present', await hasMenu('send-to-radarr') && await hasMenu('send-to-sonarr'));
check('A no "set up" entry', !(await hasMenu('open-setup')));
check('A setup does not run twice', await ev('ensureSetup()') === false);

// C. Probing.
const p = (id, url) => ev(`probe('${id}', '${url}')`);
check('C Radarr at its address', JSON.stringify(await p('radarr', 'http://localhost:7878')) === '{"status":"found","url":"http://localhost:7878"}');
check('C wrong app at an address is not accepted', (await p('sonarr', 'http://localhost:7878')).status === 'other');
check('C nothing listening', (await p('radarr', 'http://localhost:59999')).status === 'unreachable');
check('C host without permission is not contacted', (await p('radarr', 'http://example.com')).status === 'no-access');
check('C wrong URL-base guess corrected', (await p('radarr', 'http://localhost:7878/radarr')).url === 'http://localhost:7878');
check('C found under 127.0.0.1 too', (await p('sonarr', 'http://127.0.0.1:8989/')).url === 'http://127.0.0.1:8989');
check('C login page alone identifies the app', await ev(`identify('Radarr', { finalUrl: 'http://nas:7878/radarr/login?returnUrl=%2Fradarr%2F', html: '<html><head><title>Login - Radarr</title></head></html>' })`) === 'http://nas:7878/radarr');
check('C other login page rejected', await ev(`identify('Radarr', { finalUrl: 'http://nas:8989/login', html: '<title>Login - Sonarr</title>' })`) === null);
check('C app-reported URL base used', await ev(`identify('Sonarr', { finalUrl: 'https://media.example.com/', html: "<script>window.Sonarr = {\\n urlBase: '/sonarr'\\n};</script>" })`) === 'https://media.example.com/sonarr');

// D. Only one app installed (Sonarr's port pointed at nothing).
await ev('APPS.sonarr.port = 59998');
check('D setup reruns after reset', await rerunSetup() === true);
let c = await config();
check('D Radarr on, Sonarr off', c.apps.radarr.enabled && !c.apps.sonarr.enabled, JSON.stringify(c.apps));
check('D only the Radarr entry is in the menu', await hasMenu('send-to-radarr') && !(await hasMenu('send-to-sonarr')) && !(await hasMenu('open-setup')));

// E. Neither installed.
await ev('APPS.radarr.port = 59997');
await rerunSetup();
c = await config();
check('E both off', !c.apps.radarr.enabled && !c.apps.sonarr.enabled);
check('E menu offers setup instead', await hasMenu('open-setup') && !(await hasMenu('send-to-radarr')));
check('E sending to a missing app does nothing', await ev(`sendPhrase('open-setup', 'x', null)`) === null);
let page = await waitFor(async () => (await optionTabs())[0]);
let pc = await connect(page.webSocketDebuggerUrl);
const banner = await waitFor(() => evaluate(pc, `document.getElementById('banner').hidden ? '' : document.getElementById('banner').textContent`));
check('E welcome page says nothing was found', /were not found on this computer/.test(banner || ''), banner);
pc.close();

// F. Addresses saved by version 1.x are carried over.
await ev(`chrome.storage.sync.set({ radarrUrl: 'http://127.0.0.1:7878/' })`);
await ev('APPS.radarr.port = 7878; APPS.sonarr.port = 8989');
await rerunSetup();
c = await config();
check('F old Radarr address kept', c.apps.radarr.url === 'http://127.0.0.1:7878' && c.apps.radarr.enabled, JSON.stringify(c.apps.radarr));
await ev(`chrome.storage.sync.clear()`);

// G. Settings page on a normal first run.
await rerunSetup();
page = await waitFor(async () => (await optionTabs()).find((t) => t.url.endsWith('?firstrun=1')));
pc = await connect(page.webSocketDebuggerUrl);
const statuses = () => evaluate(pc, `[...document.querySelectorAll('[data-role="status"]')].map(e => e.textContent).join('|')`);
check('G both shown as connected', await waitFor(async () => (await statuses()) === 'Connected|Connected'), await statuses());
check('G welcome banner', /Found Radarr and Sonarr on this computer/.test(await evaluate(pc, `document.getElementById('banner').textContent`)));
check('G no script errors on the page', await evaluate(pc, `typeof save === 'function' && typeof detect === 'function'`));
if (screenshotPath) {
  await pc.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await sleep(600);
  const shot = await pc.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(screenshotPath, Buffer.from(shot.result.data, 'base64'));
  console.log('screenshot saved');
}

// H. Saving from the settings page.
await evaluate(pc, `document.getElementById('sonarr-url').value = 'http://127.0.0.1:8989/'; document.getElementById('radarr-enabled').checked = false; document.getElementById('save').click()`, true);
check('H "Saved" shown', await waitFor(() => evaluate(pc, `document.getElementById('message').textContent === 'Saved'`)));
c = await config();
check('H Sonarr address saved, tidied', c.apps.sonarr.url === 'http://127.0.0.1:8989' && c.apps.sonarr.enabled, JSON.stringify(c.apps.sonarr));
check('H Radarr switched off', !c.apps.radarr.enabled);
await sleep(500);
check('H menu follows the settings', !(await hasMenu('send-to-radarr')) && await hasMenu('send-to-sonarr'));
check('H statuses', await statuses() === 'Off|Connected', await statuses());

await evaluate(pc, `document.getElementById('radarr-url').value = 'ftp://nope'; document.getElementById('radarr-enabled').checked = true; document.getElementById('save').click()`, true);
check('H bad address refused', await waitFor(() => evaluate(pc, `document.getElementById('message').classList.contains('error')`)));
check('H bad address not saved', (await config()).apps.radarr.enabled === false);

await evaluate(pc, `document.getElementById('radarr-url').value = 'http://localhost:59999'; document.getElementById('save').click()`, true);
check('H wrong address reported', await waitFor(async () => (await statuses()) === 'No answer|Connected'), await statuses());

// "Look on this computer again" puts things right.
await evaluate(pc, `document.getElementById('detect').click()`, true);
check('H detect again restores both', await waitFor(async () => (await statuses()) === 'Connected|Connected'), await statuses());
await sleep(500);
c = await config();
check('H detect again saved', c.apps.radarr.url === 'http://localhost:7878' && c.apps.radarr.enabled && c.apps.sonarr.enabled, JSON.stringify(c.apps));
check('H both menu entries back', await hasMenu('send-to-radarr') && await hasMenu('send-to-sonarr'));
pc.close();

// I. Sending still works, and reuse works without the "tabs" permission.
await closeOptionTabs();
const r1 = await ev(`sendPhrase('send-to-radarr', 'The Matrix', null)`);
check('I new tab when none open', r1.reused === false && r1.url === 'http://localhost:7878/add/new?term=The%20Matrix', JSON.stringify(r1));
await sleep(1500);
const r2 = await ev(`sendPhrase('send-to-radarr', 'Alien', null)`);
check('I open tab reused', r2.reused === true && r2.tabId === r1.tabId, JSON.stringify(r2));

conn.close();
console.log(failed ? `FAILED (${failed})` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
