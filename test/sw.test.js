import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');

function start({ old = [], online = true } = {}) {
  const base = 'https://x.test/app/', stores = new Map(old.map((k) => [k, new Map()])), on = {}, asked = [];
  const abs = (r) => new URL(r.url ?? r, base).href.split('?')[0];
  const open = async (k) => {
    if (!stores.has(k)) stores.set(k, new Map());
    const m = stores.get(k);
    return { match: async (r) => m.get(abs(r)), addAll: async (rs) => { if (!online) throw new Error('offline'); for (const r of rs) m.set(abs(r), `cached ${abs(r)}`); } };
  };
  vm.runInNewContext(source, {
    self: { addEventListener: (t, f) => { on[t] = f; }, clients: { claim: async () => {} } },
    caches: { open, keys: async () => [...stores.keys()], delete: async (k) => stores.delete(k) },
    Request: class { constructor(url, o) { this.url = new URL(url, base).href; Object.assign(this, o); } },
    fetch: async (r) => { asked.push(r.url); return 'network'; },
  });
  const wait = (type, extra) => { let p; on[type]({ waitUntil: (x) => { p = x; }, respondWith: (x) => { p = x; }, ...extra }); return p; };
  return { stores, asked, wait };
}
test('Nach der Installation antwortet der Cache, auch mit Suchteil', async () => {
  const sw = start();
  await sw.wait('install');
  assert.equal(await sw.wait('fetch', { request: { method: 'GET', url: 'https://x.test/app/?a=1' } }), 'cached https://x.test/app/');
  assert.deepEqual(sw.asked, []);
});
test('Aktivieren löscht nur eigene alte Versionen', async () => {
  const sw = start({ old: ['quitt-alt', 'andere-app'] });
  await sw.wait('install'); await sw.wait('activate');
  const keys = [...sw.stores.keys()];
  assert.ok(keys.includes('andere-app') && !keys.includes('quitt-alt') && keys.length === 2);
});
test('Unvollständige Installation schlägt fehl', async () => {
  await assert.rejects(start({ online: false }).wait('install'));
});
