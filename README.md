# Send to Radarr / Sonarr

A small browser extension for Chrome, Brave, Edge and other Chromium browsers.
Select a movie or show title on any web page, right-click it, and look it up in
your own [Radarr](https://radarr.video) or [Sonarr](https://sonarr.tv). The
app's **Add New** page opens with your selection already searched.

Unofficial. Not affiliated with or endorsed by the Radarr or Sonarr projects.

![Settings page](store/screenshot-1-settings-1280x800.png)

## What it does

- Adds **Add "…" to Radarr (movie)** and **Add "…" to Sonarr (TV series)** to
  the right-click menu for selected text.
- Finds Radarr and Sonarr on your computer the first time it runs, so there is
  nothing to set up when they run on the same machine as the browser.
- Shows a menu entry only for the apps you have.
- Reuses a Radarr or Sonarr tab that is already open, and brings it to the
  front, instead of opening another one.
- Works with apps on another machine (a NAS, a server, behind a reverse proxy):
  enter the address once in the settings.

## Install from source

1. Download or clone this repository.
2. Open `chrome://extensions` (or `brave://extensions`, `edge://extensions`).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and pick the repository folder.

A settings tab opens and tells you which apps were found. Click the
extension's toolbar icon to get back to the settings at any time.

## How it works

Both apps accept a search phrase in the address of their Add New page:

```
http://localhost:7878/add/new?term=The%20Matrix
http://localhost:8989/add/new?term=Severance
```

The extension builds that address from your selection and opens it. It does not
use the apps' API and never needs an API key or password.

To find the apps, it requests each one's public start page and reads which app
answered and what URL base it reports. No cookies or saved logins are sent.

| File | Purpose |
| --- | --- |
| `manifest.json` | Extension manifest (Manifest V3) |
| `background.js` | Right-click menu, first-run setup, opening or reusing tabs |
| `shared.js` | Settings and app detection, shared with the settings page |
| `options.html`, `options.js` | Settings page |

## Permissions

| Permission | Why |
| --- | --- |
| `contextMenus` | Adds the right-click entries |
| `storage` | Remembers your addresses and which apps to show, in this browser only |
| `http://localhost/*`, `http://127.0.0.1/*` | Finds the apps on your own computer and reuses their open tabs |
| Optional: one other host | Asked for only when you enter an address on another machine, and only for that host |

See [PRIVACY.md](PRIVACY.md). In short: no accounts, no analytics, no tracking,
and nothing is contacted except your own Radarr and Sonarr.

## Development

The tests drive the extension in a throwaway browser profile over the DevTools
protocol. They need [Node.js](https://nodejs.org) 22 or newer, PowerShell 7,
and Radarr and Sonarr running on this computer at their default ports.

```powershell
./tests/run-test.ps1 -Browser 'C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe' -Script cdp-test-setup.mjs
./tests/run-test.ps1 -Browser 'C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe' -Script cdp-test-reuse.mjs
```

To build the ZIP for the Chrome Web Store (extension files only, written to
`dist/`):

```powershell
./package.ps1
```

The store listing text and images are in [`store/`](store/).

## Contact

Found a problem or have a question? Open an
[issue](https://github.com/hkara999/send-to-radarr-sonarr/issues) or email
<hkara.wares@gmail.com>.

## License

Copyright (C) 2026 Harry Karamitsos

This program is free software: you can redistribute it and/or modify it under
the terms of the GNU General Public License, version 3, as published by the
Free Software Foundation. It is distributed in the hope that it will be
useful, but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See [LICENSE](LICENSE)
for the full text.

Radarr and Sonarr are separate projects with their own licenses and
trademarks. This extension is unofficial and contains none of their code.
