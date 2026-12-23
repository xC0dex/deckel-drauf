import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCents, split, balances, transfers, summary, validate, total, perPerson, plan, openTransfers } from '../logic.js';

const people = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: { a: 'Anna', b: 'Ben', c: 'Cem', d: 'Dana' }[id] }));
const item = (by, cents, who, extra) => ({ id: Math.random().toString(36), by, cents, for: [...who], note: '', at: 1, settle: false, ...extra });
const event = (...items) => ({ id: 'e', name: 'Test', people, items });

test('Beträge lesen', () => {
  const cases = { 15: 1500, '15,5': 1550, '15,50 €': 1550, '15.50': 1550, '1.234,50': 123450, '1.234': 123400, ',5': 50, '15,': 1500 };
  for (const [text, cents] of Object.entries(cases)) assert.equal(parseCents(text), cents, text);
  for (const bad of ['', '0', ',', '-5', 'abc', '1,234', '1,2,3', '99999999']) assert.equal(parseCents(bad), null, bad);
});

test('Nur für eine andere Person: sie schuldet alles', () => {
  assert.deepEqual(transfers(event(item('a', 1500, 'b'))), [{ from: 'b', to: 'a', cents: 1500 }]);
});

test('Einkauf für alle: jeder gibt ein Viertel', () => {
  const t = transfers(event(item('a', 4000, 'abcd')));
  assert.equal(t.length, 3);
  assert.ok(t.every((x) => x.to === 'a' && x.cents === 1000));
});

test('Restcents gehen nicht verloren', () => {
  assert.deepEqual([...split(item('a', 1000, 'abc')).values()], [334, 333, 333]);
  assert.deepEqual([...split(item('d', 1001, 'abc')).values()], [334, 334, 333]);
});

test('Genau passende Paare ergeben nur zwei Zahlungen', () => {
  assert.equal(transfers(event(item('a', 500, 'b'), item('c', 300, 'd'))).length, 2);
});

test('Zufällige Anlässe: Summe 0, höchstens 3 Zahlungen, danach quitt', () => {
  for (let n = 0; n < 2000; n++) {
    const items = Array.from({ length: 1 + (n % 12) }, () => {
      const who = 'abcd'.split('').filter(() => Math.random() < 0.6);
      return item('abcd'[Math.floor(Math.random() * 4)], 1 + Math.floor(Math.random() * 9999), who.length ? who : ['a']);
    });
    const e = event(...items);
    assert.equal([...balances(e).values()].reduce((x, y) => x + y), 0);
    const open = transfers(e);
    assert.ok(open.length <= 3 && open.every((t) => t.cents > 0));
    for (const t of open) e.items.push(item(t.from, t.cents, [t.to], { settle: true }));
    assert.deepEqual(transfers(e), []);
  }
});

test('Rückzahlungen zählen nicht als Ausgabe', () => {
  assert.equal(total(event(item('a', 1500, 'b'), item('b', 1500, 'a', { settle: true }))), 1500);
});

test('Text für den Chat', () => {
  const text = summary(event(item('a', 1500, 'b', { note: 'Essen' }))).replaceAll('\u00a0', ' ');
  assert.equal(text, 'Test\n\nBen überweist Anna 15,00 €\n\nEingetragen:\n- Essen: Anna zahlt 15,00 € für Ben');
});

test('Abhaken ändert weder Plan noch Reihenfolge und gleicht am Ende alles aus', () => {
  const group = Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, name: `P${i}` }));
  const any = () => `p${Math.floor(Math.random() * 6)}`;
  for (let n = 0; n < 500; n++) {
    const e = { id: 'e', name: 'T', people: group, items: Array.from({ length: 8 }, () => item(any(), 1 + Math.floor(Math.random() * 5000), [any(), 'p0'].filter((x, i, a) => a.indexOf(x) === i))) };
    const strip = (rows) => rows.map(({ from, to, cents }) => ({ from, to, cents }));
    const check = () => {
      const before = strip(plan(e));
      while (openTransfers(e).length) {
        const open = openTransfers(e);
        const t = open[Math.floor(Math.random() * open.length)];
        e.items.push(item(t.from, t.cents, [t.to], { settle: true }));
        assert.deepEqual(strip(plan(e)), before);
      }
      assert.ok([...balances(e).values()].every((c) => c === 0));
    };
    check();
    // Nachträglich geänderte Ausgabe: Plan wird neu berechnet und bleibt dann wieder stabil.
    e.items[0].cents += 777;
    check();
  }
});

test('Details je Person', () => {
  const e = event(item('a', 4000, 'abcd'), item('b', 1000, 'a', { settle: true }));
  assert.deepEqual(perPerson(e).slice(0, 3), [
    { id: 'a', paid: 4000, share: 1000, open: 2000 },
    { id: 'b', paid: 0, share: 1000, open: 0 },
    { id: 'c', paid: 0, share: 1000, open: -1000 },
  ]);
});

test('Gespeicherte Daten prüfen', () => {
  const make = (...items) => ({
    v: 2, current: 'e', groups: [{ id: 'g', name: 'Gruppe', people }],
    events: [{ id: 'e', group: 'g', name: 'Test', ended: false, items }],
  });
  const good = make(item('a', 1500, 'ab'));
  assert.deepEqual(validate(structuredClone(good)), good);
  assert.deepEqual(validate({ v: 2, current: null, groups: [], events: [] }).current, null);
  const orphan = make();
  orphan.events[0].group = 'weg';
  for (const bad of [null, {}, { v: 1, events: [] }, orphan, make(item('x', 1, 'a')), make(item('a', 1.5, 'a')), make(item('a', 1, 'aa')), make(item('a', 1, ''))]) {
    assert.throws(() => validate(bad));
  }
});

// Unabhängige Gegenprobe: alle Wege durchprobieren, den ersten Saldo auszugleichen.
function bruteForce(values) {
  const v = values.filter((x) => x !== 0);
  if (v.length === 0) return 0;
  const [first, ...rest] = v;
  let best = Infinity;
  rest.forEach((x, i) => {
    if (x * first < 0) best = Math.min(best, 1 + bruteForce(rest.with(i, x + first)));
  });
  return best;
}

test('Immer die kleinstmögliche Zahl an Zahlungen (2 bis 7 Personen)', () => {
  for (let n = 0; n < 1500; n++) {
    const size = 2 + (n % 6);
    const group = Array.from({ length: size }, (_, i) => ({ id: `p${i}`, name: `P${i}` }));
    const any = () => `p${Math.floor(Math.random() * size)}`;
    const e = { id: 'e', name: 'T', people: group, items: Array.from({ length: size + 2 }, () => item(any(), 100 * (1 + Math.floor(Math.random() * 5)), [any()])) };
    assert.equal(transfers(e).length, bruteForce([...balances(e).values()]));
  }
});

test('Knifflig: größter Schuldner an größten Gläubiger wäre hier eine Zahlung zu viel', () => {
  const group = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, name: id }));
  // Salden: a -5, b -4, c -2, d +6, e +5. {a,e} und {b,c,d} gehen jeweils in sich auf.
  const e = { people: group, items: [item('e', 500, 'a'), item('d', 400, 'b'), item('d', 200, 'c')] };
  assert.equal(transfers(e).length, 3);
});
