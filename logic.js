// Reine Rechenlogik, ohne DOM. Alle Beträge sind ganze Cent.

export const MAX_CENTS = 99_999_999;

/** "15", "15,5", "1.234,50" oder "15.50" -> Cent. Ungültig oder 0 -> null. */
export function parseCents(text) {
  let s = String(text).replace(/[\s€]/g, '');
  if (s.includes(',')) s = s.replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replaceAll('.', '');
  const m = /^(\d*)(?:\.(\d{0,2}))?$/.exec(s);
  if (!m || (!m[1] && !m[2])) return null;
  const cents = Number(m[1] || 0) * 100 + Number((m[2] || '').padEnd(2, '0'));
  return cents > 0 && cents <= MAX_CENTS ? cents : null;
}

const euro = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
export const formatCents = (cents) => euro.format(cents / 100);

/** Gleichmäßig teilen. Restcents trägt, wer bezahlt hat, sonst die Ersten der Liste. */
export function split({ cents, by, for: people }) {
  const base = Math.floor(cents / people.length);
  let rest = cents - base * people.length;
  const shares = new Map(people.map((id) => [id, base]));
  if (shares.has(by)) shares.set(by, base + rest);
  else for (const id of people.slice(0, rest)) shares.set(id, base + 1);
  return shares;
}

/** Saldo je Person: positiv = bekommt Geld, negativ = schuldet Geld. */
export function balances(event) {
  const result = new Map(event.people.map((p) => [p.id, 0]));
  for (const item of event.items) {
    result.set(item.by, result.get(item.by) + item.cents);
    for (const [id, share] of split(item)) result.set(id, result.get(id) - share);
  }
  return result;
}

/**
 * Zerlegt offene Salden in möglichst viele Gruppen, die in sich aufgehen.
 * Eine Gruppe mit k Personen braucht k - 1 Zahlungen, also gilt:
 * mehr Gruppen = weniger Zahlungen. Das Ergebnis ist beweisbar minimal.
 */
function groups(open) {
  const n = open.length;
  if (n === 0) return [];
  if (n > 16) return [open]; // Zu viele Kombinationen, dann reicht höchstens n - 1.
  const size = 1 << n;
  const sum = new Float64Array(size);
  const count = new Uint8Array(size); // meiste aufgehende Gruppen in dieser Teilmenge
  const last = new Uint8Array(size); // zuletzt hinzugefügte Person auf dem besten Weg
  for (let mask = 1; mask < size; mask++) {
    const low = 31 - Math.clz32(mask & -mask);
    sum[mask] = sum[mask & (mask - 1)] + open[low].cents;
    let best = -1;
    for (let i = 0; i < n; i++) {
      if (mask & (1 << i) && count[mask ^ (1 << i)] > best) {
        best = count[mask ^ (1 << i)];
        last[mask] = i;
      }
    }
    count[mask] = best + (sum[mask] === 0 ? 1 : 0);
  }
  const result = [];
  for (let mask = size - 1; mask; mask ^= 1 << last[mask]) {
    if (sum[mask] === 0) result.push([]);
    result.at(-1).push(open[last[mask]]);
  }
  return result;
}

/** Die kleinstmögliche Zahl an Zahlungen, die alle Salden auf 0 bringt. */
export function transfers(event) {
  const open = [...balances(event)].map(([id, cents]) => ({ id, cents })).filter((o) => o.cents !== 0);
  const result = [];
  for (const group of groups(open)) {
    for (;;) {
      const from = group.reduce((a, b) => (b.cents < a.cents ? b : a));
      const to = group.reduce((a, b) => (b.cents > a.cents ? b : a));
      if (from.cents === 0) break;
      const cents = Math.min(-from.cents, to.cents);
      result.push({ from: from.id, to: to.id, cents });
      from.cents += cents;
      to.cents -= cents;
    }
  }
  return result.sort((a, b) => b.cents - a.cents);
}

export const total = (event) =>
  event.items.reduce((sum, i) => sum + (i.settle ? 0 : i.cents), 0);

export const nameOf = (event, id) => event.people.find((p) => p.id === id).name;

const list = new Intl.ListFormat('de-DE');
export function forText(event, ids) {
  if (ids.length === event.people.length) return 'alle';
  return list.format(ids.map((id) => nameOf(event, id)));
}

/** Text für den Gruppenchat. */
export function summary(event) {
  const open = transfers(event);
  const lines = [event.name, ''];
  if (open.length === 0) lines.push('Alle sind quitt.');
  for (const t of open) {
    lines.push(`${nameOf(event, t.from)} gibt ${nameOf(event, t.to)} ${formatCents(t.cents)}`);
  }
  if (event.items.length > 0) lines.push('', 'Eingetragen:');
  for (const i of event.items) {
    const by = nameOf(event, i.by);
    lines.push(i.settle
      ? `- ${by} hat ${nameOf(event, i.for[0])} ${formatCents(i.cents)} zurückgegeben`
      : `- ${i.note || 'Ausgabe'}: ${by} zahlt ${formatCents(i.cents)} für ${forText(event, i.for)}`);
  }
  return lines.join('\n');
}

/** Prüft eine Sicherung vollständig. Gibt saubere Daten zurück oder wirft. */
export function validate(data) {
  const check = (ok) => { if (!ok) throw new Error('Keine gültige quitt-Sicherung'); };
  const str = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max;
  const unique = (ids) => new Set(ids).size === ids.length;
  check(data && data.v === 1 && Array.isArray(data.events));
  const events = data.events.map((e) => {
    check(e && str(e.id, 64) && str(e.name, 60) && Array.isArray(e.people) && Array.isArray(e.items));
    check(e.people.length >= 2 && e.people.every((p) => p && str(p.id, 64) && str(p.name, 30)));
    const ids = e.people.map((p) => p.id);
    check(unique(ids));
    const items = e.items.map((i) => {
      check(i && str(i.id, 64) && ids.includes(i.by) && Array.isArray(i.for) && i.for.length > 0);
      check(unique(i.for) && i.for.every((id) => ids.includes(id)));
      check(Number.isInteger(i.cents) && i.cents > 0 && i.cents <= MAX_CENTS && Number.isFinite(i.at));
      check(typeof i.note === 'string' && i.note.length <= 80);
      return { id: i.id, by: i.by, for: [...i.for], cents: i.cents, note: i.note, at: i.at, settle: i.settle === true };
    });
    check(unique(items.map((i) => i.id)));
    return { id: e.id, name: e.name, people: e.people.map(({ id, name }) => ({ id, name })), items };
  });
  check(unique(events.map((e) => e.id)));
  const current = events.some((e) => e.id === data.current) ? data.current : events[0]?.id ?? null;
  return { v: 1, current, events };
}
