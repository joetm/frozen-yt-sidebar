import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../extension/freeze.js', import.meta.url), 'utf8');
const API = 'https://www.youtube.com/youtubei/v1/';
const tick = () => new Promise((r) => setTimeout(r, 5));
const more = (t) => ({ continuationItemRenderer: { t } });
const side = (items) => ({ secondaryResults: { results: [{ chips: 1 }, { itemSectionRenderer: { contents: items } }] } });
const watch = (id, items) => [
  { playerResponse: { fresh: true } },
  { watchNextResponse: { currentVideoEndpoint: { watchEndpoint: { videoId: id } },
    contents: { twoColumnWatchNextResults: { results: 'primary', secondaryResults: side(items) } } } },
];
const batch = (kind, items, targetId = 'watch-next-feed') =>
  ({ onResponseReceivedEndpoints: [{ [kind]: { targetId, continuationItems: items } }] });

function page() {
  const win = new EventTarget(), doc = new EventTarget();
  let reply;
  const location = {};
  win.navigation = new EventTarget();
  win.navigation.currentEntry = { index: 0 };
  win.fetch = async () => new Response(reply.body, { status: reply.status });
  vm.runInNewContext(source, { window: win, document: doc, location, Request, Response, URL, URLSearchParams });
  const at = (key, id) => {
    win.navigation.currentEntry = { key, index: Number(key.slice(1)) };
    Object.assign(location, { href: `https://www.youtube.com/watch?v=${id}`, pathname: '/watch', search: `?v=${id}` });
  };
  const fetchText = async (path, body, status = 200) => {
    reply = { body: typeof body === 'string' ? body : JSON.stringify(body), status };
    return (await win.fetch(new Request(API + path))).text();
  };
  return {
    fetchText,
    visit(key, id, items) {
      at(key, id);
      const e = new Event('yt-page-data-fetched');
      e.detail = { pageData: { response: { contents: { twoColumnWatchNextResults: { secondaryResults: side(items) } } } } };
      doc.dispatchEvent(e); doc.dispatchEvent(new Event('yt-navigate-finish'));
    },
    pop(key, id) {
      const e = new Event('currententrychange');
      e.navigationType = 'traverse'; e.from = win.navigation.currentEntry;
      at(key, id); win.navigation.dispatchEvent(e);
    },
    finish() { doc.dispatchEvent(new Event('yt-navigate-finish')); },
  };
}
const items = (text) => JSON.parse(text)[1].watchNextResponse.contents
  .twoColumnWatchNextResults.secondaryResults.secondaryResults.results[1].itemSectionRenderer.contents;

test('Back restores the list and leaves the rest of the response fresh', async () => {
  const p = page(); p.visit('k1', 'A', ['a1']); p.visit('k2', 'B', ['b1']); p.pop('k1', 'A');
  const text = await p.fetchText('get_watch', watch('A', ['new']));
  assert.deepEqual(items(text), ['a1']);
  assert.deepEqual(JSON.parse(text)[0], { playerResponse: { fresh: true } });
});
test('ordinary clicks, including right after a Back, get fresh lists', async () => {
  const p = page(); p.visit('k1', 'A', ['a1']); p.visit('k2', 'B', ['b1']);
  assert.deepEqual(items(await p.fetchText('get_watch', watch('A', ['new']))), ['new']);
  p.pop('k1', 'A');
  assert.deepEqual(items(await p.fetchText('get_watch', watch('C', ['c1']))), ['c1']);
  p.finish();
  assert.deepEqual(items(await p.fetchText('get_watch', watch('A', ['new']))), ['new']);
});
test('Forward gets a fresh list', async () => {
  const p = page(); p.visit('k1', 'A', ['a1']); p.visit('k2', 'B', ['b1']); p.pop('k1', 'A'); p.finish();
  p.pop('k2', 'B');
  assert.deepEqual(items(await p.fetchText('get_watch', watch('B', ['new']))), ['new']);
});
test('two visits to one video keep separate lists', async () => {
  const p = page(); p.visit('k1', 'A', ['first']); p.visit('k2', 'B', []); p.visit('k3', 'A', ['second']);
  p.pop('k1', 'A');
  assert.deepEqual(items(await p.fetchText('get_watch', watch('A', ['new']))), ['first']);
});
test('scrolled batches are kept; comments are not mixed in', async () => {
  const p = page(); p.visit('k1', 'A', ['a1', more(1)]);
  await p.fetchText('next', batch('appendContinuationItemsAction', ['a2', more(2)])); await tick();
  await p.fetchText('next', batch('appendContinuationItemsAction', ['comment'], 'comments-section')); await tick();
  p.visit('k2', 'B', []); p.pop('k1', 'A');
  assert.deepEqual(items(await p.fetchText('get_watch', watch('A', ['new']))), ['a1', 'a2', more(2)]);
});
test('a filter chip replaces the list', async () => {
  const p = page(); p.visit('k1', 'A', ['a1', more(1)]);
  await p.fetchText('next', batch('reloadContinuationItemsCommand', ['f1'])); await tick();
  p.visit('k2', 'B', []); p.pop('k1', 'A');
  assert.deepEqual(items(await p.fetchText('get_watch', watch('A', ['new']))), ['f1']);
});
test('unknown formats and errors pass through untouched', async () => {
  const p = page(); p.visit('k1', 'A', ['a1']); p.visit('k2', 'B', []); p.pop('k1', 'A');
  assert.equal(await p.fetchText('get_watch', 'not json'), 'not json');
  assert.equal(await p.fetchText('get_watch', '{"x": null}'), '{"x": null}');
  assert.equal(await p.fetchText('get_watch', 'oops', 500), 'oops');
});
