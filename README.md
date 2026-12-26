# Frozen YouTube Sidebar

![A video page with a frozen sidebar](frozen-yt-sidebar-tn.jpg)

Firefox extension: when you go Back to a YouTube video, the sidebar shows the same videos as before. Forward and ordinary clicks get YouTube's fresh list.
Lists are kept in memory per tab, so reloading the page or closing the tab clears them. Needs Firefox 147+.

## Install
- **Until Firefox restarts:** open `about:debugging#/runtime/this-firefox`, choose *Load Temporary Add-on*, pick `extension/manifest.json`.
- **Permanently:** upload `dist/frozen-yt-sidebar.zip` at https://addons.mozilla.org/developers/ ("On your own"), then open the signed `.xpi` it returns in Firefox.

## Develop
- Unit tests: `node --test test/*.test.mjs`
- Live test in headless Firefox: `node test/firefox.mjs` (add `--without-extension` to see the original behaviour)
- Rebuild the zip: `mkdir -p dist && rm -f dist/*.zip && (cd extension && zip -r ../dist/frozen-yt-sidebar.zip .)`
