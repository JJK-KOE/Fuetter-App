# Fütter-App

Web-App fürs Smartphone, mit der die Jäger im Revier ihre Futtertonnen gemeinsam verwalten.

**Stand: Teil 1.** Anmeldung mit E-Mail und Passwort (Zugang nur mit Einladungscode), Tonnen anlegen und versetzen, Übersicht mit lernender Ampel, Befüllung, Übernahme und Vertretung. Es folgen Push und Handlungsbedarf, Karte, Futterphasen, Lager und Auswertung.

- **Website:** GitHub Pages, geht bei jeder Änderung auf `main` automatisch online
- **Daten und Anmeldung:** Firebase-Projekt `futter-app-47c26` (Firestore in Frankfurt, Authentication mit E-Mail/Passwort)

## Einmalige Einrichtung

1. **GitHub:** Settings, Pages, unter „Source“ den Eintrag **GitHub Actions** wählen.
2. **Zugriffsregeln:** Inhalt von `firestore.rules` in der Firebase-Konsole unter Firestore, Regeln einfügen und veröffentlichen.
3. **Sofort selbst anmelden:** Der Erste, der sich in der App einträgt, wird Admin. Auf dem iPhone die Seite zuerst zum Home-Bildschirm hinzufügen und von dort öffnen.
4. **Jäger einladen:** In der App unter „Mehr“, „Jäger und Einladungen“. Jeder Code gilt 14 Tage und einmal. Danach meldet sich der Jäger mit E-Mail und Passwort an.

**Wichtig:** Änderungen an `firestore.rules` gehen nicht automatisch online, sie müssen in der Konsole neu eingefügt werden.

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
| `src/demo.ts` | Beispieldaten der Vorschau |
| `firestore.rules` | Wer darf was lesen und ändern |
| `tests/` | Tests der Berechnungen |
