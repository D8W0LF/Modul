# Modul

Webanwendung zum Erstellen von Zahnrädern und Getrieben für den 3D-Druck und den Lasercutter.
Läuft komplett im Browser, ohne Server.

## Funktionen

- Evolventen-Stirnräder (Außenverzahnung) mit Modul, Zähnezahl, Eingriffswinkel (14,5° / 20° / 25°),
  Flankenspiel, Kopfspiel, Dicke und Bohrung
- Zahnradpaar mit korrektem Achsabstand, Übersetzung und Profilüberdeckung
- Mehrstufige Getriebe (bis 6 Stufen): Ritzel und Rad auf einer Welle bilden ein Doppelrad,
  die Richtung jeder Stufe ist frei wählbar. Angezeigt werden Gesamtübersetzung, Drehrichtung
  des Abtriebs und Warnungen, wenn eine Welle durch ein Rad läuft
- **Zahnstange + Ritzel** für Linearantriebe: Länge über die Zähnezahl, Rückenhöhe frei wählbar.
  Angezeigt werden Weg je Ritzelumdrehung, nutzbarer Verfahrweg und die Höhe der Ritzelachse über der
  Unterkante der Zahnstange. Die Vorschau lässt das Ritzel auf der Zahnstange hin und her rollen
- **Hohlrad + Ritzel** (Innenverzahnung), z. B. als Grundlage für Planetengetriebe: Randstärke frei
  wählbar, Achsabstand und Übersetzung werden berechnet
- Eingriffsprüfung für Zahnstange und Hohlrad: Das Abrollen wird nachgerechnet; stoßen die Zähne
  aneinander (z. B. zu kleines Ritzel oder zu ähnliche Zähnezahlen von Ritzel und Hohlrad), erscheint
  eine Warnung mit der Überschneidung in mm
- **Planetengetriebe**: Sonnenrad, beliebig viele Planeten (2–12) und Hohlrad. Die Zähnezahl des
  Hohlrads ergibt sich automatisch (Sonne + 2 × Planet). Geprüft wird, ob sich die Planeten gleichmäßig
  verteilen lassen (sonst werden sie passend versetzt und es gibt Vorschläge), ob sie sich berühren und
  ob alle Zähne sauber kämmen. Wählbar ist, welches Teil festgehalten wird (Hohlrad, Träger oder Sonne);
  Übersetzung und Drehrichtung werden angezeigt und animiert. Zwei runde Trägerplatten mit Löchern für
  die Planetenachsen werden für den Lasercut mitgeschnitten, STL gibt es für jedes Teil.
- **Welle und Nabe:** Bohrung rund, mit D-Abflachung (z. B. Schrittmotor 5 mm) oder mit Passfedernut nach
  DIN 6885 (Maße aus der Norm). Optional eine Nabe mit Loch für eine Madenschraube (nur 3D-Druck).
  Gilt für das Antriebsrad oder alle Räder. Bei Schrägverzahnung bleiben Nut und Abflachung gerade.
- **Aussparungen:** 3–8 Speichen mit wählbarer Stegbreite sparen Material; zu kleine Räder bleiben voll.
  Wirken in SVG/DXF (mit Kerf-Ausgleich), STL und Vorschau.
- Hinweise bei Unterschnitt und zu geringer Überdeckung
- Live-Vorschau in 2D (mit Animation) und 3D (drehen/zoomen mit der Maus)
- Export:
  - **SVG** und **DXF** in Millimetern für den Lasercutter: alle Räder zeilenweise auf der
    Materialbreite verteilt, optional mit zwei Halteplatten (Löcher für alle Wellen und vier M3-Löcher)
  - **Kerf-Ausgleich:** Die Schnittbreite des Lasers wird ausgeglichen (Außenkonturen wachsen um die
    halbe Schnittbreite, Bohrungen werden entsprechend kleiner)
  - **STL** (binär) je Welle für den 3D-Druck; Doppelräder werden als ein Teil exportiert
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
- **Lasercut:** Schnittbreite (Kerf) einmal mit einem Probeschnitt messen: z. B. ein 20-mm-Quadrat
  schneiden und nachmessen; die Schnittbreite ist 20 mm minus gemessenes Maß. Typisch sind 0,1–0,2 mm.
  Mit Kerf-Ausgleich das Flankenspiel wie gewohnt einstellen (ca. 0,05–0,1 mm).

## Aufbau

| Datei | Inhalt |
| --- | --- |
| `src/gear.ts` | Verzahnungsgeometrie und Kenngrößen |
| `src/rack.ts` | Zahnstange und Eingriff mit dem Ritzel |
| `src/ring.ts` | Hohlrad (Innenverzahnung) und Eingriff mit dem Ritzel |
| `src/planet.ts` | Planetengetriebe: Zusammenbau, Übersetzung, Bewegung, Trägerplatten |
| `src/profile.ts` | Allgemeine Bauteilkontur (Außenkontur, Innenkonturen, Löcher) |
| `src/scene.ts` | Anordnung, Bewegung, Kennwerte und Exportteile je Getriebeart |
| `src/train.ts` | Mehrstufige Getriebe, Wellenlagen, Drehwinkel, Halteplatte |
| `src/offset.ts` | Konturversatz für den Kerf-Ausgleich |
| `src/export/` | Zuschnitt-Layout, SVG-, DXF- und STL-Export |
| `src/preview3d.ts` | 3D-Vorschau (three.js) |
| `src/main.ts` | Oberfläche |
| `tests/` | Tests für Geometrie, Eingriff und Exporte |
