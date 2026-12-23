import { parseCents, formatCents, split, transfers, total, nameOf, summary, validate } from './logic.js';

const KEY = 'quitt.v1';
const app = document.getElementById('app');
const sheet = document.getElementById('sheet');
const toastEl = document.getElementById('toast');

// ---------- Daten ----------

let state = { v: 1, current: null, events: [] };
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

const current = () => state.events.find((e) => e.id === state.current);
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
const tag = (event, id) => h('span', { className: `tag ${colorOf(event, id)}` }, nameOf(event, id));

function tags(event, ids) {
  if (ids.length === event.people.length) return ['alle'];
  return ids.flatMap((id, i) => {
    const sep = i === 0 ? '' : i === ids.length - 1 ? ' und ' : ', ';
    return [sep, tag(event, id)];
  });
}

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
    ...content.filter(Boolean),
  );
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}

// ---------- Startseite ----------

function render() {
  const event = current();
  if (!event) return renderWelcome();
  const open = transfers(event);
  app.replaceChildren(
    h('header', {},
      h('h1', {}, h('button', { type: 'button', className: 'title', onclick: showEvents, 'aria-label': `${event.name}, Anlass wechseln` }, event.name)),
      event.items.length > 0 && button('Teilen', shareSummary)),
    h('section', { className: 'debts', 'aria-label': 'Wer gibt wem' },
      event.items.length === 0 ? h('p', { className: 'big' }, 'Noch nichts eingetragen.')
        : open.length === 0 ? h('p', { className: 'big' }, 'Alle sind quitt.')
          : open.map((t) => h('div', { className: 'debt' },
            h('p', { className: 'big' }, tag(event, t.from), ' gibt ', tag(event, t.to), ' ', h('b', {}, formatCents(t.cents))),
            button('Erledigt', () => settle(event, t), 'small')))),
    event.items.length > 0 && h('section', {},
      h('h2', { className: 'sum' }, h('span', {}, 'Ausgaben'), h('span', {}, formatCents(total(event)))),
      h('ul', {}, [...event.items].reverse().map((i) => h('li', {}, row(event, i))))),
    h('div', { className: 'dock' }, button('Ausgabe eintragen', () => showItem(event), 'primary')),
  );
}

function row(event, item) {
  const date = new Date(item.at).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
  return h('button', { type: 'button', className: 'row', onclick: () => (item.settle ? showSettled(event, item) : showItem(event, item)) },
    h('span', { className: 'what' }, item.settle ? 'Zurückgegeben' : item.note || 'Ausgabe'),
    h('span', { className: 'amount' }, formatCents(item.cents)),
    h('span', { className: 'who' }, tag(event, item.by), item.settle ? ' an ' : ' für ', tags(event, item.for)),
    h('span', { className: 'date' }, date));
}

function renderWelcome() {
  app.replaceChildren(
    h('section', { className: 'welcome' },
      h('h1', {}, 'quitt'),
      h('p', { className: 'big' }, 'Wer zahlt was für wen? Eintragen, teilen, quitt sein.'),
      broken && h('p', {}, 'Die gespeicherten Daten waren nicht lesbar. Eine Kopie liegt noch auf diesem Gerät. Stelle am besten deine letzte Sicherung wieder her.'),
      button('Ersten Anlass anlegen', () => showEvent(), 'primary'),
      button('Sicherung wiederherstellen', restore)),
  );
}

function settle(event, t) {
  commit(() => event.items.push({ id: newId(), by: t.from, for: [t.to], cents: t.cents, note: '', at: Date.now(), settle: true }),
    `${nameOf(event, t.from)} hat ${formatCents(t.cents)} zurückgegeben.`);
}

function remove(event, item) {
  sheet.close();
  commit(() => { event.items = event.items.filter((i) => i.id !== item.id); }, 'Gelöscht.');
}

function showSettled(event, item) {
  openSheet('Rückzahlung',
    h('p', { className: 'big' }, tag(event, item.by), ' hat ', tag(event, item.for[0]), ` ${formatCents(item.cents)} zurückgegeben.`),
    button('Rückzahlung löschen', () => remove(event, item), 'danger'));
}

// ---------- Ausgabe eintragen ----------

function showItem(event, item) {
  let by = item?.by ?? null;
  const who = new Set(item?.for ?? event.people.map((p) => p.id));

  const amount = h('input', {
    id: 'amount', inputMode: 'decimal', autocomplete: 'off', placeholder: '0', maxLength: 12, 'aria-label': 'Betrag in Euro',
    value: item ? (item.cents / 100).toFixed(item.cents % 100 ? 2 : 0).replace('.', ',') : '', oninput: update,
  });
  const note = h('input', {
    id: 'note', autocomplete: 'off', maxLength: 80, placeholder: 'Essen, Einkauf, Tanken …', value: item?.note ?? '', enterKeyHint: 'done',
    onkeydown: (e) => { if (e.key === 'Enter') note.blur(); },
  });
  const chips = (label, onTap) => h('div', { className: 'chips', role: 'group', 'aria-label': label },
    event.people.map((p) => h('button', {
      type: 'button', className: `chip ${colorOf(event, p.id)}`, 'data-id': p.id,
      onclick: () => { document.activeElement?.blur(); onTap(p.id); update(); },
    }, p.name)));

  const byChips = chips('Wer hat bezahlt?', (id) => { by = id; });
  const forChips = chips('Für wen?', (id) => { if (!who.delete(id)) who.add(id); });
  const all = button('', () => {
    if (who.size === event.people.length) who.clear();
    else event.people.forEach((p) => who.add(p.id));
    update();
  });
  const sentence = h('p', { className: 'sentence', 'aria-live': 'polite' });
  const save = button('', submit, 'primary');

  const selected = () => event.people.map((p) => p.id).filter((id) => who.has(id));

  function update() {
    const cents = parseCents(amount.value);
    for (const c of byChips.children) c.setAttribute('aria-pressed', c.dataset.id === by);
    for (const c of forChips.children) c.setAttribute('aria-pressed', who.has(c.dataset.id));
    all.textContent = who.size === event.people.length ? 'Keiner' : 'Alle';
    amount.setAttribute('aria-invalid', amount.value !== '' && cents === null);

    const missing = cents === null ? (amount.value ? 'Betrag prüfen' : 'Betrag fehlt')
      : by === null ? 'Wer hat bezahlt?' : who.size === 0 ? 'Für wen?' : null;
    save.disabled = missing !== null;
    save.textContent = missing ?? (item ? 'Änderung speichern' : 'Eintragen');

    if (missing) { sentence.replaceChildren(); return; }
    const ids = selected();
    const shares = split({ cents, by, for: ids });
    const debtors = ids.filter((id) => id !== by);
    const each = shares.get(debtors[0]);
    sentence.replaceChildren(...(debtors.length === 0
      ? [tag(event, by), ' zahlt nur für sich. Niemand schuldet etwas.']
      : [...tags({ ...event, people: [...event.people, {}] }, debtors), debtors.length === 1 ? ' schuldet ' : ' schulden ', tag(event, by),
        debtors.length === 1 ? ' ' : debtors.every((id) => shares.get(id) === each) ? ' je ' : ' je rund ', h('b', {}, formatCents(each)), '.']));
  }

  function submit() {
    const values = { by, for: selected(), cents: parseCents(amount.value), note: note.value.trim() };
    sheet.close();
    if (item) commit(() => Object.assign(item, values), 'Geändert.');
    else commit(() => event.items.push({ id: newId(), ...values, at: Date.now(), settle: false }), 'Eingetragen.');
  }

  openSheet(item ? 'Ausgabe ändern' : 'Neue Ausgabe',
    h('label', { className: 'money' }, amount, h('span', {}, '€')),
    h('h3', {}, 'Wer hat bezahlt?'), byChips,
    h('div', { className: 'split' }, h('h3', {}, 'Für wen?'), all), forChips,
    h('label', { className: 'field' }, h('span', {}, 'Wofür? (optional)'), note),
    sentence, save,
    item && button('Ausgabe löschen', () => remove(event, item), 'danger'));
  update();
  if (!item) amount.focus();
}

// ---------- Anlässe ----------

function showEvents() {
  openSheet('Anlässe',
    h('ul', {}, [...state.events].reverse().map((e) => {
      const open = transfers(e).reduce((sum, t) => sum + t.cents, 0);
      return h('li', { className: 'event' },
        h('button', { type: 'button', className: 'row', 'aria-current': e.id === state.current, onclick: () => { sheet.close(); commit(() => { state.current = e.id; }); } },
          h('span', { className: 'what' }, e.name),
          h('span', { className: 'who' }, open ? `${formatCents(open)} offen` : e.items.length ? 'Alle sind quitt' : 'Noch leer')),
        button('Bearbeiten', () => showEvent(e)));
    })),
    button('Neuer Anlass', () => showEvent(), 'primary'),
    h('section', { className: 'backup' },
      h('p', {}, 'Alles liegt nur auf diesem iPhone. Löschst du die App, sind die Daten weg. Sichere ab und zu.'),
      button('Sichern', backup), button('Wiederherstellen', restore)));
}

function showEvent(event) {
  const used = new Set(event?.items.flatMap((i) => [i.by, ...i.for]));
  const name = h('input', { value: event?.name ?? '', maxLength: 60, autocomplete: 'off', placeholder: 'Silvester, Skiurlaub …', oninput: update });
  const list = h('div', { className: 'people' });
  const addPerson = (person, isNew) => {
    const input = h('input', { value: person?.name ?? '', maxLength: 30, autocomplete: 'off', placeholder: 'Name', 'aria-label': 'Name', oninput: update });
    if (person && !isNew) input.dataset.id = person.id;
    const line = h('div', { className: 'person' }, input,
      !used.has(input.dataset.id) && button('Entfernen', () => { line.remove(); update(); }));
    list.append(line);
    return input;
  };
  const template = event ?? current();
  if (template) template.people.forEach((p) => addPerson(p, !event));
  else for (let i = 0; i < 4; i++) addPerson();

  const save = button('', submit, 'primary');
  const inputs = () => [...list.querySelectorAll('input')];

  function update() {
    const names = inputs().map((i) => i.value.trim()).filter(Boolean);
    const missing = !name.value.trim() ? 'Name des Anlasses fehlt'
      : inputs().some((i) => used.has(i.dataset.id) && !i.value.trim()) ? 'Ein Name fehlt'
        : names.length < 2 ? 'Mindestens zwei Personen'
          : new Set(names.map((n) => n.toLowerCase())).size < names.length ? 'Ein Name ist doppelt' : null;
    save.disabled = missing !== null;
    save.textContent = missing ?? (event ? 'Änderung speichern' : 'Anlass anlegen');
  }

  function submit() {
    const people = inputs().filter((i) => i.value.trim()).map((i) => ({ id: i.dataset.id ?? newId(), name: i.value.trim() }));
    sheet.close();
    commit(() => {
      if (event) Object.assign(event, { name: name.value.trim(), people });
      else {
        const created = { id: newId(), name: name.value.trim(), people, items: [] };
        state.events.push(created);
        state.current = created.id;
      }
    }, event && 'Geändert.');
    navigator.storage?.persist?.().catch(() => {});
  }

  openSheet(event ? 'Anlass bearbeiten' : 'Neuer Anlass',
    h('label', { className: 'field' }, h('span', {}, 'Wie heißt der Anlass?'), name),
    h('h3', {}, 'Wer ist dabei?'), list,
    button('Person hinzufügen', () => { addPerson().focus(); update(); }),
    save,
    event && button('Anlass löschen', () => {
      sheet.close();
      commit(() => {
        state.events = state.events.filter((e) => e.id !== event.id);
        if (state.current === event.id) state.current = state.events.at(-1)?.id ?? null;
      }, `„${event.name}“ gelöscht.`);
    }, 'danger'));
  update();
}

// ---------- Teilen und Sichern ----------

async function shareSummary() {
  const text = summary(current());
  try {
    if (navigator.share) await navigator.share({ text });
    else {
      await navigator.clipboard.writeText(text);
      toast('Text kopiert.');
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
    const n = data.events.length;
    if (state.events.length && !confirm(`Alles auf diesem Gerät durch die Sicherung mit ${n} ${n === 1 ? 'Anlass' : 'Anlässen'} ersetzen?`)) return;
    sheet.close();
    commit(() => { state = data; }, 'Wiederhergestellt.');
  };
  input.click();
}

load();
render();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
