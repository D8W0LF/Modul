# Modul

Webanwendung zum Erstellen von Zahnrädern und Getrieben für den 3D-Druck und den Lasercutter.
Läuft komplett im Browser, ohne Server.

## Funktionen

- Evolventen-Stirnräder (Außenverzahnung) mit Modul, Zähnezahl, Eingriffswinkel (14,5° / 20° / 25°),
  Flankenspiel, Kopfspiel, Dicke und Bohrung
- Zahnradpaar mit korrektem Achsabstand, Übersetzung und Profilüberdeckung
- Hinweise bei Unterschnitt und zu geringer Überdeckung
- Live-Vorschau in 2D (mit Animation) und 3D (drehen/zoomen mit der Maus)
- Export:
  - **SVG** und **DXF** in Millimetern für den Lasercutter (beide Räder nebeneinander)
  - **STL** (binär) je Rad für den 3D-Druck
- Eingaben werden im Browser gespeichert

## Online nutzen

Die App läuft direkt im Browser unter **https://d8w0lf.github.io/Modul/**.
Jeder Push auf `main` veröffentlicht automatisch die neue Version (Workflow `.github/workflows/pages.yml`).

## Starten

Voraussetzung: [Node.js](https://nodejs.org/) 20 oder neuer.

```bash
npm install
npm run dev      # Entwicklungsserver, öffnet http://localhost:5173
npm test         # Tests
npm run build    # statischer Build nach dist/
```

## Tipps zur Fertigung

- **3D-Druck:** Flankenspiel 0,1–0,2 mm, Modul ab ca. 1 mm. Bohrungen fallen beim Druck oft etwas kleiner aus.
- **Lasercut:** Die Schnittfuge (Kerf) wird noch nicht ausgeglichen. Ein kleineres Flankenspiel (0–0,05 mm)
  gleicht den Materialabtrag an den Flanken teilweise aus.

## Aufbau

| Datei | Inhalt |
| --- | --- |
| `src/gear.ts` | Verzahnungsgeometrie und Kenngrößen |
| `src/export/` | SVG-, DXF- und STL-Export |
| `src/preview3d.ts` | 3D-Vorschau (three.js) |
| `src/main.ts` | Oberfläche |
| `tests/` | Tests für Geometrie, Eingriff und Exporte |
