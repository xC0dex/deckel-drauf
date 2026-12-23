// Schreibt den Fingerabdruck aller App-Dateien als VERSION in sw.js.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const file = (name) => new URL(name, import.meta.url);
const PATTERN = /const VERSION = '([^']*)';/;

export function versions() {
  const sw = readFileSync(file('sw.js'), 'utf8');
  const names = [...sw.match(/const FILES = \[(.*?)\];/s)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const hash = createHash('sha256').update(sw.replace(PATTERN, ''));
  for (const name of names) hash.update(name).update(readFileSync(file(name === './' ? 'index.html' : name)));
  return { sw, names, stamped: sw.match(PATTERN)[1], actual: hash.digest('hex').slice(0, 12) };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { sw, actual } = versions();
  writeFileSync(file('sw.js'), sw.replace(PATTERN, `const VERSION = '${actual}';`));
  console.log(`Version ${actual}`);
}
