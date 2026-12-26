# Frozen YouTube sidebar: design (approved 2026-12-26)

**Why:** On Back, YouTube reloads the watch-page sidebar with different videos, so the list the user was browsing is lost.

**Goal:** After Back to a watch page, the sidebar shows the same videos as before, including ones loaded by scrolling, with no flicker.

**Non-goals:** settings UI, persistence across reload or tab close, freezing on ordinary clicks or the Forward button (changed 2026-12-26 at the user's request), other pages (home, search).

**Must not:** break the player, title, description or comments. On anything unexpected, pass YouTube's response through untouched.

## Observed behaviour (Firefox 162, logged out)
- Direct load: sidebar is in the page's initial data, exposed by the `yt-page-data-fetched` event at
  `detail.pageData.response.contents.twoColumnWatchNextResults.secondaryResults`.
- Click and Back: one `fetch` (Request object) to `/youtubei/v1/get_watch`. The response is a JSON array; one element has
  `watchNextResponse.contents.twoColumnWatchNextResults.secondaryResults`. The same response carries the player data.
- Back fires `popstate` before that fetch. It can be consumed as a stream: `yt-page-data-fetched` fired before the body completed.
- Scrolling the sidebar: `/youtubei/v1/next` with a continuation (to be confirmed during the build).

## Approaches
1. Block the request: rejected, it also carries the player, title and description.
2. **Swap the sidebar inside the response (chosen):** YouTube renders the old list first time.
3. Save and restore page elements: rejected, flicker and races.

## Design
Manifest V3 Firefox extension; one `document_start`, `MAIN`-world content script on www.youtube.com. In memory, per tab.
- Remember `secondaryResults` per video, appending continuation batches.
- Restore on fetches caused by Back only.

## Testing
Unit tests for the data handling, plus real headless Firefox: list identical after Back, player and title load, Forward and ordinary clicks still get a fresh list.

## Distribution
Temporary load via about:debugging, or a zip for unlisted signing on addons.mozilla.org.
