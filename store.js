// Zustand und Speichern, ohne DOM. Hier liegt die einzige Kopie der Daten.
import { validate } from './logic.js';

const KEY = 'quitt.v2'; // Alter Name der App. Nicht ändern, sonst fehlen vorhandene Daten.
const COPY = `${KEY}.defekt`;

/** storage ist eine Funktion, weil schon der Zugriff auf localStorage scheitern kann. */
export function createStore(storage) {
  let state = { v: 2, current: null, groups: [], events: [] };
  let broken = null;

  /** Prüfen, speichern und erst dann übernehmen. Gibt den Stand davor zurück oder null, wenn nichts gespeichert wurde. */
  function replace(next) {
    try {
      const valid = validate(next);
      storage().setItem(KEY, JSON.stringify(valid));
      const before = state;
      state = valid;
      return before;
    } catch (e) {
      console.error(e);
      return null;
    }
  }

  return {
    /** Nur lesen. Ändern geht über change() oder replace(). */
    get state() { return state; },
    /** Der Originaltext, falls die Daten beim Laden unlesbar waren. */
    get broken() { return broken; },
    replace,

    /** Bearbeitet eine Kopie, damit ein Fehler nie einen halb geänderten Stand hinterlässt. */
    change(edit) {
      const next = structuredClone(state);
      edit(next);
      return replace(next);
    },

    /** false, wenn der Browser keinen Speicher erlaubt. */
    load() {
      let raw;
      try { raw = storage().getItem(KEY); } catch { return false; }
      if (raw === null) return true;
      try {
        state = validate(JSON.parse(raw));
      } catch {
        broken = raw;
        // Kopie behalten, bevor neue Einträge das Original überschreiben.
        try { storage().setItem(COPY, raw); } catch { /* Das Original liegt noch unter KEY. */ }
      }
      return true;
    },

    /** Kopie früher unlesbarer Daten, falls es eine gibt. */
    rescued() {
      try { return storage().getItem(COPY); } catch { return null; }
    },
  };
}
