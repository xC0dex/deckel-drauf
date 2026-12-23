import { parseCents, formatCents, split, plan, openTransfers, total, nameOf, summary, perPerson, validate } from './logic.js';
import { createStore } from './store.js';

const app = document.getElementById('app');
const sheet = document.getElementById('sheet');
const live = document.getElementById('live');

// ---------- Daten ----------

const store = createStore(() => localStorage);

/** Speichern, melden, neu zeichnen. save ist store.change oder store.replace. Mit message gibt es ein "Rückgängig". */
function apply(save, value, message) {
  const before = save(value);
  if (before) say(message, message && (() => apply(store.replace, before)));
  else say('Das ließ sich nicht speichern. Es wurde nichts geändert.');
  render();
  return before !== null;
}
/** edit bekommt eine Kopie des Zustands und ändert sie direkt. */
const commit = (edit, message) => apply(store.change, edit, message);

const find = (id, state = store.state) => state.events.find((e) => e.id === id);
const groupOf = (event) => store.state.groups.find((g) => g.id === event.group);
/** Der Anlass samt Personen seiner Gruppe. Nur zum Lesen. */
const view = (event) => ({ ...event, people: groupOf(event).people });
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');

// ---------- Bausteine ----------

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el) el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...children.flat().filter((c) => c != null && c !== false));
  return el;
}

const button = (text, onclick, className = 'text') => h('button', { type: 'button', className, onclick }, text);
const colorOf = (event, id) => `p${event.people.findIndex((p) => p.id === id) % 8}`;
const tag = (event, id) => h('span', { className: `name ${colorOf(event, id)}` }, nameOf(event, id));

function names(event, ids) {
  return ids.flatMap((id, i) => [i === 0 ? '' : i === ids.length - 1 ? ' und ' : ', ', tag(event, id)]);
}
const everyone = (event, ids) => (ids.length === event.people.length ? ['alle'] : names(event, ids));
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Rückmeldung zur letzten Aktion. Steht im Layout, verdeckt also nichts, und bleibt bis zur nächsten Eingabe. */
let notice = null;
function say(text, undo) {
  notice = text ? { text, undo } : null;
  live.textContent = text ?? '';
}
const noticeContent = () => (notice
  ? [h('p', {}, notice.text), ...(notice.undo ? [button('Rückgängig', notice.undo)] : [])] : []);
const statusLine = (text) => h('div', { className: 'status' }, text && !notice ? h('p', {}, h('b', {}, text)) : noticeContent());

/** Untere Leiste: Alles Antippbare liegt in Daumenreichweite. */
const dock = (main, ...links) => h('div', { className: 'dock' }, main, h('nav', {}, links.flat()));

/** Dialog. bar ist die untere Leiste, ohne Angabe nur "Schließen", mit null keine. */
function openSheet(title, content, bar = dock(null, closeButton('Schließen'))) {
  sheet.replaceChildren(h('header', {}, h('h1', {}, title)), h('div', { className: 'body' }, content.filter(Boolean)), bar ?? '');
  sheet.setAttribute('aria-label', title);
  if (!sheet.open) sheet.showModal();
  sheet.focus(); // Der Browser wählt sonst selbst einen Knopf aus.
  sheet.scrollTop = 0;
}
const closeButton = (text = 'Abbrechen') => button(text, () => sheet.close());

// ---------- Startseite ----------

function render() {
  if (store.state.groups.length === 0) return renderWelcome();
  const event = find(store.state.current);
  if (!event) return renderNoEvent();
  if (event.ended) renderResult(view(event));
  else renderEntry(view(event));
}

/** Wählt den Betrag aus. Das vorherige blur() holt auf iOS die Tastatur auch dann, wenn das Feld schon aktiv ist. */
function focusAmount() {
  const input = app.querySelector('.money input');
  if (!input || sheet.open) return;
  scrollTo(0, 0);
  input.blur();
  input.focus({ preventScroll: true });
}

const heading = (event) => h('header', {}, h('h1', {}, event.name), h('span', { className: 'sub' }, groupOf(event).name));

/** Offener Anlass: direkt eintragen. */
let draft = null;
function renderEntry(event) {
  if (draft?.event !== event.id) draft = { event: event.id, ...emptyDraft(event) };
  // Personen können sich inzwischen geändert haben.
  const ids = event.people.map((p) => p.id);
  if (!ids.includes(draft.by)) draft.by = null;
  draft.who = new Set(ids.filter((id) => (draft.known.has(id) ? draft.who.has(id) : true)));
  draft.known = new Set(ids);

  const n = event.items.filter((i) => !i.settle).length;
  app.replaceChildren(heading(event), form(event, draft, {
    label: 'Eintragen',
    notice: noticeContent,
    onsubmit(values) {
      const entered = draft;
      draft = null;
      const saved = commit((d) => { find(event.id, d).items.push({ id: newId(), ...values, at: Date.now(), settle: false }); },
        `${formatCents(values.cents)} eingetragen${values.note && `: ${values.note}`}`);
      if (!saved) {
        draft = entered;
        render();
      }
      scrollTo(0, 0);
    },
    links: [
      button('Anlässe', showEvents),
      button(plural(n, 'Ausgabe', 'Ausgaben'), () => showDetails(event.id)),
      h('button', { type: 'button', className: 'text', disabled: event.items.length === 0, onclick: () => commit((d) => { find(event.id, d).ended = true; }) }, 'Beenden'),
    ],
  }));
}

/** Beendeter Anlass: wer überweist wem wie viel. */
function renderResult(event) {
  const rows = plan(event);
  const quitt = rows.every((t) => t.settled);
  app.replaceChildren(
    heading(event),
    h('section', { className: 'body', 'aria-label': 'Abrechnung' },
      rows.length === 0 ? h('p', { className: 'done' }, 'Alle sind quitt.')
        : h('ul', {}, rows.map((t, i) => h('li', { className: t.settled ? 'transfer settled' : 'transfer' },
          h('p', {}, tag(event, t.from), ' überweist ', tag(event, t.to)),
          h('strong', {}, formatCents(t.cents)),
          h('button', { type: 'button', className: 'pill check', 'aria-pressed': t.settled !== null, onclick: () => settle(event, t, i) }, 'Erledigt'))))),
    dock([statusLine(rows.length > 0 && quitt ? 'Alle sind quitt.' : null), button('Weiter eintragen', () => { commit((d) => { find(event.id, d).ended = false; }); focusAmount(); }, 'primary')],
      button('Anlässe', showEvents),
      button('Details', () => showDetails(event.id)),
      button('Teilen', () => shareSummary(event))),
  );
}

function renderWelcome() {
  app.replaceChildren(
    h('section', { className: 'welcome' },
      h('h1', {}, 'Deckel drauf'),
      h('p', {}, 'Ausgaben eintragen, am Ende wissen, wer wem wie viel überweist.'),
      store.broken && h('p', {}, 'Die gespeicherten Daten waren nicht lesbar. Sichere sie als Datei und stelle dann deine letzte Sicherung wieder her.'),
      store.broken && button('Unlesbare Daten sichern', () => saveFile(store.broken, 'defekt')),
      statusLine(),
      button('Gruppe anlegen', () => showGroup(), 'primary'),
      button('Sicherung wiederherstellen', restore)),
  );
}

function renderNoEvent() {
  app.replaceChildren(
    h('section', { className: 'welcome' },
      h('h1', {}, 'Kein Anlass'),
      h('p', {}, 'Lege einen Anlass an, um Ausgaben einzutragen.'),
      statusLine(),
      button('Neuer Anlass', () => (store.state.groups.length === 1 ? showEvent(store.state.groups[0]) : showEvents()), 'primary'),
      button('Gruppen verwalten', showEvents)),
  );
}

/** Abhaken und wieder öffnen. Die Zeile bleibt dabei stehen. */
function settle(event, t, row) {
  commit((d) => {
    const target = find(event.id, d);
    if (t.settled) target.items = target.items.filter((i) => i.id !== t.settled);
    else target.items.push({ id: newId(), by: t.from, for: [t.to], cents: t.cents, note: '', at: Date.now(), settle: true });
  });
  // Das Neuzeichnen verwirft den Fokus. Wer mit Tastatur oder VoiceOver arbeitet, soll seine Stelle behalten.
  app.querySelectorAll('.check')[row]?.focus({ preventScroll: true });
}

// ---------- Ausgabe ----------

const emptyDraft = (event) => {
  const ids = event.people.map((p) => p.id);
  return { amount: '', note: '', by: null, who: new Set(ids), known: new Set(ids) };
};

/**
 * Eingabefelder für eine Ausgabe. Schreibt jede Änderung nach d.
 * notice liefert die letzte Rückmeldung. Sie geht der Vorschau vor, bis wieder etwas eingegeben wird.
 */
function form(event, d, { label, onsubmit, links, notice: news = () => [] }) {
  const amount = h('input', {
    inputMode: 'decimal', autocomplete: 'off', placeholder: '0', maxLength: 12, 'aria-label': 'Betrag in Euro', value: d.amount,
    oninput: () => { d.amount = amount.value; changed(); },
  });
  const note = h('input', {
    className: 'input', autocomplete: 'off', maxLength: 80, placeholder: 'Wofür? (optional)', 'aria-label': 'Wofür? (optional)', value: d.note, enterKeyHint: 'done',
    oninput: () => { d.note = note.value; changed(); },
    onkeydown: (e) => { if (e.key === 'Enter') note.blur(); },
  });
  const chips = (title, onTap) => h('div', { className: 'chips', role: 'group', 'aria-label': title },
    event.people.map((p) => h('button', {
      type: 'button', className: `chip ${colorOf(event, p.id)}`, 'data-id': p.id,
      onclick: () => { document.activeElement?.blur(); onTap(p.id); changed(); },
    }, p.name)));
  const byChips = chips('Wer hat bezahlt?', (id) => { d.by = id; });
  const forChips = chips('Für wen?', (id) => { if (!d.who.delete(id)) d.who.add(id); });
  const all = button('', () => {
    if (d.who.size === event.people.length) d.who.clear();
    else event.people.forEach((p) => d.who.add(p.id));
    changed();
  });
  const line = h('div', { className: 'status' });
  const save = button('', () => {
    // Ohne Betrag öffnet der große Knopf die Zifferntastatur.
    if (parseCents(d.amount) === null) amount.focus();
    else onsubmit({ by: d.by, for: selected(), cents: parseCents(d.amount), note: d.note.trim() });
  }, 'primary');
  const selected = () => event.people.map((p) => p.id).filter((id) => d.who.has(id));

  function changed() { say(null); update(); }

  function update() {
    const cents = parseCents(d.amount);
    for (const c of byChips.children) c.setAttribute('aria-pressed', c.dataset.id === d.by);
    for (const c of forChips.children) c.setAttribute('aria-pressed', d.who.has(c.dataset.id));
    all.textContent = d.who.size === event.people.length ? 'Alle abwählen' : 'Alle auswählen';
    amount.setAttribute('aria-invalid', d.amount !== '' && cents === null);

    const missing = cents === null ? (d.amount ? 'Betrag prüfen' : 'Betrag eingeben')
      : d.by === null ? 'Wer hat bezahlt?' : d.who.size === 0 ? 'Für wen?' : null;
    save.disabled = cents !== null && missing !== null;
    save.textContent = missing ?? label;

    const message = news();
    if (missing || message.length) { line.replaceChildren(...message); return; }
    const ids = selected();
    const shares = split({ cents, by: d.by, for: ids });
    const debtors = ids.filter((id) => id !== d.by);
    const each = shares.get(debtors[0]);
    const prefix = debtors.length === 1 ? '' : debtors.every((id) => shares.get(id) === each) ? 'je ' : 'je rund ';
    line.replaceChildren(h('p', {}, debtors.length === 0
      ? [tag(event, d.by), ' zahlt nur für sich.']
      : [...(debtors.length > 3 ? [`${debtors.length} Personen`] : names(event, debtors)), debtors.length === 1 ? ' schuldet ' : ' schulden ', tag(event, d.by)]),
    // Eigenes Element, damit lange Namen nie den Betrag abschneiden.
    ...(debtors.length ? [h('b', {}, prefix + formatCents(each))] : []));
  }

  update();
  return h('div', { className: 'form body' },
    h('label', { className: 'money' }, amount, h('span', {}, '€')),
    h('h2', {}, 'Wer hat bezahlt?'), byChips,
    h('div', { className: 'split' }, h('h2', {}, 'Für wen?'), all), forChips,
    note,
    dock([line, save], links));
}

function showItem(event, item) {
  const amount = (item.cents / 100).toFixed(item.cents % 100 ? 2 : 0).replace('.', ',');
  openSheet('Ausgabe ändern', [form(event, { ...emptyDraft(event), amount, note: item.note, by: item.by, who: new Set(item.for) }, {
    label: 'Änderung speichern',
    onsubmit(values) {
      sheet.close();
      commit((d) => { Object.assign(find(event.id, d).items.find((i) => i.id === item.id), values); }, 'Geändert');
    },
    links: [closeButton(), button('Löschen', () => removeItem(event, item), 'text danger')],
  })], null);
}

function showSettled(event, item) {
  openSheet('Rückzahlung', [h('p', { className: 'lead' }, tag(event, item.by), ' hat ', tag(event, item.for[0]), ` ${formatCents(item.cents)} überwiesen.`)],
    dock(null, closeButton('Schließen'), button('Löschen', () => removeItem(event, item), 'text danger')));
}

function removeItem(event, item) {
  sheet.close();
  commit((d) => {
    const target = find(event.id, d);
    target.items = target.items.filter((i) => i.id !== item.id);
  }, 'Gelöscht');
}

function showDetails(id) {
  const event = view(find(id));
  openSheet('Details', [
    h('ul', {}, perPerson(event).map((p) => h('li', { className: 'line' },
      h('span', { className: 'what' }, tag(event, p.id)),
      h('span', { className: 'amount' }, p.open === 0 ? 'quitt' : p.open > 0 ? `bekommt ${formatCents(p.open)}` : `zahlt ${formatCents(-p.open)}`),
      h('span', { className: 'sub' }, `${formatCents(p.paid)} ausgelegt, eigener Anteil ${formatCents(p.share)}`)))),
    h('div', { className: 'split' }, h('h2', {}, 'Ausgaben'), h('b', {}, formatCents(total(event)))),
    h('ul', {}, [...event.items].reverse().map((i) => h('li', {},
      h('button', { type: 'button', className: 'line', onclick: () => (i.settle ? showSettled(event, i) : showItem(event, i)) },
        h('span', { className: 'what' }, i.settle ? 'Rückzahlung' : i.note || 'Ausgabe'),
        h('span', { className: 'amount' }, formatCents(i.cents)),
        h('span', { className: 'sub' }, tag(event, i.by), i.settle ? ' an ' : ' für ', everyone(event, i.for)),
        h('span', { className: 'sub date' }, new Date(i.at).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' }))))))]);
}

// ---------- Gruppen und Anlässe ----------

function showEvents() {
  openSheet('Anlässe', [
    ...store.state.groups.map((g) => h('section', { className: 'group' },
      h('div', { className: 'split' }, h('h2', {}, g.name), button('Bearbeiten', () => showGroup(g))),
      h('p', { className: 'sub' }, names(g, g.people.map((p) => p.id))),
      h('ul', {}, store.state.events.filter((e) => e.group === g.id).reverse().map((e) => {
        const open = openTransfers(view(e)).length;
        const status = !e.ended ? plural(e.items.filter((i) => !i.settle).length, 'Ausgabe', 'Ausgaben')
          : open ? `Beendet, ${plural(open, 'Überweisung', 'Überweisungen')} offen` : 'Beendet, alle sind quitt';
        return h('li', { className: 'event' },
          h('button', { type: 'button', className: 'line', 'aria-current': e.id === store.state.current, onclick: () => { sheet.close(); commit((d) => { d.current = e.id; }); focusAmount(); } },
            h('span', { className: 'what' }, e.name), h('span', { className: 'sub' }, status)),
          button('Ändern', () => showEvent(g, e)));
      })),
      button('Neuer Anlass', () => showEvent(g), 'pill'))),
    h('section', { className: 'backup' },
      h('p', {}, 'Alles liegt nur auf diesem Gerät. Löschst du die App, sind die Daten weg.'),
      button('Sichern', backup), button('Wiederherstellen', restore),
      store.rescued() && button('Unlesbare Daten sichern', () => saveFile(store.rescued(), 'defekt')))],
  dock(null, closeButton('Schließen'), button('Neue Gruppe', () => showGroup())));
}

const field = (label, props) => {
  const input = h('input', { className: 'input', autocomplete: 'off', maxLength: 60, ...props });
  return { input, el: h('label', { className: 'field' }, h('span', {}, label), input) };
};

function addEvent(d, group, name) {
  const event = { id: newId(), group, name, ended: false, items: [] };
  d.events.push(event);
  d.current = event.id;
}

function dropEvents(d, gone) {
  d.events = d.events.filter((e) => !gone(e));
  if (!find(d.current, d)) d.current = d.events.at(-1)?.id ?? null;
}

function showEvent(group, event) {
  const name = field('Wie heißt der Anlass?', { value: event?.name ?? '', placeholder: 'Silvester, Skiurlaub …', oninput: update });
  const save = button(event ? 'Änderung speichern' : 'Anlass anlegen', () => {
    const value = name.input.value.trim();
    sheet.close();
    commit((d) => { if (event) find(event.id, d).name = value; else addEvent(d, group.id, value); });
    if (!event) focusAmount();
  }, 'primary');
  function update() { save.disabled = !name.input.value.trim(); }

  openSheet(event ? 'Anlass ändern' : `Neuer Anlass für ${group.name}`, [name.el], dock(save, closeButton(),
    event && button('Löschen', () => {
      sheet.close();
      commit((d) => dropEvents(d, (e) => e.id === event.id), `„${event.name}“ gelöscht`);
    }, 'text danger')));
  update();
  if (!event) name.input.focus();
}

function showGroup(group) {
  const events = store.state.events.filter((e) => e.group === group?.id);
  const used = new Set(events.flatMap((e) => e.items).flatMap((i) => [i.by, ...i.for]));
  const name = field('Name der Gruppe', { value: group?.name ?? '', placeholder: 'Freunde, WG …', oninput: update });
  const first = field('Erster Anlass', { placeholder: 'Silvester, Skiurlaub …', oninput: update });
  const list = h('div', {});
  const inputs = () => [...list.querySelectorAll('input')];

  function addPerson(person) {
    const input = h('input', { className: 'input', value: person?.name ?? '', maxLength: 30, autocomplete: 'off', placeholder: 'Name', 'aria-label': 'Name', oninput: update });
    if (person) input.dataset.id = person.id;
    const line = h('div', { className: 'person' }, input,
      !used.has(person?.id) && button('Entfernen', () => { line.remove(); update(); }));
    list.append(line);
    return input;
  }
  if (group) group.people.forEach(addPerson);
  else for (let i = 0; i < 3; i++) addPerson();

  const save = button('', () => {
    const people = inputs().filter((i) => i.value.trim()).map((i) => ({ id: i.dataset.id ?? newId(), name: i.value.trim() }));
    const values = { name: name.input.value.trim(), people };
    sheet.close();
    commit((d) => {
      if (group) return void Object.assign(d.groups.find((g) => g.id === group.id), values);
      const created = { id: newId(), ...values };
      d.groups.push(created);
      addEvent(d, created.id, first.input.value.trim());
    }, group && 'Geändert');
    if (!group) focusAmount();
    navigator.storage?.persist?.().catch(() => {});
  }, 'primary');

  function update() {
    const filled = inputs().map((i) => i.value.trim().toLowerCase()).filter(Boolean);
    const missing = !name.input.value.trim() ? 'Name der Gruppe fehlt'
      : inputs().some((i) => used.has(i.dataset.id) && !i.value.trim()) ? 'Ein Name fehlt'
        : filled.length < 2 ? 'Mindestens zwei Personen'
          : new Set(filled).size < filled.length ? 'Ein Name ist doppelt'
            : !group && !first.input.value.trim() ? 'Erster Anlass fehlt' : null;
    save.disabled = missing !== null;
    save.textContent = missing ?? (group ? 'Änderung speichern' : 'Gruppe anlegen');
  }

  openSheet(group ? 'Gruppe bearbeiten' : 'Neue Gruppe', [name.el,
    h('h2', {}, 'Wer gehört dazu?'), list,
    button('Person hinzufügen', () => { addPerson().focus(); update(); }),
    group && used.size > 0 && h('p', { className: 'sub' }, 'Wer schon in einer Ausgabe steht, lässt sich nicht entfernen.'),
    !group && first.el,
  ], dock(save, closeButton(),
    group && button('Löschen', () => {
      if (events.length && !confirm(`„${group.name}“ mit ${plural(events.length, 'Anlass', 'Anlässen')} löschen?`)) return;
      sheet.close();
      commit((d) => {
        d.groups = d.groups.filter((g) => g.id !== group.id);
        dropEvents(d, (e) => e.group === group.id);
      }, `„${group.name}“ gelöscht`);
    }, 'text danger')));
  update();
}

// ---------- Teilen und Sichern ----------

async function shareSummary(event) {
  const text = summary(event);
  try {
    if (navigator.share) await navigator.share({ text });
    else {
      await navigator.clipboard.writeText(text);
      say('Text kopiert');
    }
  } catch (e) {
    if (e.name === 'AbortError') return;
    say('Teilen hat nicht geklappt. Versuche es noch einmal.');
  }
  render();
}

const backup = () => saveFile(JSON.stringify(store.state, null, 2), 'sicherung');

async function saveFile(text, kind) {
  const file = new File([text], `deckel-drauf-${kind}-${new Date().toLocaleDateString('sv')}.json`, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  const a = h('a', { href: URL.createObjectURL(file), download: file.name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

function restore() {
  const input = h('input', { type: 'file', accept: '.json,application/json' });
  input.onchange = async () => {
    let data;
    try {
      data = validate(JSON.parse(await input.files[0].text()));
    } catch {
      sheet.close();
      say('Das ist keine Sicherung von Deckel drauf. Es wurde nichts geändert.');
      render();
      return;
    }
    if (store.state.groups.length && !confirm(`Alles auf diesem Gerät durch die Sicherung mit ${plural(data.events.length, 'Anlass', 'Anlässen')} ersetzen?`)) return;
    sheet.close();
    draft = null;
    apply(store.replace, data, 'Wiederhergestellt');
  };
  input.click();
}

// Rahmen um das aktive Element nur für alle, die mit der Tastatur navigieren.
addEventListener('keydown', (e) => { if (e.key === 'Tab') document.documentElement.classList.add('keys'); });
addEventListener('pointerdown', () => document.documentElement.classList.remove('keys'));

// Beim Zurückkehren zur App ist der Betrag wieder ausgewählt, solange nichts angefangen ist.
document.addEventListener('visibilitychange', () => { if (!document.hidden && !draft?.amount && !draft?.note) focusAmount(); });

if (!store.load()) say('Der Browser erlaubt hier kein Speichern. Öffne Deckel drauf vom Home-Bildschirm.');
render();
focusAmount();

// Beim Entwickeln würde der Offline-Cache Änderungen verdecken. Lokal deshalb nur mit ?sw.
const local = ['localhost', '127.0.0.1'].includes(location.hostname) && !location.search.includes('sw');
if (local) navigator.serviceWorker?.getRegistrations().then((all) => all.forEach((one) => one.unregister()));
else navigator.serviceWorker?.register('sw.js').catch(() => {});
