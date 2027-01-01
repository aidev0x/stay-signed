<p align="center">
  <img src="./public/icon/logo.png" width="76" height="76" alt="StaySigned Logo" />
</p>

<h1 align="center">StaySigned</h1>

<p align="center">
  <strong>Keep session-level website logins alive across browser restarts.</strong><br/>
  Cross-browser WebExtension (MV3) for Chrome, Edge, Brave, Arc, and Firefox.
</p>

<p align="center">
  <a href="https://github.com/aidev0x/stay-signed/releases/latest"><strong>Download Latest Release</strong></a> ·
  <a href="./README.zh-CN.md">简体中文</a>
</p>

---

## Installation

Download the pre-built extension package directly from [**GitHub Releases**](https://github.com/aidev0x/stay-signed/releases/latest) — no build tools required.

### Chrome / Edge / Brave / Arc
1. Download `stay-signed-x.y.z-chrome.zip` from [Releases](https://github.com/aidev0x/stay-signed/releases/latest) and **unzip** it to a permanent folder.
2. Open `chrome://extensions` (or `edge://extensions` / `brave://extensions`).
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select the unzipped folder.

### Firefox
1. Download `stay-signed-x.y.z-firefox.zip` from [Releases](https://github.com/aidev0x/stay-signed/releases/latest).
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on…** and select the downloaded `.zip` file (or its unzipped `manifest.json`).

> **Tip**: Pin **StaySigned** to your browser toolbar so you can toggle persistence for any website in one click.

---

## Why StaySigned?

Many web apps (enterprise portals, routers, internal dashboards, forums, cloud drives, SSO tools) issue **Session Cookies** (cookies without an `Expires` or `Max-Age` attribute, often marked `HttpOnly`). Whenever you completely quit and reopen your browser, those session cookies are wiped and you are forced to log in again.

**StaySigned** selectively persists session-level login data for **only the websites you explicitly allowlist**:

- **HttpOnly Session Cookie Persistence**: Uses the browser `cookies` API (impossible for userscripts like Tampermonkey) to convert Session Cookies into persistent cookies with a configurable TTL (default **30 days**).
- **Automatic Session Refresh Interception**: Automatically intercepts new logins and session refreshes via `cookies.onChanged` and re-applies your persistent expiration time.
- **Per-Site Rules & Granularity**: Match root domains (including subdomains like `*.example.com`) or exact hostnames, set custom per-site durations, and optionally exclude specific cookie names.
- **Optional `sessionStorage` Sync**: For SPAs storing auth tokens in `sessionStorage`, enable per-site sync — dynamically injects a lightweight `document_start` script *only* on opted-in sites (zero script injection elsewhere).
- **Clean Revert on Disable/Remove**: Disabling or deleting a site automatically reverts all cookies persisted by StaySigned back to normal Session Cookies and clears any `sessionStorage` snapshots.
- **Privacy & Safety Built-In**:
  - Explicit logouts are always respected (deleted cookies are never resurrected).
  - Incognito / Private Browsing cookie stores are skipped by default.
  - Strict allowlist-only processing — untouched websites are never modified.
- **Multi-Browser & Bilingual**: Built with WXT + React + TypeScript + Tailwind CSS. Supports Chromium MV3 & Firefox MV3, with English and Simplified Chinese UI + JSON config import/export.

---

## Important Note on Server-Side Expiration

StaySigned persists **browser-side** session cookies and `sessionStorage` so closing the browser does not wipe your login. If a website's **server** enforces a short absolute session timeout (e.g. destroying the session in Redis after 30 minutes regardless of cookie lifetime), keeping the cookie in the browser cannot override server-side expiration.

---

## Development & Building from Source

### Prerequisites
- Node.js 20+
- npm 10+

### Install & Test
```bash
npm install
npm test
npm run typecheck
```

### Build Locally
```bash
# Chrome / Edge / Brave (MV3) -> .output/chrome-mv3
npm run build

# Firefox (MV3) -> .output/firefox-mv3
npm run build:firefox
```

### Package Release ZIPs & Publish New Version
```bash
# Auto-increment patch version (e.g. 1.0.1 -> 1.0.2), run tests, and build both ZIPs:
npm run release

# Commit and push tag to trigger automatic GitHub Release:
git add package.json package-lock.json
git commit -m "chore: release v1.0.2"
git tag v1.0.2
git push origin main --tags
```

---

## License

[MIT](./LICENSE)
