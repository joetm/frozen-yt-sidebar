// Runs in YouTube's own page context. On Back, YouTube fetches the watch
// page again and gets different sidebar videos. The same response carries the
// player and description, so it can't be blocked; instead the sidebar part is
// replaced with the remembered one before YouTube reads it.
(() => {
  'use strict';

  const MAX_ENTRIES = 50;
  const API = /^\/youtubei\/v1\/(get_watch|next)$/;
  const FEED = 'watch-next-feed';

  // History entry key -> { videoId, sidebar (JSON string) }. Keyed by history
  // entry, not video, so two visits to one video each keep their own list.
  const saved = new Map();
  let restoring = null; // the saved entry a Back is currently returning to

  const entryKey = () => window.navigation?.currentEntry?.key;
  const urlVideoId = () =>
    location.pathname === '/watch' ? new URLSearchParams(location.search).get('v') : null;

  function save(key, entry) {
    saved.delete(key);
    saved.set(key, entry);
    if (saved.size > MAX_ENTRIES) saved.delete(saved.keys().next().value);
  }

  // The array holding the video list and its trailing "load more" item.
  function feedItems(sidebar) {
    const results = sidebar?.secondaryResults?.results;
    if (!Array.isArray(results)) return null;
    const section = results.find((r) => Array.isArray(r.itemSectionRenderer?.contents));
    return section ? section.itemSectionRenderer.contents : results;
  }

  // Record batches loaded by scrolling, and lists swapped by the filter chips.
  function recordContinuation(key, data) {
    const entry = saved.get(key);
    if (!entry) return;
    for (const action of data?.onResponseReceivedEndpoints ?? []) {
      const append = action.appendContinuationItemsAction;
      const reload = action.reloadContinuationItemsCommand;
      const command = append ?? reload;
      if (command?.targetId !== FEED || !Array.isArray(command.continuationItems)) continue;
      const sidebar = JSON.parse(entry.sidebar);
      const items = feedItems(sidebar);
      if (!items) return;
      if (reload) items.length = 0;
      else if (items.at(-1)?.continuationItemRenderer) items.pop();
      items.push(...command.continuationItems);
      entry.sidebar = JSON.stringify(sidebar);
    }
  }

  // Returns the response text with the remembered sidebar, or null to leave it alone.
  function withSavedSidebar(text, entry) {
    const data = JSON.parse(text);
    for (const part of Array.isArray(data) ? data : [data]) {
      const watch = part?.watchNextResponse ?? part;
      const columns = watch?.contents?.twoColumnWatchNextResults;
      if (!columns?.secondaryResults) continue;
      if (watch.currentVideoEndpoint?.watchEndpoint?.videoId !== entry.videoId) continue;
      columns.secondaryResults = JSON.parse(entry.sidebar);
      return JSON.stringify(data);
    }
    return null;
  }

  async function restoreInto(response, entry) {
    if (!response.ok) return response;
    const text = await response.text();
    let body = text;
    try {
      body = withSavedSidebar(text, entry) ?? text;
    } catch {
      // Unknown format: hand over exactly what YouTube sent.
    }
    const replacement = new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
    Object.defineProperty(replacement, 'url', { value: response.url });
    return replacement;
  }

  const originalFetch = window.fetch;
  window.fetch = function fetch(input) {
    const promise = originalFetch.apply(this, arguments);
    let path;
    try {
      path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
    } catch {
      return promise;
    }
    if (!API.test(path)) return promise;

    if (restoring) {
      const entry = restoring;
      return promise.then((response) => restoreInto(response, entry));
    }
    if (path.endsWith('/next')) {
      const key = entryKey();
      promise
        .then((response) => response.clone().json())
        .then((data) => recordContinuation(key, data))
        .catch(() => {});
    }
    return promise;
  };

  // Going Back restores; going Forward gets whatever YouTube sends.
  window.navigation?.addEventListener('currententrychange', (event) => {
    if (event.navigationType !== 'traverse') return;
    const wentBack = window.navigation.currentEntry.index < event.from.index;
    const entry = wentBack ? saved.get(entryKey()) : null;
    restoring = entry && entry.videoId === urlVideoId() ? entry : null;
  });

  document.addEventListener('yt-navigate-finish', () => { restoring = null; }, true);

  // Fires for direct loads and in-page navigation, once the URL is up to date.
  document.addEventListener('yt-page-data-fetched', (event) => {
    try {
      const sidebar =
        event.detail?.pageData?.response?.contents?.twoColumnWatchNextResults?.secondaryResults;
      const key = entryKey();
      const videoId = urlVideoId();
      if (sidebar && key && videoId) save(key, { videoId, sidebar: JSON.stringify(sidebar) });
    } catch {
      // Never let a format change disturb the page.
    }
  }, true);
})();
