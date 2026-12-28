# Privacy

The Hush extension collects no data.

- **Page content:** Hush blurs content with CSS. It does not read, store or send your messages, names, photos or anything else on the page.
- **Settings:** your choices (on or off, panic mode, blur strength, hover, and which rules are off) are saved in your browser's local extension storage. They are not sent anywhere.
- **Network:** Hush makes no network requests. It has no analytics, remote fonts or remote code.
- **Permissions:** `storage` saves your settings. `activeTab` lets the popup see the address of the tab you open it on, so it can offer to blur that site. `scripting` applies the blur to sites you add.
- **Sites:** Hush starts with access to WhatsApp Web only. When you switch it on for another site, your browser asks you to allow that one site. Switching it off gives the access back. The browser keeps the list of allowed sites on your device.

Removing the extension deletes its saved settings.

WhatsApp Web itself is covered by WhatsApp's own privacy policy. Hush is not affiliated with WhatsApp or Meta.

## This website

This part is about hush-chi-three.vercel.app, not the extension. The extension never contacts it.

The site counts how many people visit, how many are here now, and how many download Hush.

- When you visit or download, our server combines your network address with your browser and system type (such as "Firefox on Mac") and turns them into a keyed code. The address itself is not saved.
- Totals use a HyperLogLog, a structure that estimates how many different codes it has seen without keeping a list of them. Totals can be off by about 1%.
- The "here now" number keeps your code while the page is open and deletes it within about two minutes of you leaving. A second code, used to stop abuse, is deleted after 90 seconds.
- There are no cookies, no advertising and no outside analytics.
- People who share a network and browser type can count as one, and someone who changes network can count twice.

The site is hosted by Vercel, the counts are stored with Redis, and downloads come from GitHub. Each may keep its own server logs.
