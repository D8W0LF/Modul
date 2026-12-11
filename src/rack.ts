/**
 * Zahnstange (gerade Verzahnung) und Eingriff mit einem Ritzel.
 * Koordinaten der Zahnstange: Teillinie auf y = 0, Zähne zeigen nach +y, ein Zahn steht bei x = 0.
 */
import { toothDepth, type GearShape, type Point } from './gear';
import type { Profile } from './profile';

export interface RackParams {
  module: number;
  pressureAngleDeg: number;
  /** Flankenspiel in mm (wird von der Zahndicke auf der Teillinie abgezogen) */
  backlash: number;
  clearance: number;
  /** Anzahl Zähne */
  teeth: number;
  /** Höhe des Rückens unter dem Zahnfuß in mm */
  back: number;
}

export interface Rack {
  params: RackParams;
  /** Teilung p = π·m */
  pitch: number;
  /** Höhe der Zahnköpfe und des Zahnfußes über der Teillinie */
  tipY: number;
  rootY: number;
  /** Unterkante des Rückens */
  bottomY: number;
  /** Linkes und rechtes Ende */
  xMin: number;
  xMax: number;
  /** Mitte des ersten Zahns; Zahn k liegt bei firstTooth + k·pitch */
  firstTooth: number;
  /** halbe Zahnbreite bei Höhe y */
  halfWidth: (y: number) => number;
  profile: Profile;
}

export const MAX_RACK_TEETH = 500;

export function validateRack(p: RackParams): string[] {
  const e: string[] = [];
  if (!Number.isInteger(p.teeth) || p.teeth < 2 || p.teeth > MAX_RACK_TEETH) e.push(`Zähnezahl der Zahnstange muss eine ganze Zahl zwischen 2 und ${MAX_RACK_TEETH} sein.`);
  if (!(p.back > 0)) e.push('Rückenhöhe der Zahnstange muss größer als 0 sein.');
  return e;
}

export function buildRack(p: RackParams): Rack {
  const errors = validateRack(p);
  if (errors.length) throw new Error(errors.join(' '));
  const m = p.module;
  const tan = Math.tan((p.pressureAngleDeg * Math.PI) / 180);
  const pitch = Math.PI * m;
  const s = (Math.PI * m) / 2 - p.backlash;
  const halfWidth = (y: number) => s / 2 - y * tan;
  // spitzer Zahn bzw. Flanken, die sich im Fuß berühren, begrenzen
  const tipY = Math.min(m, (s / 2) / tan);
  const rootY = Math.max(-m * (1 + p.clearance), -(pitch / 2 - s / 2) / tan);
  const bottomY = rootY - p.back;
  const firstTooth = -Math.floor((p.teeth - 1) / 2) * pitch;
  const xMin = firstTooth - pitch / 2;
  const xMax = firstTooth + (p.teeth - 1) * pitch + pitch / 2;

  // Oberkante von links nach rechts, dann Rücken: im Uhrzeigersinn, zum Schluss umdrehen
  const top: Point[] = [[xMin, rootY]];
  const wt = halfWidth(tipY), wr = halfWidth(rootY);
  for (let k = 0; k < p.teeth; k++) {
    const c = firstTooth + k * pitch;
    top.push([c - wr, rootY], [c - wt, tipY], [c + wt, tipY], [c + wr, rootY]);
  }
  top.push([xMax, rootY], [xMax, bottomY], [xMin, bottomY]);
  const outline: Point[] = [];
  for (const q of top.reverse()) {
    const last = outline[outline.length - 1];
    if (!last || Math.hypot(q[0] - last[0], q[1] - last[1]) > 1e-9) outline.push(q);
  }
  return { params: p, pitch, tipY, rootY, bottomY, xMin, xMax, firstTooth, halfWidth, profile: { kind: 'profile', outline, inner: [], holes: [] } };
}

/** Wie tief liegt (x, y) im Material der Zahnstange? Positiv = im Material. */
export function rackDepth(r: Rack, x: number, y: number): number {
  if (x < r.xMin || x > r.xMax) return -Infinity;
  if (y >= r.tipY) return r.tipY - y;
  const k = Math.round((x - r.firstTooth) / r.pitch);
  const c = r.firstTooth + Math.min(r.params.teeth - 1, Math.max(0, k)) * r.pitch;
  const cosA = Math.cos((r.params.pressureAngleDeg * Math.PI) / 180);
  const inTooth = Math.min((r.halfWidth(y) - Math.abs(x - c)) * cosA, r.tipY - y);
  return Math.max(r.rootY - y, inTooth);
}

export interface RackPairInfo {
  /** Abstand der Ritzelachse von der Teillinie (= Teilkreisradius) */
  centerHeight: number;
  /** Abstand der Ritzelachse von der Unterkante der Zahnstange */
  axisAboveBottom: number;
  /** Weg der Zahnstange je Ritzelumdrehung */
  travelPerRev: number;
  contactRatio: number;
  /** größte Durchdringung beim Abrollen in mm (≤ 0: keine Berührung) */
  interference: number;
  /** Bereich der Ritzelmitte, in dem es mit der Zahnstange kämmt */
  travelMin: number;
  travelMax: number;
  warnings: string[];
}

/** Drehwinkel des Ritzels, wenn seine Achse bei x = s über der (feststehenden) Zahnstange steht. */
export function rackPinionAngle(pinion: GearShape, s: number): number {
  return -Math.PI / 2 - Math.PI / pinion.params.teeth - s / pinion.dims.pitchRadius;
}

const fmt = (n: number) => String(+n.toFixed(2)).replace('.', ',');

export function rackPairInfo(pinion: GearShape, rack: Rack): RackPairInfo {
  const m = pinion.params.module;
  const alpha = (pinion.params.pressureAngleDeg * Math.PI) / 180;
  const r1 = pinion.dims.pitchRadius;
  const l1 = Math.sqrt(pinion.dims.tipRadius ** 2 - pinion.dims.baseRadius ** 2);
  const approach = Math.min(rack.tipY / Math.sin(alpha), r1 * Math.sin(alpha));
  const contactRatio = (l1 - r1 * Math.sin(alpha) + approach) / (Math.PI * m * Math.cos(alpha));

  // Abrollen über eine Teilung prüfen (Ritzel über dem mittleren Zahn)
  let worst = -Infinity;
  const steps = 32;
  const near = rack.profile.outline.filter(([x]) => Math.abs(x) < pinion.dims.tipRadius + rack.pitch * 2);
  for (let i = 0; i <= steps; i++) {
    const s = ((i / steps) - 0.5) * rack.pitch;
    const th = rackPinionAngle(pinion, s);
    const c = Math.cos(th), sn = Math.sin(th);
    for (const [x, y] of pinion.outline) worst = Math.max(worst, rackDepth(rack, s + x * c - y * sn, r1 + x * sn + y * c));
    for (const [x, y] of near) worst = Math.max(worst, toothDepth(pinion.form, x - s, y - r1, th));
  }

  const warnings: string[] = [];
  const zMin = Math.round(2 / Math.sin(alpha) ** 2);
  if (worst > 0.05 * m) {
    warnings.push(
      `Die Zahnköpfe der Zahnstange stoßen am Zahnfuß des Ritzels an (bis ${fmt(worst)} mm), das würde klemmen. Abhilfe: mindestens ${zMin} Zähne am Ritzel, mehr Flankenspiel oder einen größeren Eingriffswinkel.`,
    );
  } else if (worst > 0.02 * m) {
    warnings.push(`Zahnstange und Ritzel streifen sich leicht (bis ${fmt(worst)} mm). Etwas mehr Flankenspiel behebt das.`);
  } else if (pinion.params.teeth < zMin) {
    warnings.push(`Ritzel: Unter ${zMin} Zähnen kommt es bei ${pinion.params.pressureAngleDeg}° zu Unterschnitt. Das Rad läuft trotzdem, ist aber am Zahnfuß schwächer.`);
  }
  if (contactRatio < 1.2) warnings.push(`Profilüberdeckung ${contactRatio.toFixed(2)} ist niedrig (empfohlen ≥ 1,2).`);
  const reach = pinion.dims.pitchRadius * Math.sin(alpha) + m; // ab hier fehlen dem Ritzel Zähne zum Eingreifen
  const travelMin = rack.xMin + reach;
  const travelMax = rack.xMax - reach;
  if (travelMax <= travelMin) warnings.push('Die Zahnstange ist zu kurz, das Ritzel kann darauf nicht abrollen. Mehr Zähne an der Zahnstange wählen.');
  return {
    centerHeight: r1,
    axisAboveBottom: r1 - rack.bottomY,
    travelPerRev: Math.PI * m * pinion.params.teeth,
    contactRatio,
    interference: worst,
    travelMin,
    travelMax,
    warnings,
  };
}

