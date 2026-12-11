/**
 * Wellenverbindung und Leichtbau für Zahnräder:
 * Bohrungsform (rund, D-Abflachung, Passfedernut nach DIN 6885), Nabe mit Madenschraubenloch (nur 3D)
 * und Aussparungen mit Speichen. Alles wird als zusätzliche Innenkonturen am Zahnrad gespeichert,
 * damit SVG/DXF (mit Kerf-Ausgleich), STL und Vorschau es ohne Sonderfälle übernehmen.
 */
import type { GearShape, Point } from './gear';

export type BoreKind = 'round' | 'd' | 'key';

export interface FeatureSettings {
  boreKind: BoreKind;
  /** Tiefe der D-Abflachung in mm (Welle 5 mm, Abflachung 0,5 mm → Maß über Fläche 4,5 mm) */
  flatDepth: number;
  /** Nabe: Durchmesser 0 = keine Nabe */
  hub: { diameter: number; height: number; /** Lochdurchmesser für die Madenschraube, 0 = keins */ screw: number };
  /** Bohrungsform und Nabe: nur Antriebsrad oder alle Räder */
  scope: 'input' | 'all';
  /** Speichen: 0 = keine Aussparungen */
  spokes: { count: number; web: number };
}

export const NO_FEATURES: FeatureSettings = {
  boreKind: 'round', flatDepth: 0.5, hub: { diameter: 0, height: 0, screw: 0 }, scope: 'input', spokes: { count: 0, web: 3 },
};

/** Passfeder nach DIN 6885 Blatt 1: Breite b, Höhe h, Nuttiefe Welle t1, Nuttiefe Nabe t2 (mm) */
export interface KeySize {
  b: number;
  h: number;
  t1: number;
  t2: number;
}

// [Wellen-Ø bis einschließlich, b, h, t1, t2]
const DIN6885: [number, number, number, number, number][] = [
  [8, 2, 2, 1.2, 1.0], [10, 3, 3, 1.8, 1.4], [12, 4, 4, 2.5, 1.8], [17, 5, 5, 3.0, 2.3], [22, 6, 6, 3.5, 2.8],
  [30, 8, 7, 4.0, 3.3], [38, 10, 8, 5.0, 3.3], [44, 12, 8, 5.0, 3.3], [50, 14, 9, 5.5, 3.8], [58, 16, 10, 6.0, 4.3],
  [65, 18, 11, 7.0, 4.4], [75, 20, 12, 7.5, 4.9], [85, 22, 14, 9.0, 5.4], [95, 25, 14, 9.0, 5.4], [110, 28, 16, 10.0, 6.4],
];
export const KEY_MIN_SHAFT = 6;
export const KEY_MAX_SHAFT = 110;

export function keySize(shaft: number): KeySize | undefined {
  if (!(shaft >= KEY_MIN_SHAFT && shaft <= KEY_MAX_SHAFT)) return undefined;
  const row = DIN6885.find((r) => shaft <= r[0])!;
  return { b: row[1], h: row[2], t1: row[3], t2: row[4] };
}

/** Richtung der Abflachung, Nut und Madenschraube (nach oben, +y) */
export const FEATURE_ANGLE = Math.PI / 2;

/** Was ein Rad bekommt; Nabe nur auf dem obersten Rad einer Welle */
export interface GearFeatureSpec {
  boreKind: BoreKind;
  flatDepth: number;
  hub?: { diameter: number; height: number; screw: number };
  spokes?: { count: number; web: number };
}

/** Am Zahnrad gespeicherte Ergebnisse */
export interface GearFeatures {
  /** Bohrung als Polygon (nicht rund); fehlt bei runder Bohrung */
  bore?: Point[];
  /** Aussparungen zwischen den Speichen, gegen den Uhrzeigersinn */
  cutouts: Point[][];
  /** Nabe (nur 3D/STL), sitzt auf der Oberseite des Rads */
  hub?: { radius: number; height: number; screw: number };
  /** Größter Radius der Bohrung inkl. Nut */
  boreExtent: number;
  /** Bis zu diesem Radius bleibt das Rad bei Schrägverzahnung gerade (0 = alles verdrehen) */
  straightRadius: number;
  /** Innenradius des Zahnkranzes bzw. Außenradius der Nabenscheibe (für Kennzeichen/Prüfungen) */
  innerRing?: number;
  outerRing?: number;
}

const fmt = (n: number) => String(+n.toFixed(2)).replace('.', ',');

const polar = (r: number, a: number): Point => [r * Math.cos(a), r * Math.sin(a)];

/** Kreisbogen gegen den Uhrzeigersinn von a0 nach a1 (a1 > a0), inklusive Endpunkte */
function arc(r: number, a0: number, a1: number, out: Point[], step = Math.PI / 90) {
  const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / step));
  for (let i = 0; i <= n; i++) out.push(polar(r, a0 + ((a1 - a0) * i) / n));
}

const rotate = (pts: Point[], a: number): Point[] => {
  const c = Math.cos(a), s = Math.sin(a);
  return pts.map(([x, y]) => [x * c - y * s, x * s + y * c]);
};

/** Bohrung mit D-Abflachung; die Fläche liegt in Richtung `angle` */
export function dBorePolygon(diameter: number, depth: number, angle = FEATURE_ANGLE): Point[] {
  const R = diameter / 2;
  const phi = Math.acos((R - depth) / R);
  const pts: Point[] = [];
  arc(R, phi, 2 * Math.PI - phi, pts);
  return rotate(pts, angle);
}

/** Bohrung mit Passfedernut (Nabennut, Tiefe t2 ab Wellenoberfläche) */
export function keyBorePolygon(diameter: number, key: KeySize, angle = FEATURE_ANGLE): Point[] {
  const R = diameter / 2;
  const hb = key.b / 2;
  const phi = Math.asin(Math.min(1, hb / R));
  const pts: Point[] = [];
  arc(R, phi, 2 * Math.PI - phi, pts);
  const top = R + key.t2;
  pts.push([top, -hb], [top, hb]);
  return rotate(pts, angle);
}

/**
 * Aussparungen zwischen `count` Speichen der Breite `web`, im Ring von r1 bis r2.
 * Die vier Ecken jeder Aussparung werden mit Radius `fillet` gerundet. Speiche 0 liegt bei `angle`.
 */
export function spokeCutouts(count: number, web: number, r1: number, r2: number, fillet: number, angle = FEATURE_ANGLE): Point[][] {
  const out: Point[][] = [];
  const step = (2 * Math.PI) / count;
  const f = Math.max(0, fillet);
  const h = web / 2 + f; // Abstand der Rundungsmittelpunkte von der Speichenmitte
  /** Rundung an Speiche mit Mittellinie `a`, Seite `side` (+1: links/gegen Uhrzeigersinn), Mittelpunkt auf Radius rho */
  const corner = (a: number, side: 1 | -1, rho: number) => {
    const ca = a + side * Math.asin(Math.min(1, h / rho));
    const c: Point = polar(rho, ca);
    // Berührpunkt auf der Speichenkante: Lot vom Mittelpunkt auf die Kante
    const u = Math.sqrt(Math.max(0, rho * rho - h * h));
    const onLine: Point = [u * Math.cos(a) - side * (web / 2) * Math.sin(a), u * Math.sin(a) + side * (web / 2) * Math.cos(a)];
    return { c, ca, onLine };
  };
  const filletArc = (c: Point, from: Point, to: Point, pts: Point[]) => {
    const a0 = Math.atan2(from[1] - c[1], from[0] - c[0]);
    let d = Math.atan2(to[1] - c[1], to[0] - c[0]) - a0;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d <= -Math.PI) d += 2 * Math.PI;
    const n = Math.max(2, Math.ceil(Math.abs(d) / (Math.PI / 24)));
    for (let i = 0; i <= n; i++) pts.push([c[0] + f * Math.cos(a0 + (d * i) / n), c[1] + f * Math.sin(a0 + (d * i) / n)]);
  };
  for (let k = 0; k < count; k++) {
    const a = angle + k * step;
    const b = a + step;
    const A2 = corner(a, 1, r2 - f), B2 = corner(b, -1, r2 - f);
    const A1 = corner(a, 1, r1 + f), B1 = corner(b, -1, r1 + f);
    const pts: Point[] = [];
    // außen gegen den Uhrzeigersinn, Speiche b hinunter, innen zurück, Speiche a hinauf
    arc(r2, A2.ca, B2.ca, pts);
    pts.pop();
    filletArc(B2.c, polar(r2, B2.ca), B2.onLine, pts);
    filletArc(B1.c, B1.onLine, polar(r1, B1.ca), pts);
    pts.pop();
    const inner: Point[] = [];
    arc(r1, A1.ca, B1.ca, inner);
    pts.push(...inner.reverse());
    pts.pop();
    filletArc(A1.c, polar(r1, A1.ca), A1.onLine, pts);
    filletArc(A2.c, A2.onLine, polar(r2, A2.ca), pts);
    pts.pop();
    out.push(pts);
  }
  return out;
}

export interface FeatureResult {
  gear: GearShape;
  errors: string[];
  warnings: string[];
  /** Aussparungen gewünscht, aber kein Platz */
  noRoomForSpokes: boolean;
}

/** Fügt einem Zahnrad Bohrungsform, Nabe und Aussparungen hinzu. `name` steht vor Meldungen. */
export function applyFeatures(g: GearShape, spec: GearFeatureSpec, name: string): FeatureResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const d = g.params.bore;
  const root = g.dims.rootRadius;
  let bore: Point[] | undefined;
  let boreExtent = d > 0 ? d / 2 : 0;
  if (d > 0 && spec.boreKind === 'd') {
    if (!(spec.flatDepth > 0) || spec.flatDepth > 0.3 * d)
      errors.push(`${name}: Tiefe der D-Abflachung muss zwischen 0 und ${fmt(0.3 * d)} mm liegen (30 % der Bohrung).`);
    else bore = dBorePolygon(d, spec.flatDepth);
  } else if (d > 0 && spec.boreKind === 'key') {
    const key = keySize(d);
    if (!key) errors.push(`${name}: Passfedernuten nach DIN 6885 gibt es für Wellen von ${KEY_MIN_SHAFT} bis ${KEY_MAX_SHAFT} mm. Bohrung ist ${fmt(d)} mm.`);
    else {
      bore = keyBorePolygon(d, key);
      boreExtent = d / 2 + key.t2;
      if (boreExtent > root - 1) errors.push(`${name}: Die Passfedernut reicht bis in die Zähne. Größeres Rad oder kleinere Welle wählen.`);
    }
  }

  let hub: GearFeatures['hub'];
  if (spec.hub && spec.hub.diameter > 0) {
    const { diameter, height, screw } = spec.hub;
    const minD = 2 * boreExtent + 3;
    if (diameter < minD) errors.push(`${name}: Nabe Ø muss mindestens ${fmt(minD)} mm sein (1,5 mm Wand um die Bohrung).`);
    if (!(height > 0)) errors.push(`${name}: Nabenhöhe muss größer als 0 sein.`);
    else if (screw > 0 && height < screw + 1) errors.push(`${name}: Nabe ist zu niedrig für das Schraubenloch (mindestens ${fmt(screw + 1)} mm).`);
    if (screw > 0 && d <= 0) warnings.push(`${name}: Madenschraube ohne Bohrung hat keine Wirkung.`);
    if (diameter > 2 * g.dims.tipRadius) warnings.push(`${name}: Die Nabe (Ø ${fmt(diameter)} mm) ist größer als das Zahnrad.`);
    hub = { radius: diameter / 2, height, screw };
  }

  let cutouts: Point[][] = [];
  let noRoomForSpokes = false;
  let innerRing: number | undefined, outerRing: number | undefined;
  if (spec.spokes && spec.spokes.count > 0) {
    const { count, web } = spec.spokes;
    if (!(web > 0)) errors.push('Stegbreite der Speichen muss größer als 0 sein.');
    else {
      // Zahnkranz unter den Zähnen mindestens so stark wie ein Steg und 1,5 × Modul
      const r2 = root - Math.max(web, 1.5 * g.params.module);
      // Nabenscheibe um die Bohrung: mindestens Stegbreite (bzw. 2 mm) Wand, und so groß wie die Nabe
      const r1 = Math.max(boreExtent + Math.max(web, 2), hub ? hub.radius : 0, web);
      const gapInner = ((2 * Math.PI) / count) * r1 - web; // Breite der Aussparung am Innenrand
      if (r2 - r1 < Math.max(3, web) || gapInner < 2) noRoomForSpokes = true;
      else {
        const fillet = Math.min(1.5, (r2 - r1) / 5, gapInner / 5);
        cutouts = spokeCutouts(count, web, r1, r2, fillet);
        innerRing = r1;
        outerRing = r2;
      }
    }
  }

  if (!bore && !hub && cutouts.length === 0) return { gear: g, errors, warnings, noRoomForSpokes };
  const features: GearFeatures = {
    bore, cutouts, hub, boreExtent, innerRing, outerRing,
    // Schrägverzahnung: Nut und Abflachung bleiben gerade, nach außen wird die Verdrehung bis zum Zahnfuß übergeblendet
    straightRadius: bore ? Math.max(...bore.map(([x, y]) => Math.hypot(x, y))) + 0.01 : 0,
  };
  return { gear: { ...g, features }, errors, warnings, noRoomForSpokes };
}

/** Beschreibung der Bohrung für die Kenntabelle (leer bei rund) */
export function boreInfo(kind: BoreKind, diameter: number, flatDepth: number): string[][] {
  if (!(diameter > 0)) return [];
  if (kind === 'd') return [[`D-Bohrung Ø ${fmt(diameter)}`, `Maß über Fläche ${fmt(diameter - flatDepth)} mm`]];
  if (kind === 'key') {
    const k = keySize(diameter);
    if (!k) return [];
    return [[`Passfeder Welle Ø ${fmt(diameter)}`, `${fmt(k.b)} × ${fmt(k.h)} mm, Nut Nabe ${fmt(k.t2)} mm`]];
  }
  return [];
}
