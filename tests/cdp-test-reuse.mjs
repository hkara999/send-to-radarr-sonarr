// Drives the unpacked extension in a throwaway browser profile over the DevTools protocol.
const port = process.argv[2];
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
async function evaluate(conn, expression) {
  const r = await conn.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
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
const conn = await connect(sw.webSocketDebuggerUrl);
// Let first-run detection finish, then close the welcome tab it opens.
for (let i = 0; i < 60; i++) { await sleep(500); if ((await evaluate(conn, 'loadConfig()')).setupDone) break; }
await sleep(1500);
for (const t of (await targets()).filter((t) => t.type === 'page' && t.url.includes('/options.html'))) await fetch(`${base}/json/close/${t.id}`);
await sleep(500);

let failed = 0;
const check = (label, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? '  ' + detail : ''}`); };
const send = (menu, phrase, src = 'null') => evaluate(conn, `sendPhrase(${JSON.stringify(menu)}, ${JSON.stringify(phrase)}, ${src})`);
const tabs = () => evaluate(conn, `chrome.tabs.query({}).then(ts => ts.map(t => ({ id: t.id, url: t.pendingUrl || t.url, active: t.active, windowId: t.windowId })))`);
const count = async () => (await tabs()).length;
const tabById = async (id) => (await tabs()).find((t) => t.id === id);
async function searchBox(url) {
  let page;
  for (let i = 0; i < 20 && !page; i++) { await sleep(300); page = (await targets()).find((t) => t.type === 'page' && t.url === url); }
  if (!page) return null;
  const pc = await connect(page.webSocketDebuggerUrl);
  let box = null;
  for (let i = 0; i < 30 && box === null; i++) { await sleep(400); box = await evaluate(pc, `(document.querySelector('input[name="movieLookup"], input[name="seriesLookup"]') || {}).value ?? null`); }
  pc.close();
  return box;
}

console.log('version:', await evaluate(conn, 'chrome.runtime.getManifest().version'), ' permissions:', (await evaluate(conn, 'chrome.runtime.getManifest().permissions')).join(','));
for (const id of ['send-to-radarr', 'send-to-sonarr']) check(`menu ${id} registered`, await evaluate(conn, `chrome.contextMenus.update('${id}', {}).then(() => true, () => false)`));

// 1. Nothing open yet: opens a new tab.
let n = await count();
const r1 = await send('send-to-radarr', 'The Matrix');
check('1 no Radarr tab -> new tab', r1.reused === false && await count() === n + 1, JSON.stringify(r1));
check('1 search box filled', await searchBox(r1.url) === 'The Matrix');

// 2. Radarr tab now open: reuse it, no extra tab.
n = await count();
const r2 = await send('send-to-radarr', '  Alien\n ');
check('2 Radarr tab open -> reused same tab', r2.reused === true && r2.tabId === r1.tabId && await count() === n, JSON.stringify(r2));
check('2 reused tab is at the new search', (await tabById(r1.tabId)).url === 'http://localhost:7878/add/new?term=Alien');
check('2 reused tab brought to front', (await tabById(r1.tabId)).active === true);
check('2 search box shows the new phrase', await searchBox(r2.url) === 'Alien');

// 3. Sonarr must not grab the Radarr tab.
n = await count();
const r3 = await send('send-to-sonarr', 'Severance');
check('3 Sonarr with only Radarr open -> new tab', r3.reused === false && r3.tabId !== r1.tabId && await count() === n + 1, JSON.stringify(r3));
check('3 Radarr tab left alone', (await tabById(r1.tabId)).url === 'http://localhost:7878/add/new?term=Alien');

// 4. Radarr must not grab the Sonarr tab either; goes back to its own.
n = await count();
const r4 = await send('send-to-radarr', 'Heat');
check('4 Radarr again -> its own tab, not Sonarr', r4.reused === true && r4.tabId === r1.tabId && await count() === n, JSON.stringify(r4));
check('4 Sonarr tab left alone', (await tabById(r3.tabId)).url === 'http://localhost:8989/add/new?term=Severance');

// 5. Tab opened under another name for this computer, on a different page of the app.
await evaluate(conn, `chrome.tabs.remove(${r3.tabId})`);
const other = await evaluate(conn, `chrome.tabs.create({ url: 'http://127.0.0.1:8989/calendar', active: false }).then(t => t.id)`);
await sleep(2500);
n = await count();
const r5 = await send('send-to-sonarr', 'Fargo');
check('5 Sonarr open as 127.0.0.1/calendar -> reused', r5.reused === true && r5.tabId === other && await count() === n, JSON.stringify(r5));
check('5 kept the address the tab was using', r5.url === 'http://127.0.0.1:8989/add/new?term=Fargo');
check('5 search box filled', await searchBox(r5.url) === 'Fargo');

// 6. Unrelated tab on the same machine but another port is not mistaken for the app.
await evaluate(conn, `chrome.tabs.remove(${r1.tabId})`);
await evaluate(conn, `chrome.tabs.create({ url: 'http://localhost:8989/', active: false })`);
await sleep(1500);
n = await count();
const r6 = await send('send-to-radarr', 'Ronin');
check('6 only Sonarr tabs open -> Radarr opens new tab', r6.reused === false && await count() === n + 1, JSON.stringify(r6));

// 7. Two Radarr tabs: prefers the one in the window the phrase came from, most recently used.
const second = await evaluate(conn, `chrome.tabs.create({ url: 'http://localhost:7878/calendar', active: true }).then(t => t.id)`);
await sleep(2000);
const src = await tabById(second);
n = await count();
const r7 = await send('send-to-radarr', 'Dune', JSON.stringify({ id: -1, index: 0, windowId: src.windowId }));
check('7 two Radarr tabs -> reuses most recently used', r7.reused === true && r7.tabId === second && await count() === n, JSON.stringify(r7));

check('8 empty selection ignored', await send('send-to-radarr', '  \n ') === null);

conn.close();
console.log(failed ? `FAILED (${failed})` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
