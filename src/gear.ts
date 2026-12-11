/**
 * Geometrie für evolventenverzahnte Stirnräder (Außenverzahnung, ohne Profilverschiebung).
 * Alle Längen in mm, Winkel intern in Radiant.
 */

export type Point = [number, number];

export interface GearParams {
  /** Modul m in mm */
  module: number;
  /** Zähnezahl z */
  teeth: number;
  /** Eingriffswinkel in Grad (Standard 20°) */
  pressureAngleDeg: number;
  /** Flankenspiel in mm, gemessen auf dem Teilkreis (wird von der Zahndicke abgezogen) */
  backlash: number;
  /** Kopfspielfaktor c* (Standard 0,25) */
  clearance: number;
  /** Bohrungsdurchmesser in mm (0 = keine Bohrung) */
  bore: number;
  /** Punkte pro Zahnflanke */
  flankSteps?: number;
}

export interface GearDimensions {
  pitchRadius: number;
  baseRadius: number;
  tipRadius: number;
  rootRadius: number;
  /** Winkelteilung 2π/z */
  angularPitch: number;
}

export interface GearShape {
  params: GearParams;
  dims: GearDimensions;
  /** Geschlossene Außenkontur, gegen den Uhrzeigersinn, erster Punkt wird nicht wiederholt */
  outline: Point[];
  /** Bohrungsradius (0 = keine Bohrung) */
  boreRadius: number;
}

export const involute = (a: number): number => Math.tan(a) - a;

export function gearDimensions(p: GearParams): GearDimensions {
  const alpha = (p.pressureAngleDeg * Math.PI) / 180;
  const pitchRadius = (p.module * p.teeth) / 2;
  return {
    pitchRadius,
    baseRadius: pitchRadius * Math.cos(alpha),
    tipRadius: pitchRadius + p.module,
    rootRadius: pitchRadius - p.module * (1 + p.clearance),
    angularPitch: (2 * Math.PI) / p.teeth,
  };
}

/** Prüft Parameter und liefert verständliche Fehlermeldungen (leer = alles ok). */
export function validateGear(p: GearParams): string[] {
  const errors: string[] = [];
  if (!(p.module > 0)) errors.push('Modul muss größer als 0 sein.');
  if (!Number.isInteger(p.teeth) || p.teeth < 6) errors.push('Zähnezahl muss eine ganze Zahl ≥ 6 sein.');
  if (!(p.pressureAngleDeg >= 10 && p.pressureAngleDeg <= 35)) errors.push('Eingriffswinkel muss zwischen 10° und 35° liegen.');
  if (!(p.backlash >= 0)) errors.push('Flankenspiel darf nicht negativ sein.');
  if (!(p.clearance >= 0)) errors.push('Kopfspiel darf nicht negativ sein.');
  if (errors.length) return errors;
  const d = gearDimensions(p);
  if (p.backlash >= (Math.PI * p.module) / 2) errors.push('Flankenspiel ist größer als die Zahndicke.');
  if (p.bore < 0) errors.push('Bohrung darf nicht negativ sein.');
  if (p.bore / 2 >= d.rootRadius - 0.5) errors.push('Bohrung ist zu groß für dieses Zahnrad.');
  return errors;
}

/**
 * Halber Winkel der Zahndicke bei Radius r (Zahn symmetrisch um Winkel 0).
 * Unterhalb des Grundkreises wird die Flanke radial fortgesetzt.
 */
function halfToothAngle(r: number, d: GearDimensions, halfThicknessAnglePitch: number, alpha: number): number {
  const rr = Math.max(r, d.baseRadius);
  const alphaR = Math.acos(Math.min(1, d.baseRadius / rr));
  return halfThicknessAnglePitch + involute(alpha) - involute(alphaR);
}

export function buildGear(p: GearParams): GearShape {
  const errors = validateGear(p);
  if (errors.length) throw new Error(errors.join(' '));

  const steps = p.flankSteps ?? 12;
  const alpha = (p.pressureAngleDeg * Math.PI) / 180;
  const d = gearDimensions(p);

  // Zahndicke auf dem Teilkreis: s = π·m/2 − Flankenspiel
  const s = (Math.PI * p.module) / 2 - p.backlash;
  const psi = s / (2 * d.pitchRadius);

  const rStart = Math.max(d.rootRadius, d.baseRadius);
  // Spitzer Zahn: Kopfkreis dort begrenzen, wo sich die Flanken treffen.
  let tipRadius = d.tipRadius;
  if (halfToothAngle(tipRadius, d, psi, alpha) <= 0) {
    let lo = rStart;
    let hi = tipRadius;
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2;
      if (halfToothAngle(mid, d, psi, alpha) > 0) lo = mid;
      else hi = mid;
    }
    tipRadius = lo;
  }

  // Radien entlang der Flanke (Wurzel → Kopf), dichter in Grundkreisnähe
  const radii: number[] = [];
  if (d.rootRadius < d.baseRadius) radii.push(d.rootRadius);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    radii.push(rStart + (tipRadius - rStart) * t ** 1.5);
  }

  const polar = (r: number, a: number): Point => [r * Math.cos(a), r * Math.sin(a)];
  const arc = (r: number, a0: number, a1: number, out: Point[]) => {
    const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 90)));
    for (let i = 1; i < n; i++) out.push(polar(r, a0 + ((a1 - a0) * i) / n));
  };

  const outline: Point[] = [];
  for (let i = 0; i < p.teeth; i++) {
    const c = i * d.angularPitch;
    // linke Flanke (aufsteigend)
    for (const r of radii) outline.push(polar(r, c - halfToothAngle(r, d, psi, alpha)));
    // Kopfkreisbogen
    const wTip = halfToothAngle(tipRadius, d, psi, alpha);
    arc(tipRadius, c - wTip, c + wTip, outline);
    // rechte Flanke (absteigend)
    for (let k = radii.length - 1; k >= 0; k--) outline.push(polar(radii[k], c + halfToothAngle(radii[k], d, psi, alpha)));
    // Fußkreisbogen bis zum nächsten Zahn
    const wRoot = halfToothAngle(d.rootRadius, d, psi, alpha);
    arc(d.rootRadius, c + wRoot, c + d.angularPitch - wRoot, outline);
  }

  return { params: p, dims: { ...d, tipRadius }, outline, boreRadius: p.bore > 0 ? p.bore / 2 : 0 };
}

export interface PairInfo {
  centerDistance: number;
  ratio: number;
  contactRatio: number;
  warnings: string[];
}

/** Kenngrößen eines Zahnradpaars (gleiches Modul und gleicher Eingriffswinkel vorausgesetzt). */
export function pairInfo(g1: GearShape, g2: GearShape): PairInfo {
  const m = g1.params.module;
  const alpha = (g1.params.pressureAngleDeg * Math.PI) / 180;
  const a = g1.dims.pitchRadius + g2.dims.pitchRadius;
  const l1 = Math.sqrt(g1.dims.tipRadius ** 2 - g1.dims.baseRadius ** 2);
  const l2 = Math.sqrt(g2.dims.tipRadius ** 2 - g2.dims.baseRadius ** 2);
  const contactRatio = (l1 + l2 - a * Math.sin(alpha)) / (Math.PI * m * Math.cos(alpha));
  const warnings: string[] = [];
  const zMin = Math.round(2 / Math.sin(alpha) ** 2);
  for (const [name, g] of [['Rad 1', g1], ['Rad 2', g2]] as const) {
    if (g.params.teeth < zMin)
      warnings.push(`${name}: Unter ${zMin} Zähnen kommt es bei ${g.params.pressureAngleDeg}° zu Unterschnitt. Das Rad läuft trotzdem, ist aber am Zahnfuß schwächer.`);
  }
  if (contactRatio < 1.2) warnings.push(`Profilüberdeckung ${contactRatio.toFixed(2)} ist niedrig (empfohlen ≥ 1,2).`);
  return { centerDistance: a, ratio: g2.params.teeth / g1.params.teeth, contactRatio, warnings };
}
