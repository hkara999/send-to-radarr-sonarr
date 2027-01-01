# Chrome Web Store submission: Send to Radarr / Sonarr 1.2.0

Everything to paste into the Developer Dashboard (https://chrome.google.com/webstore/devconsole).
Files (paths are relative to this `store` folder):

| File | Where it goes |
| --- | --- |
| `../dist/send-to-radarr-sonarr-<version>.zip` (run `package.ps1` to build it) | Package tab: upload |
| `store-icon-128.png` | Store listing: Store icon |
| `screenshot-1-settings-1280x800.png` | Store listing: Screenshots (at least one is required) |
| `promo-tile-440x280.png` | Store listing: Small promo tile (optional) |
| `../PRIVACY.md` | Host this text at a public address, then paste that address in the Privacy tab |

---

## Store listing tab

**Name** (comes from the package): Send to Radarr / Sonarr

**Summary** (comes from the package): Right-click a movie or show title on any page to look it up in your own Radarr or Sonarr. Unofficial.

**Description:**

```
Look up a movie or show in your own Radarr or Sonarr straight from any web page.

Select a title, right-click it, and choose Radarr (movies) or Sonarr (TV series). The app's "Add New" page opens with your selection already searched, ready for you to pick the right result and add it.

HOW IT WORKS
• Finds Radarr and Sonarr on your computer automatically the first time it runs. Nothing to configure if they run on the same machine as your browser.
• Runs elsewhere (a NAS, a server, behind a reverse proxy)? Enter the address once in the settings.
• Only shows a menu entry for the apps you actually have.
• If Radarr or Sonarr is already open in a tab, that tab is reused and brought to the front instead of opening another one.
• Tidies up the selected text, so line breaks and stray spaces do not spoil the search.

PRIVACY
• No account, no analytics, no tracking, no ads.
• The extension contacts nothing except the Radarr and Sonarr addresses you set.
• It never reads or sends your passwords or API keys. It simply opens the same search page you would open by hand.
• Your addresses are stored in your browser only.

REQUIREMENTS
You need your own running copy of Radarr and/or Sonarr. This extension does not download or provide any media.

This is an unofficial tool. It is not affiliated with or endorsed by the Radarr or Sonarr projects.
```

**Category:** the closest to "Tools" in the Productivity group.

**Language:** English

---

## Privacy tab

**Single purpose:**

```
Adds right-click menu entries for selected text that open the user's own Radarr or Sonarr "Add New" page with that text already searched.
```

**Permission justifications:**

- `contextMenus`
  ```
  Adds the "Add to Radarr" and "Add to Sonarr" entries to the right-click menu shown when text is selected. This is the extension's only way of being used.
  ```
- `storage`
  ```
  Saves the addresses of the user's Radarr and Sonarr and which of the two should appear in the menu. Stored locally in the browser.
  ```
- Host permission (the dashboard has one box covering `http://localhost/*`, `http://127.0.0.1/*` and the optional `http://*/*`, `https://*/*`)
  ```
  Radarr and Sonarr are self-hosted and usually run on the user's own computer. The localhost and 127.0.0.1 permission lets the extension request the apps' public start pages (ports 7878 and 8989) on first run to detect which are installed, and see whether a Radarr or Sonarr tab is already open so it can reuse it. The optional http/https pattern is never granted at install: if the user types the address of a Radarr or Sonarr on another machine (a NAS or server) and presses Save, the extension asks the browser for access to that single host only, to verify the address and reuse its tab. The host cannot be known in advance, which is why the optional pattern is broad. Nothing is sent anywhere else.
  ```

**Are you using remote code?** No. All code is in the package.

**Data usage:** tick none of the data-type boxes. The extension does not collect or transmit user data to the developer or to any third party. Then tick the three certification boxes.

**Privacy policy URL:** https://github.com/hkara999/send-to-radarr-sonarr/blob/main/PRIVACY.md

**Support / contact email:** hkara.wares@gmail.com

**Support URL (optional):** https://github.com/hkara999/send-to-radarr-sonarr/issues

---

## Distribution tab

- **Payments:** Free
- **Visibility:** Public
- **Regions:** All regions

---

## Things only you can do

1. Sign in to the Developer Dashboard with the Google account that should own the extension. The account's email cannot be changed afterwards.
2. Pay the one-time developer registration fee and verify the contact email.
3. Paste the privacy policy URL above into the Privacy tab (the policy is already public on GitHub, with the contact address filled in).
4. Optional but worthwhile: add a second screenshot showing the right-click menu itself (1280x800 or 640x400). Avoid movie posters or other artwork you do not own in screenshots.
5. Press **Submit for review**.

## Updating later

Raise `version` in `manifest.json`, run `package.ps1`, and upload the new ZIP from `dist/` in the Package tab.
