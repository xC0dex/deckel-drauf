import { parseCents, formatCents, split, transfers, total, nameOf, summary, perPerson, validate } from './logic.js';

const KEY = 'quitt.v2';
const app = document.getElementById('app');
const sheet = document.getElementById('sheet');
const toastEl = document.getElementById('toast');

// ---------- Daten ----------

let state = { v: 2, current: null, groups: [], events: [] };
let broken = false;

function load() {
  const raw = localStorage.getItem(KEY);
  if (raw === null) return;
  try {
    state = validate(JSON.parse(raw));
  } catch {
    // Nie stillschweigend überschreiben: Original beiseitelegen.
    localStorage.setItem(`${KEY}.defekt.${Date.now()}`, raw);
    broken = true;
  }
}

/** Ändern, speichern, neu zeichnen. Der Hinweis bietet auf Wunsch "Rückgängig". */
function commit(change, message) {
  const before = JSON.stringify(state);
  change();
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    state = JSON.parse(before);
    render();
    toast('Nicht gespeichert: Der Speicher ist voll oder gesperrt.');
    return;
  }
  render();
  if (message) toast(message, () => commit(() => { state = JSON.parse(before); }));
}

const groupOf = (event) => state.groups.find((g) => g.id === event.group);
/** Der gewählte Anlass samt Personen seiner Gruppe. Nur zum Lesen, geändert wird über find(). */
const view = (event) => ({ ...event, people: groupOf(event).people });
const find = (id) => state.events.find((e) => e.id === id);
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

let toastTimer;
function toast(text, undo) {
  clearTimeout(toastTimer);
  const hide = () => { toastEl.className = ''; toastEl.replaceChildren(); };
  toastEl.replaceChildren(h('span', {}, text), ...(undo ? [button('Rückgängig', () => { hide(); undo(); })] : []));
  toastEl.className = 'on';
  toastTimer = setTimeout(hide, 6000);
}

function openSheet(title, ...content) {
  sheet.replaceChildren(
    h('header', {}, h('h2', {}, title), button('Schließen', () => sheet.close())),
    ...content.flat().filter(Boolean),
  );
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}

// ---------- Startseite ----------

function render() {
  if (state.groups.length === 0) return renderWelcome();
  const event = find(state.current);
  if (!event) return renderNoEvent();
  if (event.ended) renderResult(view(event));
  else renderEntry(view(event));
}

function topbar(event, action) {
  return h('header', {},
    h('button', { type: 'button', className: 'title', onclick: showEvents, 'aria-label': `${event.name}, Anlass wechseln` },
      h('h1', {}, event.name), h('span', {}, groupOf(event).name)),
    action);
}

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
  app.replaceChildren(
    topbar(event, event.items.length > 0 && button('Beenden', () => commit(() => { find(event.id).ended = true; }), 'pill')),
    form(event, draft, 'Eintragen', (values) => {
      draft = null;
      commit(() => find(event.id).items.push({ id: newId(), ...values, at: Date.now(), settle: false }), 'Eingetragen');
      scrollTo(0, 0);
    }),
    event.items.length > 0 && button(`${plural(n, 'Ausgabe', 'Ausgaben')}, ${formatCents(total(event))}`, () => showDetails(event.id), 'more'),
  );
}

/** Beendeter Anlass: wer überweist wem wie viel. */
function renderResult(event) {
  const open = transfers(event);
  app.replaceChildren(
    topbar(event, button('Weiter eintragen', () => commit(() => { find(event.id).ended = false; }), 'pill')),
    h('section', { className: 'result', 'aria-label': 'Abrechnung' },
      open.length === 0 ? h('p', { className: 'done' }, 'Alle sind quitt.')
        : h('ul', {}, open.map((t) => h('li', { className: 'transfer' },
          h('p', {}, tag(event, t.from), ' überweist ', tag(event, t.to)),
          h('strong', {}, formatCents(t.cents)),
          button('Erledigt', () => settle(event, t), 'pill'))))),
    button('In die Gruppe teilen', () => shareSummary(event), 'primary'),
    h('div', { className: 'links' },
      button('Details', () => showDetails(event.id)),
      button('Neuer Anlass', () => showEvent(groupOf(event)))),
  );
}

function renderWelcome() {
  app.replaceChildren(
    h('section', { className: 'welcome' },
      h('h1', {}, 'quitt'),
      h('p', {}, 'Ausgaben eintragen, am Ende wissen, wer wem wie viel überweist.'),
      broken && h('p', {}, 'Die gespeicherten Daten waren nicht lesbar. Eine Kopie liegt noch auf diesem Gerät. Stelle am besten deine letzte Sicherung wieder her.'),
      button('Gruppe anlegen', () => showGroup(), 'primary'),
      button('Sicherung wiederherstellen', restore)),
  );
}

function renderNoEvent() {
  app.replaceChildren(
    h('section', { className: 'welcome' },
      h('h1', {}, 'Kein Anlass'),
      h('p', {}, 'Lege einen Anlass an, um Ausgaben einzutragen.'),
      button('Neuer Anlass', () => (state.groups.length === 1 ? showEvent(state.groups[0]) : showEvents()), 'primary'),
      button('Gruppen verwalten', showEvents)),
  );
}

function settle(event, t) {
  commit(() => find(event.id).items.push({ id: newId(), by: t.from, for: [t.to], cents: t.cents, note: '', at: Date.now(), settle: true }),
    `${nameOf(event, t.from)} an ${nameOf(event, t.to)}: erledigt`);
}

// ---------- Ausgabe ----------

const emptyDraft = (event) => {
  const ids = event.people.map((p) => p.id);
  return { amount: '', note: '', by: null, who: new Set(ids), known: new Set(ids) };
};

/** Eingabefelder für eine Ausgabe. Schreibt jede Änderung nach d. */
function form(event, d, label, onsubmit) {
  const amount = h('input', {
    inputMode: 'decimal', autocomplete: 'off', placeholder: '0', maxLength: 12, 'aria-label': 'Betrag in Euro', value: d.amount,
    oninput: () => { d.amount = amount.value; update(); },
  });
  const note = h('input', {
    className: 'input', autocomplete: 'off', maxLength: 80, placeholder: 'Wofür? (optional)', 'aria-label': 'Wofür? (optional)', value: d.note, enterKeyHint: 'done',
    oninput: () => { d.note = note.value; },
    onkeydown: (e) => { if (e.key === 'Enter') note.blur(); },
  });
  const chips = (title, onTap) => h('div', { className: 'chips', role: 'group', 'aria-label': title },
    event.people.map((p) => h('button', {
      type: 'button', className: `chip ${colorOf(event, p.id)}`, 'data-id': p.id,
      onclick: () => { document.activeElement?.blur(); onTap(p.id); update(); },
    }, p.name)));
  const byChips = chips('Wer hat bezahlt?', (id) => { d.by = id; });
  const forChips = chips('Für wen?', (id) => { if (!d.who.delete(id)) d.who.add(id); });
  const all = button('', () => {
    if (d.who.size === event.people.length) d.who.clear();
    else event.people.forEach((p) => d.who.add(p.id));
    update();
  });
  const sentence = h('p', { className: 'sentence', 'aria-live': 'polite' });
  const save = button('', () => onsubmit({ by: d.by, for: selected(), cents: parseCents(d.amount), note: d.note.trim() }), 'primary');
  const selected = () => event.people.map((p) => p.id).filter((id) => d.who.has(id));

  function update() {
    const cents = parseCents(d.amount);
    for (const c of byChips.children) c.setAttribute('aria-pressed', c.dataset.id === d.by);
    for (const c of forChips.children) c.setAttribute('aria-pressed', d.who.has(c.dataset.id));
    all.textContent = d.who.size === event.people.length ? 'Alle abwählen' : 'Alle auswählen';
    amount.setAttribute('aria-invalid', d.amount !== '' && cents === null);

    const missing = cents === null ? (d.amount ? 'Betrag prüfen' : 'Betrag eingeben')
      : d.by === null ? 'Wer hat bezahlt?' : d.who.size === 0 ? 'Für wen?' : null;
    save.disabled = missing !== null;
    save.textContent = missing ?? label;

    if (missing) { sentence.replaceChildren(); return; }
    const ids = selected();
    const shares = split({ cents, by: d.by, for: ids });
    const debtors = ids.filter((id) => id !== d.by);
    const each = shares.get(debtors[0]);
    const joiner = debtors.length === 1 ? ' ' : debtors.every((id) => shares.get(id) === each) ? ' je ' : ' je rund ';
    sentence.replaceChildren(...(debtors.length === 0
      ? [tag(event, d.by), ' zahlt nur für sich.']
      : [...names(event, debtors), debtors.length === 1 ? ' schuldet ' : ' schulden ', tag(event, d.by), joiner, h('b', {}, formatCents(each))]));
  }

  update();
  return h('div', { className: 'form' },
    h('label', { className: 'money' }, amount, h('span', {}, '€')),
    h('h2', {}, 'Wer hat bezahlt?'), byChips,
    h('div', { className: 'split' }, h('h2', {}, 'Für wen?'), all), forChips,
    note,
    h('div', { className: 'dock' }, sentence, save));
}

function showItem(event, item) {
  const amount = (item.cents / 100).toFixed(item.cents % 100 ? 2 : 0).replace('.', ',');
  openSheet('Ausgabe ändern',
    form(event, { ...emptyDraft(event), amount, note: item.note, by: item.by, who: new Set(item.for) }, 'Änderung speichern', (values) => {
      sheet.close();
      commit(() => Object.assign(find(event.id).items.find((i) => i.id === item.id), values), 'Geändert');
    }),
    button('Ausgabe löschen', () => removeItem(event, item), 'danger'));
}

function showSettled(event, item) {
  openSheet('Rückzahlung',
    h('p', { className: 'lead' }, tag(event, item.by), ' hat ', tag(event, item.for[0]), ` ${formatCents(item.cents)} überwiesen.`),
    button('Rückzahlung löschen', () => removeItem(event, item), 'danger'));
}

function removeItem(event, item) {
  sheet.close();
  commit(() => {
    const target = find(event.id);
    target.items = target.items.filter((i) => i.id !== item.id);
  }, 'Gelöscht');
}

function showDetails(id) {
  const event = view(find(id));
  openSheet('Details',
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
        h('span', { className: 'sub date' }, new Date(i.at).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })))))));
}

// ---------- Gruppen und Anlässe ----------

function showEvents() {
  openSheet('Anlässe',
    state.groups.map((g) => h('section', { className: 'group' },
      h('div', { className: 'split' }, h('h2', {}, g.name), button('Bearbeiten', () => showGroup(g))),
      h('p', { className: 'sub' }, names(g, g.people.map((p) => p.id))),
      h('ul', {}, state.events.filter((e) => e.group === g.id).reverse().map((e) => {
        const open = transfers(view(e)).length;
        const status = !e.ended ? plural(e.items.filter((i) => !i.settle).length, 'Ausgabe', 'Ausgaben')
          : open ? `Beendet, ${plural(open, 'Überweisung', 'Überweisungen')} offen` : 'Beendet, alle sind quitt';
        return h('li', { className: 'event' },
          h('button', { type: 'button', className: 'line', 'aria-current': e.id === state.current, onclick: () => { sheet.close(); commit(() => { state.current = e.id; }); } },
            h('span', { className: 'what' }, e.name), h('span', { className: 'sub' }, status)),
          button('Ändern', () => showEvent(g, e)));
      })),
      button('Neuer Anlass', () => showEvent(g), 'pill'))),
    button('Neue Gruppe', () => showGroup(), 'primary'),
    h('section', { className: 'backup' },
      h('p', {}, 'Alles liegt nur auf diesem Gerät. Löschst du die App, sind die Daten weg.'),
      button('Sichern', backup), button('Wiederherstellen', restore)));
}

const field = (label, props) => {
  const input = h('input', { className: 'input', autocomplete: 'off', maxLength: 60, ...props });
  return { input, el: h('label', { className: 'field' }, h('span', {}, label), input) };
};

function addEvent(group, name) {
  const event = { id: newId(), group, name, ended: false, items: [] };
  state.events.push(event);
  state.current = event.id;
}

function dropEvents(gone) {
  state.events = state.events.filter((e) => !gone(e));
  if (!find(state.current)) state.current = state.events.at(-1)?.id ?? null;
}

function showEvent(group, event) {
  const name = field('Wie heißt der Anlass?', { value: event?.name ?? '', placeholder: 'Silvester, Skiurlaub …', oninput: update });
  const save = button(event ? 'Änderung speichern' : 'Anlass anlegen', () => {
    const value = name.input.value.trim();
    sheet.close();
    commit(() => { if (event) find(event.id).name = value; else addEvent(group.id, value); });
  }, 'primary');
  function update() { save.disabled = !name.input.value.trim(); }

  openSheet(event ? 'Anlass ändern' : `Neuer Anlass für ${group.name}`, name.el, save,
    event && button('Anlass löschen', () => {
      sheet.close();
      commit(() => dropEvents((e) => e.id === event.id), `„${event.name}“ gelöscht`);
    }, 'danger'));
  update();
  if (!event) name.input.focus();
}

function showGroup(group) {
  const events = state.events.filter((e) => e.group === group?.id);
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
    commit(() => {
      if (group) return void Object.assign(state.groups.find((g) => g.id === group.id), values);
      const created = { id: newId(), ...values };
      state.groups.push(created);
      addEvent(created.id, first.input.value.trim());
    }, group && 'Geändert');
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

  openSheet(group ? 'Gruppe bearbeiten' : 'Neue Gruppe', name.el,
    h('h2', {}, 'Wer gehört dazu?'), list,
    button('Person hinzufügen', () => { addPerson().focus(); update(); }),
    group && used.size > 0 && h('p', { className: 'sub' }, 'Wer schon in einer Ausgabe steht, lässt sich nicht entfernen.'),
    !group && first.el, save,
    group && button('Gruppe löschen', () => {
      if (events.length && !confirm(`„${group.name}“ mit ${plural(events.length, 'Anlass', 'Anlässen')} löschen?`)) return;
      sheet.close();
      commit(() => {
        state.groups = state.groups.filter((g) => g.id !== group.id);
        dropEvents((e) => e.group === group.id);
      }, `„${group.name}“ gelöscht`);
    }, 'danger'));
  update();
}

// ---------- Teilen und Sichern ----------

async function shareSummary(event) {
  const text = summary(event);
  try {
    if (navigator.share) await navigator.share({ text });
    else {
      await navigator.clipboard.writeText(text);
      toast('Text kopiert');
    }
  } catch (e) {
    if (e.name !== 'AbortError') toast('Teilen hat nicht geklappt. Versuche es noch einmal.');
  }
}

async function backup() {
  const file = new File([JSON.stringify(state, null, 2)], `quitt-${new Date().toLocaleDateString('sv')}.json`, { type: 'application/json' });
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
      toast('Das ist keine quitt-Sicherung. Es wurde nichts geändert.');
      return;
    }
    if (state.groups.length && !confirm(`Alles auf diesem Gerät durch die Sicherung mit ${plural(data.events.length, 'Anlass', 'Anlässen')} ersetzen?`)) return;
    sheet.close();
    draft = null;
    commit(() => { state = data; }, 'Wiederhergestellt');
  };
  input.click();
}

load();
render();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
