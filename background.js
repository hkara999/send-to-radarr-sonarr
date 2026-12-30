// Send to Radarr / Sonarr
// Adds an entry to the right-click menu for selected text for each app that is
// set up. It shows the app's "Add New" page with the selection already typed
// into the search box, using the same URL the apps' own header search uses:
// /add/new?term=<phrase>
// If the app is already open in a tab, that tab is reused and brought to the
// front; otherwise a new tab opens next to the page the phrase came from.
'use strict';

importScripts('shared.js');

const MENU_PREFIX = 'send-to-';
const SETUP_MENU_ID = 'open-setup';
const MAX_PHRASE_LENGTH = 200;

// Different names for "this computer": a tab opened under one still counts.
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1']);

// ---- Right-click menu -------------------------------------------------------

function createMenu(properties) {
  return new Promise((resolve) => {
    chrome.contextMenus.create(properties, () => resolve(!chrome.runtime.lastError));
  });
}

async function buildMenus() {
  const config = await loadConfig();
  await chrome.contextMenus.removeAll();
  const enabled = APP_IDS.filter((id) => config.apps[id].enabled);
  for (const id of enabled) {
    await createMenu({ id: MENU_PREFIX + id, title: APPS[id].menuTitle, contexts: ['selection'] });
  }
  if (!enabled.length) {
    await createMenu({ id: SETUP_MENU_ID, title: 'Set up Send to Radarr / Sonarr…', contexts: ['selection'] });
  }
}

// One rebuild at a time, so two triggers close together cannot interleave.
let menuQueue = Promise.resolve();
function rebuildMenus() {
  menuQueue = menuQueue.then(buildMenus, buildMenus);
  return menuQueue;
}

// ---- First run --------------------------------------------------------------

function openSettings(firstRun) {
  return chrome.tabs.create({ url: chrome.runtime.getURL('options.html' + (firstRun ? '?firstrun=1' : '')) });
}

// Looks for Radarr and Sonarr on this computer and saves what it finds.
// Returns false when setup had already been done.
async function runSetup() {
  if ((await loadConfig()).setupDone) return false;

  // Addresses saved by version 1.x, which kept them in synced storage.
  let previous = {};
  try {
    previous = await chrome.storage.sync.get(APP_IDS.map((id) => id + 'Url'));
  } catch (e) {
    // Sync storage unavailable: nothing to carry over.
  }

  const apps = {};
  for (const id of APP_IDS) {
    const old = normaliseAddress(previous[id + 'Url'] || '');
    const found = await detectLocal(id, old ? [old] : []);
    // An app that was not found gets no menu entry, unless the user had
    // already pointed the extension at it themselves.
    apps[id] = { url: found || old || defaultUrl(id), enabled: Boolean(found || old) };
  }
  await saveConfig(apps);
  await rebuildMenus();
  await openSettings(true);
  return true;
}

let setupRun = null;
function ensureSetup() {
  if (!setupRun) setupRun = runSetup().finally(() => { setupRun = null; });
  return setupRun;
}

// ---- Sending a phrase -------------------------------------------------------

// Selections often carry line breaks, tabs or stray spaces at the ends.
function cleanPhrase(text) {
  return (text || '').replace(/\s+/g, ' ').trim().slice(0, MAX_PHRASE_LENGTH);
}

function addNewUrl(baseUrl, phrase) {
  return trimSlashes(baseUrl) + '/add/new?term=' + encodeURIComponent(phrase);
}

function hostKey(hostname) {
  return LOOPBACK_HOSTS.has(hostname) ? 'this-computer' : hostname;
}

// True when tabUrl is a page of the app that lives at baseUrl.
function isAppPage(tabUrl, baseUrl) {
  let tab, base;
  try {
    tab = new URL(tabUrl);
    base = new URL(baseUrl);
  } catch (e) {
    return false;
  }
  const basePath = trimSlashes(base.pathname);
  return tab.protocol === base.protocol &&
    tab.port === base.port &&
    hostKey(tab.hostname) === hostKey(base.hostname) &&
    (tab.pathname === basePath || tab.pathname.startsWith(basePath + '/'));
}

// The open tab to reuse for this app, or null. Prefers a tab in the window the
// phrase came from, then the one used most recently. The browser only reveals
// the addresses of tabs on hosts this extension may contact, which is exactly
// the set that can match.
async function findAppTab(baseUrl, sourceTab) {
  const tabs = await chrome.tabs.query({});
  const matches = tabs.filter((tab) => isAppPage(tab.pendingUrl || tab.url || '', baseUrl));
  if (!matches.length) return null;

  const sourceWindowId = sourceTab ? sourceTab.windowId : undefined;
  matches.sort((a, b) => {
    const windowOrder = (b.windowId === sourceWindowId) - (a.windowId === sourceWindowId);
    return windowOrder || (b.lastAccessed || 0) - (a.lastAccessed || 0);
  });
  return matches[0];
}

async function sendPhrase(menuId, selectionText, sourceTab) {
  const id = String(menuId).slice(MENU_PREFIX.length);
  const phrase = cleanPhrase(selectionText);
  if (!String(menuId).startsWith(MENU_PREFIX) || !APPS[id] || !phrase) return null;

  const baseUrl = (await loadConfig()).apps[id].url;

  const existing = await findAppTab(baseUrl, sourceTab);
  if (existing) {
    // Keep the address the tab is already using (localhost vs 127.0.0.1), so
    // it stays signed in, and only swap in the configured path.
    const tabOrigin = new URL(existing.pendingUrl || existing.url).origin;
    const url = addNewUrl(tabOrigin + new URL(baseUrl).pathname, phrase);
    try {
      await chrome.tabs.update(existing.id, { url, active: true });
      await chrome.windows.update(existing.windowId, { focused: true });
      return { url, tabId: existing.id, reused: true };
    } catch (e) {
      // The tab was closed in the meantime: fall through and open a new one.
    }
  }

  const url = addNewUrl(baseUrl, phrase);
  const newTab = { url };
  if (sourceTab && sourceTab.id >= 0) {
    // Open right next to the page the phrase came from.
    newTab.index = sourceTab.index + 1;
    newTab.openerTabId = sourceTab.id;
    newTab.windowId = sourceTab.windowId;
  }
  const created = await chrome.tabs.create(newTab);
  return { url, tabId: created.id, reused: false };
}

// ---- Events -----------------------------------------------------------------

chrome.runtime.onInstalled.addListener(() => {
  ensureSetup().then(rebuildMenus);
});

chrome.runtime.onStartup.addListener(() => {
  ensureSetup().then(rebuildMenus);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.apps) rebuildMenus();
});

chrome.action.onClicked.addListener(() => {
  openSettings(false);
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === SETUP_MENU_ID) {
    openSettings(false);
  } else {
    sendPhrase(info.menuItemId, info.selectionText, tab);
  }
});
