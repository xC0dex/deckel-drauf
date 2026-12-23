# Deckel drauf

Anschreiben, abrechnen, Deckel drauf. Eine kleine Web-App für den iPhone-Homescreen: Ausgaben eintragen, Stand in die Gruppe teilen, quitt sein.

- **Eintragen:** Die App öffnet direkt die Eingabe: Betrag, wer hat bezahlt, für wen. Geteilt wird gleichmäßig unter allen Ausgewählten.
- **Beenden:** Zeigt, wer wem wie viel überweist, mit der kleinstmöglichen Zahl an Überweisungen. Bezahltes wird abgehakt. Einzelheiten stehen unter „Details“.
- **Gruppen und Anlässe:** Beliebig viele Gruppen, jede mit eigenen Personen und beliebig vielen Anlässen.
- **Teilen:** Die Abrechnung geht als Text in den Gruppenchat.

Kein Konto, keine Datenbank, kein Tracking. Alle Daten liegen im Speicher der App auf dem Gerät. Unter „Anlässe“ lassen sie sich als Datei sichern und wiederherstellen.

## Aufs iPhone

[xc0dex.github.io/deckel-drauf](https://xc0dex.github.io/deckel-drauf/) in Safari öffnen, dann Teilen und „Zum Home-Bildschirm“. **Erst danach eintragen:** Safari und die App auf dem Homescreen haben getrennte Speicher. Nach dem ersten Öffnen läuft die App auch offline.

Die Seite braucht HTTPS, sonst funktionieren Offline-Betrieb und Teilen nicht.

## Entwickeln

Nach dem Klonen einmal `git config core.hooksPath .githooks`. Dann laufen die Tests vor jedem Push, denn GitHub Pages veröffentlicht `main` sofort.

```bash
npm start       # http://localhost:4173
npm test        # Node, ohne Abhängigkeiten
npm run stamp   # vor jedem Commit an der App: neue Version für den Offline-Cache
```

Lokal ist der Offline-Cache aus, mit `http://localhost:4173/?sw` lässt er sich testen.

Kein Build-Schritt: Die Dateien im Ordner sind die App.

| Datei | Aufgabe |
|---|---|
| `logic.js` | Beträge, Aufteilung, Abrechnung, Prüfung der Sicherung (ohne DOM, getestet) |
| `store.js` | Laden, Speichern, Rückgängig (ohne DOM, getestet) |
| `app.js` | Oberfläche |
| `sw.js` | Offline-Cache. Eine neue Datei muss dort in `FILES` |
| `stamp.js` | Setzt die Version in `sw.js`, ein Test prüft sie |

### So wird abgerechnet

Gerechnet wird in ganzen Cent. Aus allen Ausgaben entsteht ein Saldo je Person. Die Salden werden in möglichst viele Gruppen zerlegt, die in sich aufgehen. Eine Gruppe mit k Personen braucht k − 1 Zahlungen, also ergeben die meisten Gruppen die wenigsten Zahlungen. Ein Test vergleicht das mit einer Brute-Force-Suche. Ab 17 Personen mit offenem Saldo gilt nur noch: höchstens n − 1 Zahlungen.
