# Hush architecture

Hush is a privacy extension: it blurs private content on WhatsApp Web, and on sites the user adds, until you hover it.
The Rust compiler (`src/main.rs`) turns `sites/*.toml` into static CSS, manifests and `sites.js`.
The browser injects that CSS at `document_start`, so nothing runs per message. No WASM is shipped:
native CSS is faster than any runtime code, and Rust does its work at build time.

Build: `cargo run --release` writes `dist/chrome` and `dist/firefox`.

## Layout
- `src/main.rs`, `sites/whatsapp.toml`: compiler and site rules
- `sites/any.toml`: generic rules for sites the user adds; text uses `paint = "ink"` (transparent letters with a blurred shadow)
- `ext/content.js`, `ext/background.js`: tiny runtime glue
- `ext/popup/popup.{html,css,js}`: the popup
- `ext/icons/icon.svg`, `icon-{16,32,48,128}.png`
- `site/index.html`: landing page, one self-contained file
- `test/`: fixture and browser test
- everything in `ext/` is copied as is into both dist folders; `sites.js` is generated into the dist root

## State: `chrome.storage.local`, key `hush`
`{ on: true, panic: false, blur: 8, peek: true, off: { whatsapp: ["names"] } }`
- `on` master switch, `panic` blurs the whole page, `blur` px 2 to 20, `peek` reveal on hover
- `off[siteId]` lists rule ids the user turned OFF. Missing key or field means the default shown above (`off` is `{}`).

## Attributes on `<html>`, set by content.js
- `data-hush="off"` when `on` is false; `data-hush="panic"` when panic is true (panic wins)
- `data-hush-off="names photos"` rules turned off
- `data-hush-peek="off"` when peek is false
- inline style `--hush-blur: 8px`
- No attributes means everything is blurred (fails closed, no flash of private content).

## Generated `sites.js` (classic script)
`globalThis.HUSH_SITES = [{ id: "whatsapp", name: "WhatsApp", hosts: ["web.whatsapp.com"], generic: false, rules: [{ id, label }] }]`
WhatsApp rule ids: `messages`, `previews`, `names`, `photos`, `media`, `composer`.

## Sites the user adds
The browser's granted origins are the only list; nothing is duplicated in storage. The popup calls
`permissions.request`, and `background.js` registers `sites/any.css` and `content.js` for granted origins.

## Shortcuts
`toggle` Alt+Shift+X flips `on`; `panic` Alt+Shift+Z flips `panic`.

## Hard rules
- Permissions: `storage`, `activeTab`, `scripting`, plus the built-in site hosts. Other sites are optional and asked for one at a time. No network requests, analytics, remote fonts or remote code anywhere.
- No em dashes in any file. No frameworks, no npm dependencies.
- Claims must be true: settings are stored locally; page content is never read, stored or sent.
