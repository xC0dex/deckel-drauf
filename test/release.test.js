import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { versions } from '../stamp.js';

test('Version in sw.js passt zu den Dateien (sonst: npm run stamp)', () => {
  const { stamped, actual } = versions();
  assert.equal(stamped, actual);
});

test('Alles, was die Seite lädt, ist offline verfügbar', () => {
  const { names } = versions();
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const html = [...read('index.html').matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]);
  const scripts = names.filter((n) => n.endsWith('.js'));
  const imports = scripts.flatMap((f) => [...read(f).matchAll(/(?:from|import) '\.\/([^']+)'/g)].map((m) => m[1]));
  assert.ok(imports.length >= 3);
  for (const f of [...html, ...imports]) assert.ok(names.includes(f), f);
});
