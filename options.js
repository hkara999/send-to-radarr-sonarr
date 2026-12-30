'use strict';

const firstRun = new URLSearchParams(location.search).has('firstrun');
const message = document.getElementById('message');
const banner = document.getElementById('banner');
const buttons = [document.getElementById('save'), document.getElementById('detect')];

// Host patterns this extension may already contact. Kept up to date so that
// Save can decide, without waiting, whether it has to ask for more.
let grantedPatterns = new Set();

const STATUS = {
  found: { label: 'Connected', cls: 'found', detail: () => '' },
  other: { label: 'Not found here', cls: 'problem', detail: (name) => `Something answered at this address, but it does not look like ${name}.` },
  unreachable: { label: 'No answer', cls: 'problem', detail: (name) => `Nothing answered at this address. Is ${name} running?` },
  'no-access': { label: 'Not checked', cls: 'problem', detail: () => 'This extension was not allowed to reach this address. Sending still works, but an open tab will not be reused.' },
  off: { label: 'Off', cls: '', detail: () => '' }
};

function field(id, part) {
  return document.getElementById(`${id}-${part}`);
}

function card(id) {
  return document.querySelector(`[data-app="${id}"]`);
}

function showStatus(id, key) {
  const status = STATUS[key];
  const badge = card(id).querySelector('[data-role="status"]');
  badge.textContent = status.label;
  badge.className = 'status' + (status.cls ? ' ' + status.cls : '');
  card(id).querySelector('[data-role="detail"]').textContent = status.detail(APPS[id].name);
}

function showMessage(text, isError) {
  message.textContent = text;
  message.classList.toggle('error', Boolean(isError));
}

function setBusy(busy) {
  for (const button of buttons) button.disabled = busy;
}

async function refreshGranted() {
  const all = await chrome.permissions.getAll();
  grantedPatterns = new Set(all.origins || []);
}

// Checks one app's address and shows the result. Returns the probe result.
async function check(id, url, enabled) {
  if (!enabled) {
    showStatus(id, 'off');
    return { status: 'off' };
  }
  showStatus(id, 'off');
  card(id).querySelector('[data-role="status"]').textContent = 'Checking…';
  const result = await probe(id, url);
  showStatus(id, result.status);
  return result;
}

function showFirstRunBanner(results) {
  const found = APP_IDS.filter((id) => results[id].status === 'found').map((id) => APPS[id].name);
  const missing = APP_IDS.filter((id) => results[id].status !== 'found').map((id) => APPS[id].name);
  banner.hidden = false;
  if (!missing.length) {
    banner.textContent = `Found ${found.join(' and ')} on this computer. You are ready to go.`;
  } else if (found.length) {
    banner.textContent = `Found ${found.join(' and ')} on this computer. ${missing.join(' and ')} was not found: if it runs on another machine, enter its address below and press Save.`;
  } else {
    banner.classList.add('warn');
    banner.textContent = 'Radarr and Sonarr were not found on this computer. If they run on another machine, enter their addresses below and press Save.';
  }
}

async function load() {
  await refreshGranted();
  const config = await loadConfig();
  const results = {};
  await Promise.all(APP_IDS.map(async (id) => {
    field(id, 'url').value = config.apps[id].url;
    field(id, 'enabled').checked = config.apps[id].enabled;
    results[id] = await check(id, config.apps[id].url, config.apps[id].enabled);
  }));
  if (firstRun) showFirstRunBanner(results);
}

async function save() {
  // Everything up to the permission request must happen without waiting, so
  // the browser still treats the request as coming from the click.
  const apps = {};
  for (const id of APP_IDS) {
    const input = field(id, 'url');
    const enabled = field(id, 'enabled').checked;
    const url = input.value.trim() ? normaliseAddress(input.value) : defaultUrl(id);
    if (!url) {
      showMessage(`The ${APPS[id].name} address must start with http:// or https://`, true);
      input.focus();
      return;
    }
    apps[id] = { url, enabled };
  }
  const wanted = [...new Set(APP_IDS.filter((id) => apps[id].enabled).map((id) => accessPattern(apps[id].url)))];
  const missing = wanted.filter((pattern) => !grantedPatterns.has(pattern));

  setBusy(true);
  showMessage('');
  banner.hidden = true;
  try {
    if (missing.length) {
      try {
        await chrome.permissions.request({ origins: missing });
      } catch (e) {
        // Declined or not possible: saving still works, see the status shown.
      }
      await refreshGranted();
    }

    for (const id of APP_IDS) {
      const result = await check(id, apps[id].url, apps[id].enabled);
      // Use the address the app itself reports (it knows its own URL base).
      if (result.status === 'found') apps[id].url = result.url;
      field(id, 'url').value = apps[id].url;
    }
    await saveConfig(apps);
    showMessage('Saved');
  } finally {
    setBusy(false);
  }
}

async function detect() {
  setBusy(true);
  showMessage('Looking…');
  banner.hidden = true;
  try {
    const config = await loadConfig();
    const found = [];
    for (const id of APP_IDS) {
      const url = await detectLocal(id);
      if (url) {
        config.apps[id] = { url, enabled: true };
        field(id, 'url').value = url;
        field(id, 'enabled').checked = true;
        showStatus(id, 'found');
        found.push(APPS[id].name);
      }
    }
    if (found.length) await saveConfig(config.apps);
    showMessage(found.length ? `Found ${found.join(' and ')} on this computer.` : 'Neither app was found on this computer.', !found.length);
  } finally {
    setBusy(false);
  }
}

document.getElementById('save').addEventListener('click', save);
document.getElementById('detect').addEventListener('click', detect);
load();
