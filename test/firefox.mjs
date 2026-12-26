// End-to-end check against live YouTube in a fresh headless Firefox profile.
// Usage: node test/firefox.mjs [--without-extension]
// GECKODRIVER may name another geckodriver (snap Firefox needs /snap/bin/geckodriver).
import { spawn, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
const PORT = 4567, base = `http://127.0.0.1:${PORT}`;
const bin = process.env.GECKODRIVER ?? (existsSync('/snap/bin/geckodriver') ? '/snap/bin/geckodriver' : 'geckodriver');
const driver = spawn(bin, ['--port', String(PORT)], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let sid, failed = 0;
async function call(method, path, body) {
  const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined });
  const { value } = await r.json();
  if (value?.error) throw new Error(`${value.error}: ${value.message}`);
  return value;
}
const js = (script) => call('POST', `/session/${sid}/execute/sync`, { script, args: [] });
const SEL = 'ytd-watch-next-secondary-results-renderer a[href*="/watch?v="]';
const state = () => js(`
  const ids = [...new Set([...document.querySelectorAll('${SEL}')].map(a => new URL(a.href).searchParams.get('v')))];
  const v = document.querySelector('video');
  return { id: new URL(location.href).searchParams.get('v'), ids, title: document.querySelector('ytd-watch-metadata h1')?.innerText.trim(), ready: v?.readyState ?? 0 }`);
async function settled(id, min = 5) {
  let s, last = -1, same = 0;
  for (let i = 0; i < 40; i++) {
    await sleep(1000); s = await state();
    same = s.id === id && s.title && s.ids.length >= min && s.ids.length === last ? same + 1 : 0;
    last = s.ids.length;
    if (same >= 4) break;
  }
  return s;
}
const check = (name, ok, extra = '') => { if (!ok) failed++; console.log(ok ? 'PASS' : 'FAIL', name, extra); };
const equal = (a, b) => a.join() === b.join();
const click = () => js(`const a = document.querySelector('${SEL}'); a.click(); return new URL(a.href).searchParams.get('v')`);
try {
  for (let i = 0; i < 40; i++) { try { await fetch(base + '/status'); break; } catch { await sleep(250); } }
  sid = (await call('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'firefox', 'moz:firefoxOptions': { args: ['-headless', '--width=1600', '--height=1000'] } } } })).sessionId;
  if (!process.argv.includes('--without-extension')) {
    const zip = execFileSync('python3', ['-I', '-c', `
import zipfile, io, sys, os
b = io.BytesIO(); z = zipfile.ZipFile(b, 'w'); d = sys.argv[1]
[z.write(os.path.join(d, f), f) for f in os.listdir(d)]; z.close(); sys.stdout.buffer.write(b.getvalue())`,
      new URL('../extension', import.meta.url).pathname]);
    await call('POST', `/session/${sid}/moz/addon/install`, { addon: zip.toString('base64'), temporary: true });
  }
  await call('POST', `/session/${sid}/url`, { url: 'https://www.youtube.com/watch?v=a9o7nEWdR8c' });
  const a0 = await settled('a9o7nEWdR8c');
  await js('window.scrollTo(0, document.documentElement.scrollHeight)');
  await sleep(4000);
  const a = await settled('a9o7nEWdR8c');
  check('scrolling loaded more', a.ids.length > a0.ids.length, `${a0.ids.length} -> ${a.ids.length}`);
  await js('window.scrollTo(0, 0)');
  const bId = await click();
  const b = await settled(bId);
  check('ordinary click shows a different list', !equal(a.ids, b.ids), `${b.ids.length} videos`);
  await call('POST', `/session/${sid}/back`);
  const back = await settled(a.id);
  check('Back: identical list', equal(a.ids, back.ids), `${a.ids.length} vs ${back.ids.length}`);
  check('Back: title and player loaded', back.title === a.title && back.ready > 0, `"${back.title}" readyState=${back.ready}`);
  await js('window.scrollTo(0, document.documentElement.scrollHeight)');
  await sleep(4000);
  const deeper = await settled(a.id);
  check('Back: scrolling still loads more', deeper.ids.length > back.ids.length && equal(a.ids, deeper.ids.slice(0, a.ids.length)), `${back.ids.length} -> ${deeper.ids.length}`);
  await call('POST', `/session/${sid}/forward`);
  const fwd = await settled(b.id);
  check('Forward: fresh list', !equal(b.ids, fwd.ids), `${b.ids.length} vs ${fwd.ids.length}`);
  check('Forward: title and player loaded', fwd.title === b.title && fwd.ready > 0, `"${fwd.title}" readyState=${fwd.ready}`);
} catch (e) { failed++; console.log('ERROR', e.message); }
finally { if (sid) await call('DELETE', `/session/${sid}`).catch(() => {}); driver.kill(); }
process.exit(failed ? 1 : 0);
