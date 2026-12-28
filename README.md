<img src="site/logo.svg" width="72" alt="">

# Hush

[Website](https://hush-chi-three.vercel.app)

Hush is a browser extension that blurs private content on WhatsApp Web, and on any other site you choose, until you hover over it. It is for offices, trains, cafes and screen sharing.

## What it hides

Messages, chat previews, names, photos, media, and the box you type in. You can turn each one off in the popup, change the blur strength, or stop hover from revealing content. Panic mode blurs the whole page.

**Other sites:** open the popup on any page, such as your email, and switch on "Blur on (site)". Your browser asks for access to that site only. Hush then blurs all text, pictures and video there, and remembers the choice.

## Download

Get the ready-made files from the [website](https://hush-chi-three.vercel.app/#install) or [Releases](https://github.com/Viral-Sachde/hush/releases), then follow the install steps below. For Chrome, unzip the file first. For Firefox, load the zip as it is.

## Build it yourself

You need [Rust](https://rustup.rs).

```sh
cargo run --release
```

This writes `dist/chrome` and `dist/firefox`.

## Install

**Chrome**

1. Open `chrome://extensions` and turn on Developer mode.
2. Click "Load unpacked" and choose the unzipped `hush-chrome` folder (or `dist/chrome` if you built it).

**Firefox**

1. Open `about:debugging#/runtime/this-firefox`.
2. Click "Load Temporary Add-on" and choose the downloaded zip (or `dist/firefox/manifest.json` if you built it).
3. If Hush does not run on WhatsApp Web, allow access to the site in the extension's permissions.

Firefox removes temporary add-ons when it closes, so load it again after a restart.

Reload any open WhatsApp Web tab after installing.

## Shortcuts

| Keys | Action |
| --- | --- |
| Alt+Shift+X | Turn Hush on or off |
| Alt+Shift+Z | Turn panic mode on or off |

You can change them in your browser's extension shortcut settings.

## Add a site

Each site is one file in `sites/`. The Rust compiler turns these files into plain CSS and extension manifests at build time.

1. Copy `sites/whatsapp.toml` to `sites/yoursite.toml`. Use it as the example for the format.
2. Change the site id, name, hosts and rules to match the new site.
3. Run `cargo run --release`, reload the extension, and check the site by eye.

Prefer selectors that are likely to last, such as roles and labels, over generated class names.

Set `generic = true` only in `sites/any.toml`, which covers sites that have no rules of their own.

## Test

```sh
cargo test
npm install --no-save playwright-core
node test/run.mjs chrome    # your installed Chrome
node test/run.mjs firefox   # your installed Firefox
```

The browser tests run headless with throwaway profiles and local mock pages.

## Website

The landing page is plain HTML, CSS and JavaScript in `site/`, with no build step. Two small functions in `site/api/` count visits and downloads. They need `REDIS_URL` and `COUNT_SALT`.

## Limits

- On sites you add, frames from a different site stay readable, and so can text drawn as a background picture in a stylesheet. Tab titles are never hidden, on any site.

- Hush hides content from people looking at your screen. It does not protect you from malware, other extensions, or anyone with access to your account.
- Anyone at your keyboard can hover to reveal content or turn Hush off.
- WhatsApp can change its page at any time and break the rules. If that happens, content may show unblurred. Check that the blur works before you rely on it.
- It works only in the browser where you install it, not in the WhatsApp phone or desktop apps, or in system notifications.

## Privacy

Hush makes no network requests and does not read, store or send page content. See [PRIVACY.md](PRIVACY.md).

## Releasing a new version

No ceremony, just six steps. The example is 0.1.1.

1. Change the version in `Cargo.toml` and `site/api/download.js`. They must match.
2. Build and zip:

   ```sh
   cargo run --release
   rm -rf rel && mkdir -p rel/hush-chrome
   cp -R dist/chrome/. LICENSE rel/hush-chrome/
   (cd rel && zip -r hush-chrome-0.1.1.zip hush-chrome)
   (cd dist/firefox && zip -r ../../rel/hush-firefox-0.1.1.zip .)
   zip -j rel/hush-firefox-0.1.1.zip LICENSE
   ```

3. Try both zips on WhatsApp Web. Yes, both.
4. Commit and push the version change.
5. Publish a GitHub release tagged `v0.1.1` with both zips attached. Keep the file names as they are, because the download buttons look for them.
6. Deploy the site last: `cd site && vercel deploy --prod`. Do it before step 5 and the download buttons point at nothing.

## License

[MIT](LICENSE). Hush is not affiliated with, or endorsed by, WhatsApp or Meta.
