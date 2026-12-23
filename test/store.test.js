import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../store.js';

const V2 = '{"v":2,"current":"e1","groups":[{"id":"g1","name":"WG","people":[{"id":"a","name":"Anna"},{"id":"b","name":"Ben"}]}],"events":[{"id":"e1","group":"g1","name":"Silvester","ended":true,"items":[{"id":"i1","by":"a","for":["a","b"],"cents":1000,"note":"Essen","at":1766448000000,"settle":false},{"id":"i2","by":"b","for":["a"],"cents":500,"note":"","at":1766448000001,"settle":true}]}]}';
const fake = (data = {}) => ({ data, full: false, getItem: (k) => data[k] ?? null, setItem(k, v) { if (this.full) throw new Error('voll'); data[k] = v; } });
const open = (s) => { const store = createStore(() => s); store.load(); return store; };

test('Vorhandene Daten aus v2 bleiben byte-genau erhalten', () => {
  const s = fake({ 'quitt.v2': V2 });
  const store = open(s);
  store.change(() => {});
  assert.equal(s.data['quitt.v2'], V2);
});
test('Unlesbares wird gesichert, bevor etwas überschrieben wird', () => {
  const s = fake({ 'quitt.v2': '{kaputt' });
  const store = open(s);
  store.change(() => {});
  assert.equal(store.rescued(), '{kaputt');
  assert.equal(store.broken, '{kaputt');
});
test('Fehlgeschlagenes Speichern ändert nichts', () => {
  const s = fake({ 'quitt.v2': V2 });
  const store = open(s);
  s.full = true;
  assert.equal(store.change((d) => { d.events = []; }), null);
  assert.equal(JSON.stringify(store.state), V2);
});
test('Der zurückgegebene Stand macht die Änderung rückgängig', () => {
  const s = fake({ 'quitt.v2': V2 });
  const store = open(s);
  const before = store.change((d) => { d.events = []; d.current = null; });
  store.replace(before);
  assert.equal(s.data['quitt.v2'], V2);
});
test('Ein Fehler oder ungültige Daten lassen den Stand unberührt', () => {
  const s = fake({ 'quitt.v2': V2 });
  const store = open(s);
  assert.throws(() => store.change((d) => { d.events = []; throw new Error('Fehler'); }));
  assert.equal(store.change((d) => { d.groups = []; }), null); // Anlass ohne Gruppe
  assert.equal(JSON.stringify(store.state), V2);
  assert.equal(s.data['quitt.v2'], V2);
});
test('Gesperrter Speicher', () => {
  const store = createStore(() => { throw new Error('gesperrt'); });
  assert.equal(store.load(), false);
  assert.equal(store.change(() => {}), null);
});
