<div align="center">

# Account Password Helper · 账号密码管理助手 · Free Open-Source Local Password Manager

[中文](./README.md) | **English**

[![Star this repo](https://img.shields.io/github/stars/liaolongdong/account-password-helper?style=for-the-badge&logo=github&label=%E2%AD%90%20Star%20this%20repo&color=yellow)](https://github.com/liaolongdong/account-password-helper/stargazers)

[![Chrome Web Store](https://img.shields.io/chrome-web-store/v/fgimkdodpjfkddmildjieojpfakpanli?style=for-the-badge&label=CWS&logo=googlechrome&logoColor=white&color=4285F4)](https://chromewebstore.google.com/detail/account-password-helper/fgimkdodpjfkddmildjieojpfakpanli?ref=ghreadme)
[![Users](https://img.shields.io/chrome-web-store/users/fgimkdodpjfkddmildjieojpfakpanli?style=for-the-badge&label=Users&logo=googlechrome&logoColor=white&color=4285F4)](https://chromewebstore.google.com/detail/account-password-helper/fgimkdodpjfkddmildjieojpfakpanli?ref=ghreadme)
[![Rating](https://img.shields.io/chrome-web-store/rating/fgimkdodpjfkddmildjieojpfakpanli?style=for-the-badge&label=Rating&color=4285F4)](https://chromewebstore.google.com/detail/account-password-helper/fgimkdodpjfkddmildjieojpfakpanli?ref=ghreadme)
[![Release](https://img.shields.io/github/v/release/liaolongdong/account-password-helper?style=for-the-badge&label=Release&logo=github&color=24292f)](https://github.com/liaolongdong/account-password-helper/releases/latest)
[![Manifest V3](https://img.shields.io/badge/Chrome-MV3-4285F4?style=for-the-badge&logo=googlechrome&logoColor=white)](https://developer.chrome.com/docs/extensions/mv3/intro/)
[![License](https://img.shields.io/badge/License-GPL--3.0-blue?style=for-the-badge)](#-license)
[![Last Commit](https://img.shields.io/github/last-commit/liaolongdong/account-password-helper?style=for-the-badge&label=Last%20Commit&logo=github&logoColor=white)](https://github.com/liaolongdong/account-password-helper/commits/main)
[![CI](https://img.shields.io/github/actions/workflow/status/liaolongdong/account-password-helper/ci.yml?style=for-the-badge&label=CI&logo=github&logoColor=white)](https://github.com/liaolongdong/account-password-helper/actions/workflows/ci.yml)

> **A free, open-source, local-first password manager**: one-keystroke login that clicks the submit button too, exact-domain matching that keeps dev/test/staging/prod accounts apart — with three cross-subdomain tiers when one account legitimately serves a whole domain family — plus built-in **TOTP 2FA** and an **offline security audit**. Completely free — no subscription, no account to register, and your password data stays on your machine.

> 🌐 **[Live demo](https://liaolongdong.github.io/account-password-helper/en.html)** ｜ ⚙️ Chrome MV3 ｜ 🔒 PBKDF2 600K iterations + AES-256-GCM ｜ 🎨 6 themes · bilingual UI ｜ 🧪 5403 automated tests

<p align="center">
  <img src="./assets/icons/icon.svg" alt="Account Password Helper extension icon" width="120" />
  <br/>
  <img src="./docs/media/demo-totp-en.webp" alt="One-click login plus two-factor handoff demo: pick the account in the in-page panel and it fills and signs in, then the live code capsule anchors beside the code field on the code page" width="100%" />
  <br/>
  <sub>Pick the account in the in-page panel → credentials filled and submitted → the live-code capsule anchors beside the code field on the same-domain page → tap Fill, no phone authenticator in sight</sub>
</p>

**[📥 Install](#-install--get-started) · [🌐 Live demo](https://liaolongdong.github.io/account-password-helper/en.html) · [❓ FAQ](#-faq) · [💬 Community](#-contact)**

**Contents**: [Core Advantages](#-core-advantages) · [How It Works](#-how-it-works) · [Feature Tour](#-feature-tour) · [How It Compares](#-how-it-compares) · [Feature Overview](#-feature-overview) · [Use Cases](#-use-cases) · [Security & Privacy](#-security--privacy) · [Install & Get Started](#-install--get-started) · [FAQ](#-faq) · [Changelog](#-changelog) · [More by the author](#-more-by-the-author) · [Contributing](#-contributing) · [License](#-license)

</div>

## ✨ Core Advantages

| Advantage                                       | What sets it apart                                                                                                                                                                                                                                                         |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ⚡ **One-keystroke login, not just fill**       | `Ctrl+Shift+F` runs fill → tick "remember me / I agree" in one press; turn on "Auto-submit login" (or use the side panel's "Fill and sign in") and it clicks the login button too                                                                                          |
| 🎯 **Multi-environment isolation**              | Exact-domain matching separates dev / test / staging / prod credentials — **same site, different environments, zero mix-ups**. A must-have for developers and QA, with two opt-in tiers (wildcard entries, same main domain) when one account serves a whole domain family |
| 🔑 **Built-in TOTP + 2FA handoff**              | Verification codes live with your passwords; on GitHub-style two-step logins the live code capsule auto-anchors beside the input — **no phone authenticator app needed**                                                                                                   |
| 🧲 **A fallback for pages that refuse to fill** | Where field detection is wrong — typically Web Components login pages — you pin custom CSS selectors for the username and password fields of that domain and reach into shadow DOM, then share the rules as JSON across machines and teammates                             |
| 🔒 **Local AES-256-GCM, zero cloud**            | No cloud, no account, no subscription — **so there is no server for anyone to breach**. Five sensitive fields are encrypted field by field and password data never leaves the machine as plaintext                                                                         |
| 📊 **Offline security audit**                   | One-click 0–100 score weighted across four dimensions, **computed entirely on your machine**                                                                                                                                                                               |
| 📦 **One-click migration**                      | Auto-detects exports from Chrome / Edge / Firefox / LastPass / Bitwarden / 1Password / KeePassXC; CSV & JSON — **move in in 30 seconds**                                                                                                                                   |

## 🧭 How It Works

One fill takes four steps, all on your own machine:

1. **Read the login page** — the content script works out which fields are username, password and one-time code; scanning is throttled and batched, and never rewrites the host page's styles or scripts
2. **Pick candidates by domain** — three cross-subdomain tiers decide which accounts appear in the side panel and the inline dropdown. Exact host match is the default, so dev / test / staging / prod entries never mix
3. **Decrypt locally** — the master password derives a key through PBKDF2; opening a list decrypts the vault once, the plaintext lives only in the extension's own context while the disk keeps ciphertext, and key material and snapshots are destroyed on lock or expiry
4. **Fill, then sign in** — fields are written one by one and consent or "remember me" boxes get ticked, with the sign-in button clicked for you if that switch is on; a credential seen for the first time always asks before it is saved

> Source paths and strategy notes for every step are in [ARCHITECTURE.en.md — Feature Implementation Details](./docs/ARCHITECTURE.en.md#feature-implementation-details), and the same four steps as a visual band are in the [How it works section of the live demo page](https://liaolongdong.github.io/account-password-helper/en.html#how).

## 🖼️ Feature Tour

> One module per row, one full-width shot each: the bold line under each image is the module name, and the line below it carries **only what the image cannot show** — the defaults people trip over, where to switch them, and the hidden capabilities. **Click any of them to open it at full size** (the first is a 1152×720 capture of the flow; the other seven are 2560×1600 shots taken at 2× DPR).

<p align="center">
  <a href="./docs/media/demo-login-en.webp"><img src="./docs/media/demo-login-en.webp" alt="One-click login demo: pick an entry in the side panel and it fills the credentials, ticks the consent box and clicks sign in" width="100%" /></a>
  <br />
  <b>⚡ One-click login</b>
  <br />
  <sub>The <b>Ctrl+Shift+F</b> shortcut stops at "filled + ticked" — it will not submit for you.</sub>
</p>

<p align="center">
  <a href="./assets/cws-store/screen-2-totp-en.png"><img src="./assets/cws-store/screen-2-totp-en.png" alt="Two-factor codes: a live 6-digit code with a countdown ring shown right in the password list" width="100%" /></a>
  <br />
  <b>🔑 Built-in TOTP</b>
  <br />
  <sub>Add a key by scanning an on-page QR code or uploading a QR image (decoded locally); the algorithm and 6 / 7 / 8 digits are configurable.</sub>
</p>

<p align="center">
  <a href="./assets/cws-store/screen-9-inline-fill-en.png"><img src="./assets/cws-store/screen-9-inline-fill-en.png" alt="In-page fill panel: the key icon beside the input opens a mini panel for picking an account" width="100%" /></a>
  <br />
  <b>📝 In-page fill panel</b>
  <br />
  <sub>Fresh installs default to this inline fill; switch to Sidebar or Manual in Preferences.</sub>
</p>

<p align="center">
  <a href="./assets/cws-store/screen-3-multi-env-en.png"><img src="./assets/cws-store/screen-3-multi-env-en.png" alt="Per-environment accounts: dev, staging and production entries for one site separated by tags" width="100%" /></a>
  <br />
  <b>🎯 Multi-environment isolation</b>
  <br />
  <sub>On <b>localhost</b> / <b>127.0.0.1</b> / <b>[::1]</b> the port is matched too, and all three spellings count as one machine.</sub>
</p>

<p align="center">
  <a href="./assets/cws-store/screen-4-security-audit-en.png"><img src="./assets/cws-store/screen-4-security-audit-en.png" alt="Offline security audit: a 0 to 100 score with the four problem categories broken out" width="100%" /></a>
  <br />
  <b>📊 Offline security audit</b>
  <br />
  <sub>The leaked-password dictionary is a built-in offline list of nearly a thousand entries; "2FA not enabled" is listed separately and never costs points.</sub>
</p>

<p align="center">
  <a href="./assets/cws-store/screen-13-generator-en.png"><img src="./assets/cws-store/screen-13-generator-en.png" alt="Password generator panel offering random password and passphrase modes" width="100%" /></a>
  <br />
  <b>🛠️ Password generator</b>
  <br />
  <sub>The "Generate &amp; Fill Strong Password" right-click option touches no stored credential, so it works even while the session is locked.</sub>
</p>

<p align="center">
  <a href="./assets/cws-store/screen-6-local-encryption-en.png"><img src="./assets/cws-store/screen-6-local-encryption-en.png" alt="Local encryption: the first-run master password screen, with data encrypted before it is written to browser storage" width="100%" /></a>
  <br />
  <b>🔒 Local encryption</b>
  <br />
  <sub>The master password itself cannot be retrieved. Prepare a way back into the current local vault under Security Settings → Offline Recovery Key by saving and verifying a recovery kit (off by default). The kit is not a backup; .aph / .aphid files still need their export-time master password.</sub>
</p>

<p align="center">
  <a href="./assets/cws-store/screen-15-identity-vault-en.png"><img src="./assets/cws-store/screen-15-identity-vault-en.png" alt="Personal info vault: ID numbers and bank cards in a store of their own, masked by default in the list" width="100%" /></a>
  <br />
  <b>🪪 Personal info vault</b>
  <br />
  <sub>IDs, bank cards and addresses live apart from the password vault, with their own re-verification gate and their own trash. Secret fields stay masked in the list until you click the eye.</sub>
</p>

<p align="center">
  <a href="./assets/cws-store/screen-5-preferences-en.png"><img src="./assets/cws-store/screen-5-preferences-en.png" alt="Preferences panel with six theme swatches and the Chinese/English language switch" width="100%" /></a>
  <br />
  <b>🎨 Themes &amp; bilingual UI</b>
  <br />
  <sub>The six themes are Sky Blue, Bamboo Green, Peach Pink, Blossom Mauve, Sunset Orange and Misty Slate, and they apply instantly with no reload.</sub>
</p>

> 📸 The shots and animations come from the store asset pipeline (`scripts/store-shots/`) and use placeholder `example.com` demo data. More screens (the floating button, the auto-save prompt, import/export and encrypted backups, the trash bin and password history) are on the [live demo page](https://liaolongdong.github.io/account-password-helper/en.html).

## 🆚 How It Compares

| Feature                                      | ⭐ **Account Password Helper** |        Bitwarden         |         1Password         |           Chrome Built-in            |
| -------------------------------------------- | :----------------------------: | :----------------------: | :-----------------------: | :----------------------------------: |
| Price                                        |     **✅ Completely free**     | Free / Premium $19.80/yr |   $2.99/mo (see vendor)   |                 Free                 |
| Data storage                                 |    **✅ Local, zero cloud**    |          Cloud           |           Cloud           | Local + optional Google account sync |
| Account required                             |       **✅ No sign-up**        |           Yes            |            Yes            |                  No                  |
| One-keystroke login (fill + tick + click)    |      **✅ Yes, no setup**      |    Needs extra setup     |     Needs extra setup     |              Fill only               |
| Multi-environment isolation                  |           **✅ Yes**           |            No            |            No             |                  No                  |
| Site rules: custom fill selectors per domain |           **✅ Yes**           |            No            |            No             |                  No                  |
| TOTP authenticator                           |   **✅ Built in (same ext)**   |    Separate free app     | In all subscription tiers |                  No                  |
| Offline security audit (0–100 score)         |           **✅ Yes**           |            No            |     Hosted Watchtower     | Compromised-password check, no score |
| Open source (GPL-3.0)                        |           **✅ Yes**           |           Yes            |            No             |                  No                  |

> ⭐ marks this project's column; ✅ means it works out of the box with no extra setup. Competitor pricing and feature boundaries are as of Nov 2026 and change often — check each vendor's site. Full comparison on the [alternatives page](https://liaolongdong.github.io/account-password-helper/compare.en.html).

## 📋 Feature Overview

### 🔐 Security

- 🛡️ **Strong local encryption**: the master password derives a key through PBKDF2-SHA256 (600,000 iterations); username / password / URL / remark / TOTP secret are encrypted one field at a time with AES-256-GCM, using a fresh random IV each time
- ⏳ **Session control you own**: validity from 1 hour to 7 days (default 24 hours); remaining time is always visible in the manager / side panel / popup, turns amber near expiry, and clicking the badge renews it
- 🔐 **Auto-lock & clipboard**: copied sensitive fields are wiped from the clipboard after 30 seconds by default; auto idle lock and "Lock on browser restart" are off by default and can each be turned on in Preferences, and the "Lock Now" button beside the session badge in the manager header locks the vault in one click — the same path as "Clear session" in the validity dialog
- 🔒 **Locked or unlocked at a glance**: the toolbar icon follows the session — the original key while unlocked, a closed padlock once locked or expired; manual lock, countdown expiry, relock after a browser restart and idle lock all switch it immediately. The badge (✓ / ! / new) stays a one-off "what just happened" receipt on its own channel and never overwrites the icon
- 🪪 **Tunable personal info vault check**: opening the personal info vault asks for the master password by default, once per manager-page session (locking, session expiry, or reloading or reopening the options page asks again); "Security settings → Personal Info Vault Verification" switches it to "Ask for the master password every time" (recommended on shared computers) or "Follow the session validity period". None of the three changes how the data is encrypted, and changing the setting itself still requires the master password first
- 🩺 **Offline security audit**: a 0–100 score weighted across four dimensions (reused 35 / weak 25 / hit in the leaked dictionary 20 / stale 20); accounts without 2FA are listed separately and do not affect the score, and nothing leaves the machine. Up to 24 local snapshots (score and the four counts only) show how the score changed since last time
- ⏰ **Expiry reminders**: set a 7 / 30 / 90-day change-password reminder on any entry from the audit's stale-password detail; due reminders arrive as desktop notifications
- 🔑 **TOTP 2FA**: local code generation (RFC 6238) with live codes and countdowns in the list and side panel; GitHub-style two-step login auto-anchors a live-code capsule for one-click fill

### ⚡ Smart Fill

- ⚡ **One-keystroke login**: fills the credentials and ticks consent boxes such as "remember me / I have read and agree / accept terms"; with "Auto-submit login" on (or the side panel's "Fill and sign in") it clicks the login button too
- 🧩 **Four fill entry points**: in-page panel (the default), side panel one-click fill, right-click on an input, and the shortcut; login forms are detected dynamically (including cross-iframe) and it works with React / Vue as well as phone + code sign-ins. After a successful fill a "Filled" chip appears under the field that actually took the value, so shortcut and right-click fills confirm themselves in place even as the side panel closes — the chip only shows fixed text, never your account or password
- ⌨️ **The in-page panel fills in two keystrokes**: the mini panel follows the exact same ordering and search semantics as the side panel (username / tag / remark / URL / path limit, matching full pinyin and initialisms), the first row is selected on open and after every filtering pass so Enter fills it right away, and ↑↓ / Enter / Esc are left alone while an IME composition is still pending — no accidental fill before your sentence is finished. When the site has no matching account, one click takes you to the manager page with the keyword already applied to search the whole vault
- 🧲 **Site rules as a fallback**: on login pages the detector gets wrong — typically Web Components sites — the manager page's "Site rules" lets you pin custom CSS selectors for that domain's username and password fields
  - **Pick instead of typing**: use "Pick" to jump to an open tab for that site and click the field directly; only the selector is returned, never the field value
  - **Shadow-tree safe**: picking a field inside a shadow tree captures a host-scoped selector (`host >>> inner`), so a same-tag control in the main document cannot be hit by mistake. Shadow DOM penetration is on by default for each rule
  - **Per-site behaviour overrides**: each rule can also override the quick-fill entry, floating-button visibility and cross-subdomain matching tier for that one domain; all three default to "follow global" and replace the global value once set (a site can keep its floating button even while the global switch hides it)
  - **Portable**: rules export as plain-text JSON (domains, selectors and behaviour overrides only, never credentials) and merge-import by domain with an added / updated / skipped report, so a second machine or a teammate does not rebuild them one by one
- 💾 **Auto-save credentials**: Chrome-style capture with a save confirmation, smart dedup (identical credentials never re-prompt, a changed password triggers an "Update" confirmation); domain allow/block lists and "Never for this site", and the prompt flags weak or reused passwords inline; **phone or email code sign-in pages (no password field at all) are captured too** — the phone number or email address is stored, the code never is, and an empty password can never clear a password already on file
- 🎯 **Exact domain matching**: by default every fill entry point and list shows only entries whose host exactly matches the current page, keeping dev / test / staging / prod apart
- 🧭 **Per-route accounts (path limit)**: when one domain needs two accounts for different SPA routes (e.g. `/#/desktop` and `/#/admin`), set a route prefix under "Advanced options → Path limit" in the manager page. The entry then shows up in the side panel, in-page panel and quick fill only on pages whose **host matches and whose path matches**; leave it empty for any path (older entries keep working). A full URL can be pasted and is normalized on save (query string and trailing slash dropped); the encrypted backup and JSON export carry the field
- 🌐 **Cross-subdomain matching (off by default)**: the manager page header exposes three tiers
  - **"Exact + wildcard entries"** lets accounts saved as `*.qq.com` span subdomains
  - **"Same root domain"** falls back to `qq.com` and then `music.qq.com` when the current domain has no accounts, labelling those rows "Cross-subdomain"
  - **One ordering everywhere**: the sidebar and the inline dropdown share it, and quick fill takes the first row. That ordering scores each account's **relevance to the current site** (exact → wildcard → root domain → sibling subdomain → empty URL → unrelated site → same host, other port) and ignores the tier you picked, so even at the default tier an "all entries" search puts `dev.example.com` above `github.com` on a `fat.example.com` page
  - **Saving stays strict**: duplicate detection for auto-save is never loosened, and the prompt tells you which entry the save touches
- 🔌 **Port isolation (off by default)**: several services on one domain (`example.com:8443` admin, `:9090` dashboard) can each keep their own account without getting in each other's way
  - **Once enabled**: an account that declares a port appears only on that port, and one without a port appears only on the domain's default port (80 for http, 443 for https) — `localhost` and private IPs follow the same rule
  - **Temporary peek**: the side panel header shows the current port; one click temporarily reveals other ports' accounts on this page (never saved — it resets when you switch tabs), and those rows are badged "Other port" and refuse direct filling, so a password from one port can't land in another port's login form
  - **Covering every port on your own machine**: write the account's URL as `localhost:*` — more precise than leaving the URL empty, since that makes the account visible on every site
- 🏕 **Pick an environment for a local page**: a local front-end usually keeps the same address while you switch backends (`localhost:3000` on dev today, on fat tomorrow), and the address itself cannot tell which one
  - **Where it appears**: open the side panel on a `localhost` / `127.0.0.1` / `[::1]` page and the header grows a 'Pick environment' chip whose options are summarised from the URLs you already saved (a stored `fat.example.com` yields fat)
  - **What one click does**: declares this page that environment's front-end — its accounts join the list and become fillable, each row showing where it came from. Click the current environment again to clear it
  - **How far it reaches**: a binding covers one host + port, lives only in browser memory (gone when the browser closes, never following you to another port), and never removes your own local accounts
  - **Guardrails**: candidates tagged `prod` / `online`, or whose name reveals no environment, are highlighted in the warning colour and ask for a one-time confirmation before binding
- ➕ **Add in place & search beyond the site**: "+" in the side panel header saves credentials with the current domain prefilled; the search scope toggles between "This site" and "All entries", and off-site hits stay copyable, favoritable and editable; the search box remembers your recent keywords (up to 8, one click on the empty box to reuse) in browser memory only — wiped on lock, never written to disk
- 📇 **Share card**: one click copies the username, password and URL as one plain-text block to the clipboard (the URL line is omitted when empty), from either the side panel row or the detail drawer; the card carries the plaintext password, so it is subject to the same timed clipboard clearing, and it only ever reaches your local clipboard with no network request

### 📦 Data Management

- 📥 **Import / export**: CSV / JSON, with auto-detection of Chrome / Edge, Firefox, LastPass, Bitwarden, 1Password and KeePassXC exports and bilingual column mapping (re-save Excel sheets as CSV); rows that could not be imported are listed with a reason (too few columns / no account value) instead of a bare count
- 🔐 **Several backups**: encrypted (.aph) export/import with a decrypt preview; email backup that defaults to the encrypted mode, assembles everything locally and hands it to your own mail client over `mailto:` — switching to plain backup asks for a risk acknowledgement before the master-password re-verification; scheduled reminders that only notify you, nothing is ever sent automatically; the header chip reports each vault's backup state with its own export entry, and the nudge banner speaks the same language — its title names the vault it is pushing (`Passwords: No backup for 65 days`, falling back to “Backup pending” when that vault was backed up the same day and then edited), and when the other vault is outstanding too a row appears with that vault's own day count plus its own export button; how often the nudge banner repeats is yours to set in the panel (every change / weekly / no banner) — a vault that was never backed up is always flagged, and once you defer a banner the panel names the day it falls silent until plus an undo that lifts the silence without touching the cadence you picked; the tier now rides on a small status dot rather than a full alarm-coloured block (green / amber / red, with the never-backed-up dot larger and breathing), the chip gives one short settle pulse the moment both vaults catch up (skipped when your system asks for reduced motion), and the first backup this machine ever gets comes with a note to keep a copy off the device
- 🏷️ **Organization that scales**: tag filtering, favorites pinned to the top (cap defaults to 10, configurable 1–50, evicted LRU), multi-field smart search with pinyin/initials and highlighting, one-click dedup, batch delete / retag / export selected to CSV, and a read-only detail drawer with the full remark and password history
- 📄 **Paginated list**: the manager page's password table renders one page at a time, so opening it near the 2,000-entry cap no longer means waiting for the whole table to paint
  - **Page size**: 100 rows by default, switchable to 50 / 100 / 200 — the size you pick is remembered on your machine and reused next time you open the page, and the trash list paginates at that same size
  - **Selection survives page flips**: batch delete / retag / export-selected still act on every checked entry (the pager tells you how many of them are off-page), while the header checkbox follows the usual table convention of selecting the current page only
  - **Where the list takes you**: after adding, editing, favoriting or duplicating an entry it jumps to that entry's page and highlights it; a search or sort change takes you back to page 1
  - **Changing the page size keeps your place**: the page number is recomputed from wherever the first row you were looking at lands in the new size, so that batch of entries stays in front of you
  - **The sidebar is different**: it isn't paginated and doesn't follow this setting either — it paints a first batch of entries and keeps loading as you scroll down, so a near-cap vault isn't laid out all at once
- ♻️ **Mistake-proofing**: several layers between a slip of the finger and lost data
  - **Trash bin**: 30-day soft delete, newest deletion first, searchable by username / URL / tag so you are not paging through to find what you just removed
  - **Undo**: single and batch deletes leave a receipt with a 5-second Undo window
  - **Password history**: 3 encrypted snapshots per entry by default (configurable 1–10), each restorable
  - **Changing the master password**: decrypts and checks all five local data domains before re-encrypting them — unreadable passwords or password trash abort the change, while unreadable history and personal-info records are carried over untouched rather than dropped
  - **Offline recovery**: requires all five domains to decrypt and refuses an in-place recovery otherwise
- 🪪 **Personal info vault**: a separate locker for personal details — name, ID number, phone, email, address, bank card info and custom fields
  - **Opening it**: the manager page header button, or right-click a web-page input and choose "Pick from Personal Info Vault"
  - **Re-check**: masked by default and gated by a master-password re-check when you open it (by default it asks once per manager-page session; the policy lives under Security settings)
  - **Copying**: every field has its own copy button and a card can be copied whole, with secret fields and whole-card text always going through the timed clipboard clear
  - **Collapsing and sorting**: cards collapse one at a time or all at once, and the list can be sorted by updated / created / category / title, or put in a custom fixed order under "Manual" (drag the handle on a card's left, or hold `Alt` with `↑`/`↓`) (your choice is remembered)
  - **Search matches "what the list actually shows"**: built-in field names (name / ID number / phone / card number …), their values, and custom field labels and contents all sit in the search surface (a field only counts as filled when it has a value — empty ones render nowhere and are not searchable either), full pinyin and initials work (`kh` finds the card-number row), and wherever it hits, the text is highlighted
  - **When you type the long wording a form actually uses** (`联系电话号码`, `社会保障号码`, `Contact Number`): no value contains it and no on-screen label matches, so the vault reads it as a field name instead — records that have that field are listed, the field's own name is highlighted in full, and a line above the list says this result came from widening, while a wording that matches no field still lands on the same empty-state hint
  - **Deleting**: records move to the vault's Trash, where they can be restored or permanently deleted for 30 days before they are cleaned automatically
  - **Backups**: supports encrypted (.aphid) export/import, exporting a selected subset (the dialog then states the gap — exported X of Y — and offers an Export-all step, because the reminder only clears on an export covering the whole vault), and an optional plaintext .json export/import (master-password re-check + risk confirmation; import merges by id); it is not covered by automatic backups, so export an encrypted backup regularly
- 🪄 **Personal-field hints on web pages**: click into a _typeable_ field that asks for personal information — name, ID number, passport number, mobile, email, street address, region, postal code, birthday, gender, organization, bank card number, cardholder name, issuing bank or a certificate / registration number — and a small hint appears beside it saying what that field expects
  - **17 recognized roles, judged in this order**: its `autocomplete` token → the field's name / id tokens → the adjacent label → the sibling label block that owns the item → the `placeholder`; only when none of those identify the field does it look at the shape of what you typed (the email / mobile / ID-number patterns), and the value read at that layer is never passed on, stored or logged
  - **Read-only boxes are excluded outright**: the hint's one action is "fill this in", so a date picker a component library proxies as a read-only input, or a greyed box the page writes back, never gets a bubble
  - **One click opens the vault**: "Pick from Personal Info Vault" opens it on the manager page through the same master-password re-check as always, and leaves the category at **All** — one vault record carries an ID number, a phone number and an address at the same time, so preselecting a category from a page role would filter out the record that should have matched
  - **The search box arrives pre-filled**: for almost every role the word is the name you just typed yourself in the same form, so the list is filtered down to that one person; for the number family (diploma / certificate number, licence file number, social-security computer number, policy number …) the vault has no such field, so the bubble adds "save it as a custom field" and the search word becomes **the label of that very box** instead — the search surface is whatever the list shows, so field names and values are both searchable, built-in fields included. Copying a value out is still something you do there, field by field
  - **Exactly one label crosses between the page and the extension**: that optional search word — it is read once, only when you click, either from the box classified as your own name or from the label text of a serial-number box; what is already typed in that box is never read, and nothing is logged, stored or used for decryption
  - **Beyond that, nothing leaves**: no field content, no page address, no vault data and no network request, and nothing from the vault is ever written back into the page. Hints appear only in the top frame, never on login fields and never on a card's expiry date or CVV
  - **An organisation's own credential numbers are never read as yours**: a social credit code or business licence is not something a person owns, so such numbers are **never presented as your own ID number** — such a box is hinted as a serial number only when the field itself names the organisation credential (the vault has no such field, so save it as a custom field), and it stays silent when that wording appears only in a placeholder
  - **Empty state and high-sensitivity rows**: if the vault has no such field yet, its empty state names the missing word and offers the same "Add personal info" entry; card number, cardholder and issuing bank do hint, and like the ID number and the number family they carry an extra "check before use" line
  - **Fallback and switch**: when a field isn't recognized, right-click the input or editable text area and choose "Pick from Personal Info Vault" — that entry reads nothing from the field and fills nothing, it only opens the vault. Turn hints off under "Personal-field hints" in the floating button's "Preferences"; with the switch off, no bubble is injected into the page at all

### 🎨 Experience

- 🎨 **Themes & language**: 6 color themes plus an instant 中文 / English switch with no reload, synchronized across extension pages and the UI injected into web pages
- 🚀 **Instant open**: the side panel opens with no blank frame in every state; with a live session it takes the cached warm path and returns data in 20–50ms
- 🛠️ **Password generator**: random mode (default 16 characters, configurable 6–50, with charset and ambiguous-character exclusion) and passphrase mode (built-in 3,080-word English list, 3–8 words with optional digits)
- 🔍 **Small touches**: a live strength bar with a per-rule checklist while you type a password, an instant Caps Lock warning on every master password field, a show/hide toggle injected into page password fields (off by default, enabled in Preferences), and site favicons read from Chrome's local cache with zero external requests
- ⌨️ **Command palette**: press `Ctrl/Cmd + K` on the manager page and filter its 30 commands by Chinese, pinyin or initials — add entry, health check, import / export, encrypted backup, dedup, trash, personal info vault, site rules, cross-subdomain matching, change master password, preferences — then press Enter to open. The key does nothing while the vault is locked, and destructive commands keep the confirmations they already had
- 🧭 **Spotlight guided tour**: it plays on your first visit to the manager page, spotlighting the real buttons as it walks through adding an entry, the three ways out of an empty vault, search and filters, backups, leaving yourself two ways out (an encrypted backup and an offline recovery key), security policy and the health check
  - **Adapts to the screen**: steps are trimmed to what the current screen actually offers, so an empty vault and a populated one get their own script
  - **Enroll while you're there**: the "way out" step can also open recovery setup right there to enroll a key now (or you can do it later)
  - **Keyboard and motion**: arrow keys change steps, Esc leaves at any time, `Tab` stays inside the card, and turning on "reduce motion" in your system drops the slides and pulses
  - **Plays once**: once you finish or skip it it never auto-plays again, and the "Tour" button in the header replays it
- ✅ **Getting-started checklist**: once you have at least one password it nudges an encrypted backup and a health check, then disappears when both are done; you can snooze it for 7 days. Completion is derived live from the vault, the last verified backup and the health trend — only the snooze timestamp is stored locally
- 🔔 **Update & review prompts**: after an update the manager opens a one-time dialog summarising what changed; once you have more than one saved password and your first successful autofill is at least 7 days old it asks once whether you want to review it on the store, with Later (silent for 30 days) and Don't-ask-again options, and the About drawer always offers a review link. Only the seen version plus the first-fill, dismissal and snooze timestamps are stored locally — no account data. No review rewards, no sentiment-based gating, no blocked features
- 🤝 **Share** (teammate sharing): the About drawer copies a ready-to-send intro that leads with open-source/free, local encryption and core features, plus a UTM-tagged product page and store link — no accounts or passwords — so developer and QA teams can recommend it to each other

> 🛠 The tech stack, architecture and project structure are covered in the [Contributing Guide](./docs/CONTRIBUTING.md); per-feature implementation details (source paths, strategies, constraints) live in [ARCHITECTURE.en.md — Feature Implementation Details](./docs/ARCHITECTURE.en.md#feature-implementation-details); the engineering write-ups are on the [Tech Blog](https://liaolongdong.github.io/account-password-helper/blog/index.en.html) (Chinese & English).

## 🚀 Use Cases

**Who it's for**

- 💻 **Developers** — isolate multi-environment accounts for the same site, so dev / test / staging / prod never mix
- 🧪 **QA engineers** — one-keystroke fill plus auto-submit login, doubling cross-environment throughput
- 🔏 **Privacy-conscious users** — local encryption only, no password data leaves the machine, no account or cloud sync
- 🙋 **Everyday users** — stop memorizing passwords with built-in TOTP and a password generator

| Scenario                                                                              | How it is done                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| dev / test / staging / prod of one site never mix                                     | Keep the default "Exact match only" tier — every fill entry point and list shows only entries whose host matches the current page exactly; on your own machine the three spellings (`localhost` / `127.0.0.1` / `[::1]`) count as one host and are then separated by port too       |
| Fill dev / fat / uat accounts on a local `localhost:3000`                             | Use the side panel header's 'Pick environment' chip - options come from the URLs you already saved; it binds one host + port and disappears with the browser                                                                                                                        |
| One domain needs two accounts for different routes (e.g. `/#/desktop` vs `/#/admin`)  | Edit the entry under "Advanced options → Path limit" with a route prefix; it then appears only where the host and path both match, and an empty value means any path                                                                                                                |
| Several services run on one domain, each on its own port                              | Switch the port option in the same dialog to "Isolate by port": an account saved as `example.com:8443` then appears only on that port, and private-IP services are covered by the same rule                                                                                         |
| One account should serve a whole domain family                                        | Switch "Cross-subdomain matching" in the manager page header to "Exact + wildcard entries" (save the URL as `*.qq.com`), or to "Same main domain" for a fallback badged "Cross-subdomain"                                                                                           |
| Regression testing means signing in over and over                                     | `Ctrl+Shift+F` runs fill plus consent-ticking in one press; with "Auto-submit login" on (or the side panel's "Fill and sign in") it clicks the login button too                                                                                                                     |
| GitHub-style two-step login without reaching for a phone                              | The TOTP key lives in the same entry as the password; on the code page the live-code capsule anchors itself beside the input — tap Fill                                                                                                                                             |
| A self-built login page refuses to fill                                               | "Site rules" pins custom CSS selectors for that domain, or "Pick" lets you click the username / password field directly; shadow DOM penetration is on by default per rule                                                                                                           |
| One login setup shared across a team and several machines                             | Site rules export as plain-text JSON (domains, selectors and behaviour overrides only, never credentials) and merge-import by domain with an added / updated / skipped report                                                                                                       |
| Moving in from LastPass / Bitwarden / 1Password / Chrome / Edge / Firefox / KeePassXC | Import takes CSV or JSON, auto-detects those export formats and maps their bilingual columns — about 30 seconds                                                                                                                                                                     |
| Checking password health on a schedule                                                | The offline security audit gives a 0–100 score weighted across four dimensions, computed entirely on your machine; per-entry 7 / 30 / 90-day change-password reminders                                                                                                              |
| Web forms ask for name, ID number, bank card                                          | The personal info vault stores those fields separately — masked by default, master-password re-check to open; copy one field or the whole card, then paste, and when you arrived from a page you can jump back to that very box in one click — secrets use timed clipboard clearing |
| Handing a set of credentials to a colleague                                           | The share card copies username, password and URL as one plain-text block; it carries the plaintext password, so the same timed clipboard clearing applies                                                                                                                           |

## 🔒 Security & Privacy

- **Data stays local**: entries are stored in `chrome.storage.local` with sensitive fields encrypted field by field before they hit disk, so they never leave the machine as plaintext; the **plaintext form of the data key** and decrypted snapshots live only in `chrome.storage.session` (memory, cleared when the browser closes), while what persists in `storage.local` is ciphertext plus one _wrapped_ data key — the very thing that makes password-free restarts work. `storage.sync` / `storage.managed` are **never** used.
- **Staying signed in = decryptable on this device**: for as long as a session is valid, that wrapped data key stays in `storage.local`, which is why fully closing and reopening the browser asks for no master password — and why any program able to read this browser profile can decrypt the vault in the meantime. Manual lock, the idle lock and session expiry all destroy that key material immediately. On a shared computer, turn on "Lock on browser restart".
- **Locking and expiry destroy the key only**: sensitive fields are already ciphertext on disk (the at-rest invariant), so locking or expiring a session does not re-encrypt the vault and never stalls. Verify the master password again to restore access — no data is lost.
- **The only outbound request**: an anonymous update check every 6 hours — store installs send an opaque HEAD request to the listing page, manual installs query the public GitHub Releases API. Neither carries any vault content, account, identifier or anything derivable from them; offline, the check fails silently and no core feature is affected. Beyond this the extension makes no external requests at all — even site icons come from Chrome's local cache.
- **What it never does**: no `cookies`, `history`, `downloads` or any undeclared permission; no telemetry, analytics, ads or crash reporting, and no device fingerprint or usage statistics; the master password is never stored in any recoverable form — only a PBKDF2-derived verifier is kept.
- **Good practice**: this extension is built for development, testing and everyday sign-in scenarios, so we recommend not storing highly sensitive credentials (banking, payment, etc.) in any browser extension; the master password itself cannot be retrieved. Prepare offline recovery in advance as described below; without prior setup and its matching key, you still need a decryptable backup or the data cannot be recovered. Back up both vaults regularly (.aph / .aphid). Clipboard auto-clear is already on — the two locks you may want to switch on are auto idle lock and "Lock on browser restart".

> 📋 The per-permission breakdown for all 13 permissions is in the [Contributing Guide — Chrome Permissions](./docs/CONTRIBUTING.md#chrome-permissions); the encryption scheme, session lifecycle and backup formats are in [ARCHITECTURE.en.md](./docs/ARCHITECTURE.en.md#encryption-scheme).

## 📥 Install & Get Started

### Install

| Method                  | Steps                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 🛍 **Chrome Web Store**  | Visit the [store page](https://chromewebstore.google.com/detail/account-password-helper/fgimkdodpjfkddmildjieojpfakpanli?ref=ghreadme) and click "Add to Chrome" — updates are pushed automatically. **Recommended**                                                                                                                                                                        |
| 📦 **GitHub Releases**  | Download the latest zip from [Releases](https://github.com/liaolongdong/account-password-helper/releases/latest), extract it to a **fixed directory**, then enable "Developer mode" at `chrome://extensions/` and "Load unpacked" that directory. For users who cannot reach Google; no auto-update, but the extension checks GitHub Releases every 6 hours and shows a notice in the popup |
| 🛠 **Build from source** | `pnpm install && pnpm build`, then load `.output/chrome-mv3/` the same way. Full commands and requirements are in the [Contributing Guide — Common Commands](./docs/CONTRIBUTING.md#common-commands)                                                                                                                                                                                        |

> ⚠️ When updating a manually loaded install, **overwrite** the files in the original directory — **never** load from a different path, or Chrome treats it as a fresh install and **your existing password data becomes inaccessible**.

### Four steps to running

1. **Set the master password**: on first visit to the manager, choose one (at least 8 characters with letters + digits + special characters) and a session validity (default 24 hours)
2. **Pick a fill mode**: fresh installs default to **inline fill** — a key icon appears in a focused login field and you pick an account there. Switch to **Sidebar** (auto-opens on focus) or **Manual** in Preferences; users upgrading keep the side-panel behaviour they had before, so nothing changes silently under them
3. **Import what you have**: "Data Management → Import" on the manager page accepts CSV or JSON and auto-detects Chrome / Edge, Firefox, LastPass, Bitwarden, 1Password and KeePassXC exports
4. **Turn on auto-submit if you want it**: with "Preferences → Auto-submit login" enabled, `Ctrl+Shift+F` clicks the login button as well

### Optional offline recovery: prepare ahead, not a backup

Offline recovery is **off by default, with no automatic migration**. Under "Security Settings → Offline Recovery Key", enter the current master password to create, replace or disable a recovery key. Creation and replacement require saving a `.aphrecovery` kit and re-entering it for verification before activation. The kit is **unencrypted plaintext** and contains only the recovery key, kit ID, version and time — **not the vault**. Keep it safe, separate from the device and data backups; do not leave it in Downloads or send it by email or cloud drive.

The recovery key comes from 32 random bytes. Domain-separated HKDF-SHA256 derives a non-exportable AES-GCM wrapping key; the current master-password configuration is used as AAD to bind the data key. The extension persists only the wrapped data key and non-sensitive metadata, not the recovery key or its wrapping key. The master password is still never stored as plaintext or reversible ciphertext. Recovery adds no network requests, permissions or telemetry; the existing anonymous version check is unchanged.

Once recovery is enabled, an ordinary master-password change also requires saving and verifying a replacement kit first; after success, the old key no longer works at the current local entry point. Users without recovery keep the original password-change interaction. If a password or trash record cannot be decrypted, the change aborts by default; after the abort, an explicit informed opt-in can carry those records through, but the new master password cannot read them. **Creating, replacing or disabling recovery is not a data backup.** Replacement or disabling cannot revoke an attacker's existing copy of an old recovery key plus its old envelope/ciphertext. If exposure is suspected, change the master password to rotate the data key; historical data already copied cannot be recalled. Locking or expiry clears session material without disabling offline recovery.

### Moving to another browser or machine

Your vault travels in one encrypted file — no sync service, and no third-party authorization anywhere in the chain:

1. **Export on the source machine**: "Data Management → Export Encrypted Backup" on the manager page, confirm the master password, and you get `backup_YYYYMMDD_HHmmss.aph`. Before that file is written, the extension decrypts the container it just produced and checks it round-trip; only a pass lets the file out, and the backup chip in the manager header flips to "Backed up today" — before you start moving, make sure it is not the red "Never backed up".
2. **Any carrier will do**: a cloud drive, a USB stick, an email to yourself. Where you put it does not matter — what lands there is only `salt + IV + AES-256-GCM ciphertext`, with the key derived from your master password through 600,000 PBKDF2 rounds, so nothing opens without that password. That is precisely why this extension ships no cloud sync.
3. **Install and set a master password on the new machine**: it may be a different one — **it does not have to match**.
4. **Import**: "Data Management → Import Encrypted Backup", upload the `.aph`, enter **the master password used at export**, decrypt to a preview, then confirm. Entries land re-encrypted field by field with that machine's current key.

- **Travels with the `.aph`**: account, password, URL, tag, note, TOTP secret, create time, update time, favorite — the nine fields of every entry.
- **Has its own export, so move it separately**: the personal info vault exports an `.aphid` encrypted backup; site rules export as plain JSON (domains, selectors and behaviour overrides only, never accounts or passwords) and merge by domain on import, reporting added / updated / ignored.
- **Does not travel — set it again on the new machine**: the master password itself, session validity and idle auto-lock, auto-submit login, clipboard auto-clear, language and theme, page size and sorting, the cross-subdomain matching tier, per-entry change reminders, plus the Trash and password history, neither of which has an export.

> ⚠️ Three things to know: **the import appends instead of merging** — no deduplication, and it shares the 2,000-entry cap with adding entries and page auto-save; when there is not enough room you choose to import only the first N entries or cancel, so an empty vault is the cleanest landing spot and leftovers can be cleared afterwards with "Remove Duplicates" (same username + same URL counts as one group; the favorited entry is the one kept, and when a group holds several favorites, the most recently updated of them). **Runtime**: desktop Chrome / Edge are the verified targets — the `.aph` itself is browser-agnostic, so any Chromium browser that can run the extension behaves the same, while the Firefox build ships MV2 and both release and verification are Chrome-based. And **keep that `.aph` until you have checked the entry count on the new machine** — its key is derived from the password you entered at export time, so it is a way back only if you still know that export-time password. If it was the same password you have now forgotten, the old backup remains unreadable; a recovery key cannot open it either. Verify the backup first and import it on another device or in a separate browser profile to check it before considering a wipe of the original vault — never wipe first and test later.

### Shortcut Cheat Sheet

<details>
<summary>Expand the 5 keys, their default behaviour and the rebinding limits — the four steps above never need this table</summary>

| Action                    | Windows / Linux | macOS         | Default behaviour                                                                                                                             |
| ------------------------- | --------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Open the password manager | `Ctrl+Shift+P`  | `Cmd+Shift+P` | Opens the options page                                                                                                                        |
| Toggle the side panel     | `Ctrl+Shift+L`  | `Cmd+Shift+L` | Opens / closes the side panel                                                                                                                 |
| Quick fill                | `Ctrl+Shift+F`  | `Cmd+Shift+F` | Fills the best-matching account + ticks consent; with "Auto-submit login" on, it clicks the login button too                                  |
| Open inline dropdown      | `Ctrl+Shift+K`  | `Cmd+Shift+K` | Expands the account dropdown on the focused input (press again to collapse)                                                                   |
| Command palette           | `Ctrl+K`        | `Cmd+K`       | Manager page only — filters and opens any of its 30 commands; not an extension shortcut, so it is absent from `chrome://extensions/shortcuts` |

> Keys cannot be rebound inside the extension (Chrome exposes no `commands.update()`) — change them at `chrome://extensions/shortcuts`. The read-only overviews on the manager page ("Help → Keyboard Shortcuts") and in the side panel's Help dialog flag any key that is currently not active. Command IDs and constraints are in the [Contributing Guide — Keyboard Shortcuts](./docs/CONTRIBUTING.md#keyboard-shortcuts).

</details>

## ❓ FAQ

<details open>
<summary><strong>Will my passwords be uploaded to the cloud?</strong></summary>

No. Data lives only in your browser's local storage, with sensitive fields encrypted field by field before they are written. The only outbound request is an anonymous version check every 6 hours — see [Security & Privacy](#-security--privacy).

</details>

<details>
<summary><strong>What if I forget the master password?</strong></summary>

The master password itself cannot be retrieved. **If you enabled offline recovery beforehand and kept the matching key**, enter it or import the `.aphrecovery` kit on the manager lock screen, set a new master password, then save and re-enter the new kit to verify it. Recovery covers the current local passwords, password trash, password history, personal info and personal info trash. By default, any undecryptable data blocks in-place recovery and nothing is changed. Only after such an abort, and only with explicit informed consent, can the rest be recovered; those records stay in the vault as-is, remain unreadable under the new master password, and are omitted from lists and backups. The vault stays locked afterward; unlock with the new master password.

Without a usable recovery key, first **verify `.aph` / `.aphid` files read-only** in the forgot-password wizard using **each file's export-time master password**, not a recovery key. If that was the same password you have now forgotten, the old backup remains unreadable. Three consecutive failures inside this panel make it wait 30 seconds before another attempt (the check runs entirely on your device — no file and nothing else is uploaded — and closing the panel starts over). After verification, import on another device or in a separate browser profile and check the result; a plaintext CSV / JSON export is another possible data source. **Never wipe the original vault before testing a backup.** With neither a usable recovery key nor a decryptable backup (including a usable plaintext export), the data cannot be recovered; the last-resort "Reset all data" irreversibly clears the local vault.

Hints only jog your memory: they are not security questions or unlock credentials, you can edit or clear one any time under Security settings → Master password hint, and on the unlock screen a hint shows up as its own info bar after three mistypes in a row with a Hide control to take it off the screen. Recovery must be set up in advance, not added after the vault is already locked out. If the data or browser profile is lost, a recovery key alone is useless; a matching data backup is still required.

</details>

<details>
<summary><strong>What happens when the session expires?</strong></summary>

Expiry clears key material and the in-memory cache only — the sensitive fields on disk are already ciphertext, so there is no bulk re-encryption step and nothing stalls. Verify the master password again to restore access; no data is lost.

</details>

<details>
<summary><strong>Can I import from other password managers?</strong></summary>

Yes. Upload a CSV or JSON file in the import dialog; Chrome / Edge, Firefox, LastPass, Bitwarden, 1Password and KeePassXC formats are auto-detected and mapped, which takes about 30 seconds. Excel files must be re-saved as CSV (.xlsx is not parsed).

</details>

<details>
<summary><strong>Can one account cover every subdomain of a site?</strong></summary>

The manager page header carries a "Cross-subdomain matching" control with three tiers, and the default is "Exact match only". "Exact + wildcard entries" makes an account saved as `*.qq.com` surface on any subdomain of that site; "Same main domain" adds a fallback — when the current host has no entries of its own, the apex (`qq.com`) and sibling subdomains appear, badged "Cross-subdomain". Widening changes only which entries are offered: the auto-save duplicate rule is deliberately tier-independent, so a wider tier never changes which entry a save overwrites, and the side panel and the inline dropdown share one ordering, so quick fill takes the first row.

</details>

<details>
<summary><strong>Several services share one domain but run on different ports — will their accounts mix?</strong></summary>

By default only `localhost` / `127.0.0.1` / `[::1]` are separated by port (those three spellings count as one machine, so an account on a given port fills on all of them); for every other host the port is ignored when comparing, so accounts for `example.com:8443` and `example.com:9090` do show up on each other's pages. To separate them, switch the port option in the same dialog to "Isolate by port": an account whose URL declares a port appears only on that port, and one without a port is read as "the domain's front door" and appears only on the scheme's default port (80 for http, 443 for https). This tier applies to `localhost` too, and stacks with the three cross-subdomain tiers. At every tier a local page lists only your ma when the port does keep same-host accounts off a local page, the header chip lights up with the current port (e.g. `:3000`) and one click reveals them. Local pages gain a third axis: dev / fat / uat / prod usually share one front-end address, so the URL cannot say which backend a page talks to and you declare it once through the side panel header's 'Pick environment' chip (options are summarised from the URLs already saved, so no mapping table to maintain). A binding is a **union**, never a replacement - your own local accounts stay. It ignores ports, applies to one host + port, lives in browser memory only, and is **never accepted on a public page** (the gate sits in the pure predicate and the background writer, not in the interface). Hosts tagged `prod` / `online`, or whose name reveals no environment (such as `example.com`), need a confirmation before the first bind; that confirmation is decided by the background and lasts for the browser session. Auto-save ignores bindings: signing in on a local page still files the account under that page's own address.

While it is on, the side panel header shows the current port (e.g. `:8443`). Clicking it temporarily reveals accounts from other ports of the same domain on this page — that choice is never saved and resets when you switch tabs. Those rows carry an "Other port" badge, sort to the end of the list, and offer only copy and "open site": typing a `:9090` password into a `:8443` login form produces a failure nobody can explain. Auto-save obeys the same ownership rule, so signing in on a non-default port updates only an account on that port and never overwrites the same username on another one.

</details>

<details>
<summary><strong>What if the login fields are not detected, or nothing fills?</strong></summary>

When the form lives inside custom components (typically Web Components pages), open "Site rules" on the manager page and pin the CSS selector for that domain's username or password field — pin only the side that is misdetected and the other side keeps using automatic detection (an SMS-code login page has no password field at all, so simply leave the password selector empty), and the fill always honours exactly what you pinned — while both the in-page receipt and the side-panel toast say that this write came from **your site rule** (calling it out outright when the value goes into an unmasked field that looks like a verification-code input), so a misconfigured rule is visible the moment it fires. Or press "Pick" in the form, switch to an open tab for that site and click the field; only the selector is returned, never the field value. The domain must match the login page exactly, wildcards are not supported. Each rule ships with "Shadow DOM penetration" switched on and it can be turned off to match the main document only; the Preferences panel carries a master gate under the same name, and switching it off stops every site from crossing the boundary (a site rule can only narrow it further while that gate is on, never re-open it). Note that no extension can read a closed shadow root (`mode: 'closed'`), only open ones. Finished rules export as JSON (plain text — domains, selectors and behaviour overrides, never credentials) for backup or team sharing, and importing merges by domain with an added / updated / skipped report.

</details>

<details>
<summary><strong>When I open the exported CSV in Excel, some passwords or notes turn into error values?</strong></summary>

If a field's value itself starts with `=`, `+`, `-` or `@` (all four are in the password generator's symbol set), Excel evaluates that cell as a formula. The export deliberately does not formula-escape: prefixing rewrites the field, and a password is consumed character by character, so a prefixed value would be wrong both when copied out of the sheet and when re-imported — and the export → import round trip would stop being reversible. Treat export files as data you produced on your own machine, and prefer the encrypted backup (.aph) when moving between machines.

</details>

<details>
<summary><strong>Can I recover deleted passwords?</strong></summary>

Yes. Deleted entries move to the trash for 30 days — restore or permanently delete them under "Data Management → Trash". Mistaken password edits can be reverted from the entry's "Password history".

</details>

<details>
<summary><strong>Is there a limit on how many entries I can store?</strong></summary>

Yes. The password list holds up to 2,000 entries, counted on the list itself — entries sitting in the trash do not take a slot. Once it is full, adding, importing, page auto-save and restoring from the trash are all refused with an explicit message; nothing you already stored is silently overwritten or dropped. When an import exceeds the remaining slots, the preview shows how many entries still fit and how many will be ignored, and you choose to import just those or cancel. To make room, delete entries you no longer need from the password list — an entry releases its slot the moment it moves to the trash, so emptying the trash is not required — or keep a full copy via "Export Data" / "Export JSON" / "Export Encrypted Backup" and then trim the list.

</details>

<details>
<summary><strong>Does the manager page get sluggish near the entry limit?</strong></summary>

Not as a function of how many entries you have. The list paints one page at a time (100 rows by default, 50 / 100 / 200 on demand, and the size you pick is remembered locally for your next visit), so searching, filtering as you type, flipping pages and hovering all land in the same range at 600 entries as at the 2000 entry cap — measured on the same machine with the same harness. Opening the page still reads and decrypts the whole vault once, and that step does track vault size; the promise here is "cost does not grow row by row", not "constant time". Pagination only changes how many rows are drawn: search, sorting, export and the "total / filtered" readout still cover the entire matching set, and checked entries are kept across pages (the pager tells you how many of them are off-page). One thing to know: the header checkbox selects the current page only, as in any table — switch to 200 rows per page, or tick page by page, when you need a large batch.

</details>

<details>
<summary><strong>The side panel doesn't show, or is slow the first time?</strong></summary>

The side panel relies on Chrome's Side Panel API (Chromium 114 or newer); you can also click the extension icon or press `Ctrl+Shift+L` / `Cmd+Shift+L`. On Windows the first cold start can take 1–2 extra seconds because Defender scans each extension file — add `%LOCALAPPDATA%\Google\Chrome\User Data\Default\Extensions` to the exclusion list to bring it under one second (not needed on Mac).

</details>

> 📖 More questions (TOTP usage & troubleshooting, fill troubleshooting, email backup, encrypted backup, the favorites limit, etc.) are covered in the full FAQ on the [live demo page](https://liaolongdong.github.io/account-password-helper/en.html) and the per-feature notes in [docs/ARCHITECTURE.en.md](./docs/ARCHITECTURE.en.md).

## 🕒 Changelog

Highlights from the most recent releases. The item-by-item record is in [CHANGELOG.md](./CHANGELOG.md); packages and release notes are on [Releases](https://github.com/liaolongdong/account-password-helper/releases).

### v3.22.0 (2026-11-04)

- **Summoning the Personal Info Vault while locked no longer dead-ends**: once you unlock, the right-click request that started it resumes by itself, the gate re-checks the session, and a failed resume or delivery says so instead of going silent.

### v3.21.0 (2026-11-03)

- **Concurrent writes settled**: sensitive writes take the newest ciphertext field by field, one context can no longer overwrite fields another never read, and a genuine clash is rejected with a readable edit-conflict message.
- **Key derivation and batch encryption moved out of the commit lock**: no nested lease inside the lock, a failed trash rewrite is no longer silent, and history snapshots now record the ciphertext the write actually replaced.
- **An expired session always clears the master password you typed**; when auto-save runs into an edit conflict you get localised copy instead of a raw storage-layer string.
- **Importing a backup no longer resurrects entries deleted while it ran**; the page observer only registers candidates and defers text checks until after the debounce, evicting the oldest candidate on overflow.

### v3.20.0 (2026-10-27)

- **Right-click any web input to open the Personal Info Vault**: in the cases where the field hint never appears (undetected fields, non-top frames) you no longer have to walk back to the manager page; after copying, "Back to the page" returns you to the field you were in — the source tab is only ever the id Chrome stamped, and its origin is re-checked before switching.
- **The "leave a way out" step after setting the master password can enrol an offline recovery key on the spot** — an in-card button opens the recovery settings, and the copy still says you can do it later.
- **Dismissing the backup nudge now survives a refresh**: it stays gone for the browser session (`chrome.storage.session`, nothing written to disk), and the banner no longer flashes into view before all three inputs have been read.
- **Whole-blob writes are serialised**: the password vault, the trash and the personal info vault all commit their read-modify-write behind one commit lock, so a concurrent context can no longer overwrite rows it never read.

### v3.19.0 (2026-10-26)

- **The offline recovery key now really gets the local vault back** after a forgotten master password: five local domains covered, and undecryptable records no longer force a wipe — the plaintext download step spells out its own risk.
- **Backup status moved from the Data menu into a header chip**, plus a light in-session nudge.
- **The master-password hint can be edited or cleared any time**, not only at first setup, and it hands off cleanly to the forgot-password wizard.
- **Eleven built-in personal-info fields gained format-shaped placeholders**, so you know what to type and in what shape.

### v3.18.0 (2026-10-23)

- **Local dev pages can bind to a remote environment**: declare that this `localhost` page is really the dev / fat / uat / prod front end, and reuse the credentials already stored for it.
- **Sidebar and list ordering now rank by relevance to the current site**; the matching tier only decides visibility, never order.
- The first identity-vault hit is scrolled into view; the site filter shares the loopback-alias yardstick; the shortcut sheet lists `⌘K` for the command palette.

### v3.17.0 (2026-10-22)

- **The toolbar icon switches between a key and a padlock** with the session state, so unlocked vs locked is readable at a glance.
- **Personal-info field hints**: the first bubble says where the switch lives and the collapse button shows its shortcut; organisation credential numbers moved into a layer of their own, and five domestic form scenarios joined the dictionary.
- Preferences rows reordered by usage frequency, with the field-hint switch sitting right under the quick-fill mode.

### v3.16.0 (2026-10-14)

- **Site rules can override the fill entry per domain**: keep the sidebar globally while a single site falls back to the inline panel or manual mode. The settings panel now states which entry the site rule pins it to, and clearing the last override removes the rule instead of leaving you stuck with a setting you cannot change back.
- **Personal info vault re-verification is now a three-way choice**, defaulting to "verify once per session" — no prompt on every use, but not a free pass for the whole session either.
- **Backup reminder closes the loop with the disk**: it only clears after a full export actually lands, so glancing at the dialog no longer counts as "backed up".
- **A new "About" drawer on the management page** gathers the version, where your data lives, and the public links in one place; the per-entry "view details" action now uses a custom detail card — long values wrap instead of stacking vertically, and notes are one click to copy.
- **Command palette no longer leaks the scroll**: the overlay becomes the scroll container itself, so reaching the bottom of the list stops handing the wheel to the whole page.

### v3.15.1 / v3.15.2 (2026-10-11)

Two polish patches: the re-verification dialog cuts its scroll chain and action-icon spacing normalises to 8px; filter dropdown tooltips now cover the whole row and the collapsed selection label, so long site names are readable without opening the dropdown.

### v3.15.0 (2026-10-11)

- **Filter by site**, including a dedicated "(no URL)" bucket so entries without a site address are easy to sort out.
- **Tag limit raised to 5**, with candidate lists showing entry counts and the full original text on hover.
- **One click from the detail drawer searches the personal info vault with that username**; auto-save now prefills a tag from the site name in the page title instead of the entire title.

## 🚀 Try It Now

🔗 [Install from Chrome Web Store](https://chromewebstore.google.com/detail/account-password-helper/fgimkdodpjfkddmildjieojpfakpanli?ref=ghreadme) (one-click install, auto-updates) · [Download from GitHub Releases](https://github.com/liaolongdong/account-password-helper/releases/latest) (if Google is unreachable) · [Live Demo](https://liaolongdong.github.io/account-password-helper/en.html)

If this project helps you, please give it a ⭐️ and leave a [review on the Chrome Web Store](https://chromewebstore.google.com/detail/account-password-helper/fgimkdodpjfkddmildjieojpfakpanli/reviews?ref=ghreadme) — it means the world to an open-source contributor! Issues and pull requests are welcome; the full changelog is in [CHANGELOG.md](./CHANGELOG.md).

## 🧩 More by the author

Same author, same rules: open source, offline, data stays on your machine. See the [author page](https://liaolongdong.github.io/account-password-helper/author.en.html) for background and the full open-source portfolio, read the [personal blog](https://liaolongdong.github.io/better-blog/), or browse [github.com/liaolongdong](https://github.com/liaolongdong).

- [Transfer Any File](https://github.com/liaolongdong/transfer-any-file) — an offline converter that turns 14 formats into each other inside the browser without uploading a byte. Markdown, Word, PDF, Excel, CSV, JSON, HTML and images convert on your own machine, with mixed-format batches, automatic multi-step chains, preview and inline editing, and ZIP packaging. No account, no upload, no network request. [Product page](https://liaolongdong.github.io/transfer-any-file/) · [Chrome Web Store](https://chromewebstore.google.com/detail/blkdmpkcaceicinkhindniepbbbaekkb)
- [Cross-origin Proxy](https://github.com/liaolongdong/cross-origin-proxy) — proxies a page's API requests to another backend environment: rewrite URLs, headers and responses, mock conditionally, inject delays, block requests, retry failures and forward WebSocket, all configured in the browser with data stored only on your computer. This extension answers "who am I in this environment", that one answers "where do this environment's requests go" — the two are handy together when you debug across environments. [Product page](https://liaolongdong.github.io/cross-origin-proxy/en.html) · [Chrome Web Store](https://chromewebstore.google.com/detail/dednngakllblfilbndkaggphohmpgcbg)

## 🤝 Contributing

Issues and pull requests are welcome. This is a local-first project, and two constraints are hard: **credential data never leaves the machine** and **minimal permissions**. Proposals that cross either line should be discussed in an issue first.

- **Open an issue**: [pick a template](https://github.com/liaolongdong/account-password-helper/issues/new/choose) (bug report and feature request, both with reproduction steps and blast radius)
- **Report a vulnerability**: use the private channel in [.github/SECURITY.md](./.github/SECURITY.md) rather than a public issue
- **Before attaching a screenshot or log**: replace real accounts, emails, passwords and live TOTP codes with placeholders such as `example.com` / `dummy` — published content cannot reliably be withdrawn
- **Setup and commands**: [docs/CONTRIBUTING.md](./docs/CONTRIBUTING.md) | **Documentation map (where a new doc goes / what stays local)**: [docs/README.md](./docs/README.md) | **Code of conduct**: [.github/CODE_OF_CONDUCT.md](./.github/CODE_OF_CONDUCT.md)
- **Quality gates**: every pull request and every commit to `main` runs [ci.yml](./.github/workflows/ci.yml) — `typecheck`, `lint`, `lint:style`, `test:run`, and `build` for both Chrome and Firefox
- **For AI search engines**: a machine-readable project summary lives at [llms.txt](https://liaolongdong.github.io/account-password-helper/llms.txt), alongside the site's `robots.txt` and `sitemap.xml`

## 📄 License

This project is released under the GNU GPL-3.0 (version 3 only, not "or any later version").

- Free to use, modify and distribute (including commercially), but **derivative works must be open-sourced under GPL-3.0**; closed-source redistribution is not permitted.
- The names "Account Password Helper" and "账号密码管理助手", its logos and brand assets are trademarks of the author and are NOT covered by the license.
- This project bundles third-party dependencies (including jsQR under Apache-2.0); attribution is provided in [THIRD-PARTY-NOTICES.md](./docs/THIRD-PARTY-NOTICES.md).
- Previously released versions remain under the MIT license they were published with; GPL-3.0 applies from the first version after the switch.

## 📮 Contact

Email: [924902324@qq.com](mailto:924902324@qq.com?subject=Account%20Password%20Helper%20Feedback)

**WeChat group**: scan the QR code below to add the author on WeChat (ID: `lld_1025`) with the note "aph" to get invited into the plugin user group for feedback and discussion.

<img src="./assets/wx-qrcode/wechat-qrcode.jpg" alt="WeChat group QR code" width="160" />

---

> 📅 Last updated: 2026-11-05 · Feature descriptions track the latest implementation on the current development branch — for published versions see [Releases](https://github.com/liaolongdong/account-password-helper/releases/latest)
