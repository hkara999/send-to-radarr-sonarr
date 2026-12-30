// Shared by the background service worker and the settings page.
'use strict';

const APPS = {
  radarr: { name: 'Radarr', port: 7878, menuTitle: 'Add "%s" to Radarr (movie)' },
  sonarr: { name: 'Sonarr', port: 8989, menuTitle: 'Add "%s" to Sonarr (TV series)' }
};
const APP_IDS = Object.keys(APPS);

const PROBE_TIMEOUT_MS = 3000;

function defaultUrl(id) {
  return 'http://localhost:' + APPS[id].port;
}

function trimSlashes(text) {
  return text.trim().replace(/\/+$/, '');
}

// Cleans an address typed by the user. Returns null if it is not http(s).
function normaliseAddress(text) {
  try {
    const url = new URL(text.trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return trimSlashes(url.origin + url.pathname);
  } catch (e) {
    return null;
  }
}

// The host-permission pattern that covers an address, e.g. "http://nas/*".
// A pattern without a port covers every port on that host.
function accessPattern(address) {
  const url = new URL(address);
  return url.protocol + '//' + url.hostname + '/*';
}

async function hasAccess(address) {
  try {
    return await chrome.permissions.contains({ origins: [accessPattern(address)] });
  } catch (e) {
    return false;
  }
}

// Settings live in this browser only (not synced): each computer has its own
// apps at its own addresses.
async function loadConfig() {
  const stored = await chrome.storage.local.get({ setupDone: false, apps: {} });
  const apps = {};
  for (const id of APP_IDS) {
    const saved = stored.apps[id] || {};
    apps[id] = { url: saved.url || defaultUrl(id), enabled: Boolean(saved.enabled) };
  }
  return { setupDone: Boolean(stored.setupDone), apps };
}

async function saveConfig(apps) {
  await chrome.storage.local.set({ apps, setupDone: true });
}

async function fetchPage(url) {
  // No cookies or saved logins are sent: the pages read here are public ones.
  const response = await fetch(url, {
    credentials: 'omit',
    cache: 'no-store',
    signal: AbortSignal.timeout(PROBE_TIMEOUT_MS)
  });
  return { finalUrl: response.url, html: await response.text() };
}

// Works out whether a page belongs to the named app and, if so, where the app
// really lives. Returns the app's address or null.
function identify(name, page) {
  // The app's main page states its own URL base, so a guess such as
  // http://host:7878/radarr is corrected to what the app actually uses.
  const main = new RegExp('window\\.' + name + "\\s*=\\s*\\{\\s*urlBase:\\s*'([^']*)'").exec(page.html);
  if (main) return trimSlashes(new URL(page.finalUrl).origin + main[1]);

  // With a login required, only the sign-in page is visible.
  if (new RegExp('<title>\\s*Login - ' + name + '\\s*</title>', 'i').test(page.html)) {
    const url = new URL(page.finalUrl);
    return trimSlashes(url.origin + url.pathname.replace(/\/login\/?$/i, ''));
  }
  return null;
}

// Checks whether the app answers at an address.
//   found       - yes; "url" is the app's address
//   other       - something answered, but not this app
//   unreachable - nothing answered
//   no-access   - this extension has not been allowed to contact that host
async function probe(id, address) {
  const base = trimSlashes(address);
  if (!(await hasAccess(base))) return { status: 'no-access' };

  let answered = false;
  for (const path of ['/', '/login']) {
    try {
      const page = await fetchPage(base + path);
      answered = true;
      const url = identify(APPS[id].name, page);
      if (url) return { status: 'found', url };
    } catch (e) {
      // Refused, timed out or blocked: try the next path.
    }
  }
  return { status: answered ? 'other' : 'unreachable' };
}

// Looks for the app on this computer at its usual port. Returns its address or null.
async function detectLocal(id, extraCandidates = []) {
  const port = APPS[id].port;
  const candidates = [
    ...extraCandidates,
    'http://localhost:' + port,
    'http://127.0.0.1:' + port,
    'http://localhost:' + port + '/' + id
  ];
  for (const candidate of new Set(candidates.map(trimSlashes))) {
    const result = await probe(id, candidate);
    if (result.status === 'found') return result.url;
  }
  return null;
}
