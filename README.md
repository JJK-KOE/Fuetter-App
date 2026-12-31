# Futtertonnen

Web-App fürs Smartphone, mit der die Jäger im Revier ihre Futtertonnen gemeinsam verwalten.

**Stand: Teil 4.** Anmeldung mit E-Mail und Passwort (Zugang nur mit Einladungscode), Tonnen anlegen und versetzen, Übersicht mit lernender Ampel, Befüllung, Übernahme und Vertretung. Dazu Handlungsbedarf und Push-Nachrichten. Karte mit Luftbild (Geobasis NRW) und Straßenkarte (basemap.de), Futterplan, Mischrechner, Futterlager und Auswertung mit Excel-Export.

- **Website:** GitHub Pages, geht bei jeder Änderung auf `main` automatisch online
- **Daten und Anmeldung:** Firebase-Projekt `futter-app-47c26` (Firestore in Frankfurt, Authentication mit E-Mail/Passwort)

## Einmalige Einrichtung

1. **GitHub:** Settings, Pages, unter „Source“ den Eintrag **GitHub Actions** wählen.
2. **Zugriffsregeln:** Inhalt von `firestore.rules` in der Firebase-Konsole unter Firestore, Regeln einfügen und veröffentlichen.
3. **Sofort selbst anmelden:** Der Erste, der sich in der App einträgt, wird Admin. Auf dem iPhone die Seite zuerst zum Home-Bildschirm hinzufügen und von dort öffnen.
4. **Jäger einladen:** In der App unter „Mehr“, „Jäger und Einladungen“. Jeder Code gilt 14 Tage und einmal. Danach meldet sich der Jäger mit E-Mail und Passwort an.

**Wichtig:** Änderungen an `firestore.rules` gehen nicht automatisch online, sie müssen in der Konsole neu eingefügt werden.

## Push-Nachrichten

Den Versand übernehmen Cloud Functions im Ordner `functions` (Tarif Blaze nötig):
- **handlungsbedarf:** sofort an alle anderen, während der Nachtruhe erst danach
- **taeglichePruefung:** läuft alle 30 Minuten und prüft zur eingestellten Uhrzeit fällige Tonnen, Futterwechsel und Lagerbestand

Uhrzeit und Nachtruhe stellt der Admin in der App ein.

- **testnachricht:** beim Einschalten von Push in der App

`functions/index.js` wird mit `npm run build:functions` aus `functions-src/` erzeugt. Änderungen daran gehen **nicht** automatisch online, sondern so:

```
npm.cmd install --prefix functions
npx.cmd -y firebase-tools@latest deploy --only functions --project futter-app-47c26
```

Der Web-Push-Schlüssel steht in `src/firebase-config.ts`. Solange er leer ist, bietet die App Push nicht an.

## Entwicklung

`npm install`, dann `npm run dev`. `npm test` prüft die Berechnungen, `npm run build:demo` erzeugt eine Vorschau mit Beispieldaten.

## Aufbau

| Datei | Inhalt |
|---|---|
| `src/logic.ts` | Ampel, Verbrauch, Zuständigkeit |
| `src/App.tsx`, `src/ui.tsx`, `src/styles.css` | Oberfläche |
| `src/firebase.ts` | Anmeldung, Datenbank, Nutzung ohne Netz |
| `src/firebase-config.ts` | Kennung des Firebase-Projekts (öffentlich) |
| `.github/workflows/pages.yml` | Prüfen, bauen, veröffentlichen |
| `src/feed.ts`, `src/FeedPage.tsx` | Futterplan, Mischungen, Lager |
| `src/stats.ts`, `src/StatsPage.tsx`, `src/excel.ts` | Auswertung und Excel-Datei |
| `src/map.tsx` | Karte |
| `src/notify.ts` | Wer wann welche Push-Nachricht bekommt |
| `src/demo.ts` | Beispieldaten der Vorschau |
| `firestore.rules` | Wer darf was lesen und ändern |
| `tests/` | Tests der Berechnungen |
