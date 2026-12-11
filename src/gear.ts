/**
 * Geometrie für evolventenverzahnte Stirnräder (Außenverzahnung, mit Profilverschiebung).
 * Alle Längen in mm, Winkel intern in Radiant.
 */

import type { GearFeatures } from './hub';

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
  /** Profilverschiebungsfaktor x (0 = keine). Positiv: dickerer Zahnfuß, kein Unterschnitt bei kleinen Rädern. */
  shift?: number;
  /** Kopfkürzung in mm (hält das Kopfspiel, wenn die Summe der Profilverschiebungen positiv ist) */
  tipShortening?: number;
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
  /** Zahnform (für Eingriffsprüfungen) */
  form: ToothForm;
  /** Bohrungsform, Nabe und Aussparungen (siehe hub.ts) */
  features?: GearFeatures;
}

export const involute = (a: number): number => Math.tan(a) - a;

/** Umkehrung der Evolventenfunktion (Newton-Verfahren) */
export function invInvolute(v: number): number {
  let a = Math.cbrt(3 * v);
  for (let i = 0; i < 30; i++) a -= (involute(a) - v) / Math.tan(a) ** 2;
  return a;
}

export const MIN_SHIFT = -0.8;
export const MAX_SHIFT = 1.2;
const fmtNum = (n: number) => String(+n.toFixed(2)).replace('.', ',');

/** Zahndicke auf dem Teilkreis ohne Flankenspiel: s = π·m/2 + 2·x·m·tan α */
export function pitchThickness(p: Pick<GearParams, 'module' | 'pressureAngleDeg' | 'shift'>): number {
  return (Math.PI * p.module) / 2 + 2 * (p.shift ?? 0) * p.module * Math.tan((p.pressureAngleDeg * Math.PI) / 180);
}

/** Grenzzähnezahl ohne Unterschnitt (theoretisch, 17 bei 20°) */
export const undercutTeeth = (pressureAngleDeg: number) => Math.round(2 / Math.sin((pressureAngleDeg * Math.PI) / 180) ** 2);

/** Kleinste Profilverschiebung ohne Unterschnitt: x_min = 1 − z·sin²α / 2 */
export const minShift = (teeth: number, pressureAngleDeg: number) => 1 - (teeth * Math.sin((pressureAngleDeg * Math.PI) / 180) ** 2) / 2;

/** Vorschlag für x: so klein wie möglich ohne Unterschnitt, auf 0,05 aufgerundet (0 bei genug Zähnen) */
export const suggestShift = (teeth: number, pressureAngleDeg: number) =>
  Math.max(0, Math.ceil(minShift(teeth, pressureAngleDeg) * 20 - 1e-9) / 20);

export interface MeshGeometry {
  /** Achsabstand ohne Profilverschiebung */
  nominal: number;
  /** tatsächlicher Achsabstand */
  centerDistance: number;
  /** Betriebseingriffswinkel in Radiant */
  workingAngle: number;
  /** Kopfkürzung je Rad in mm, damit das Kopfspiel erhalten bleibt */
  tipShortening: number;
}

/** Achsabstand zweier außenverzahnter Räder mit Profilverschiebung x1, x2 (DIN 3992). */
export function meshGeometry(module: number, pressureAngleDeg: number, z1: number, x1: number, z2: number, x2: number): MeshGeometry {
  const alpha = (pressureAngleDeg * Math.PI) / 180;
  const nominal = (module * (z1 + z2)) / 2;
  if (Math.abs(x1 + x2) < 1e-12) return { nominal, centerDistance: nominal, workingAngle: alpha, tipShortening: 0 };
  const workingAngle = invInvolute(involute(alpha) + (2 * (x1 + x2) * Math.tan(alpha)) / (z1 + z2));
  const centerDistance = (nominal * Math.cos(alpha)) / Math.cos(workingAngle);
  const tipShortening = Math.max(0, nominal + (x1 + x2) * module - centerDistance);
  return { nominal, centerDistance, workingAngle, tipShortening };
}

export function gearDimensions(p: GearParams): GearDimensions {
  const alpha = (p.pressureAngleDeg * Math.PI) / 180;
  const pitchRadius = (p.module * p.teeth) / 2;
  const x = p.shift ?? 0;
  return {
    pitchRadius,
    baseRadius: pitchRadius * Math.cos(alpha),
    tipRadius: pitchRadius + p.module * (1 + x) - (p.tipShortening ?? 0),
    rootRadius: pitchRadius - p.module * (1 + p.clearance - x),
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
  const x = p.shift ?? 0;
  if (!(x >= MIN_SHIFT && x <= MAX_SHIFT)) errors.push(`Profilverschiebung x muss zwischen ${fmtNum(MIN_SHIFT)} und ${fmtNum(MAX_SHIFT)} liegen.`);
  if (errors.length) return errors;
  const d = gearDimensions(p);
  if (p.backlash >= pitchThickness(p)) errors.push('Flankenspiel ist größer als die Zahndicke.');
  else if (d.rootRadius <= d.pitchRadius * 0.2) errors.push('Profilverschiebung ist für so wenige Zähne zu stark negativ.');
  if (p.bore < 0) errors.push('Bohrung darf nicht negativ sein.');
  if (p.bore / 2 >= d.rootRadius - 0.5) errors.push('Bohrung ist zu groß für dieses Zahnrad.');
  return errors;
}

/**
 * Zahnform eines außenverzahnten Profils. Wird auch für die Zahnlücken eines Hohlrads verwendet
 * (die Lücke eines Hohlrads hat die Form eines Außenzahns).
 */
export interface ToothForm {
  teeth: number;
  pitchRadius: number;
  baseRadius: number;
  tipRadius: number;
  rootRadius: number;
  /** Halber Zahndickenwinkel auf dem Teilkreis */
  psi: number;
  /** Eingriffswinkel in Radiant */
  alpha: number;
}

/**
 * Halber Winkel der Zahndicke bei Radius r (Zahn symmetrisch um Winkel 0).
 * Unterhalb des Grundkreises wird die Flanke radial fortgesetzt.
 */
export function toothHalfAngle(f: ToothForm, r: number): number {
  const rr = Math.max(r, f.baseRadius);
  const alphaR = Math.acos(Math.min(1, f.baseRadius / rr));
  return f.psi + involute(f.alpha) - involute(alphaR);
}

/** Erzeugt eine Zahnform; ein spitzer Zahn wird am Schnittpunkt der Flanken begrenzt. */
export function makeToothForm(teeth: number, module: number, alpha: number, thicknessAtPitch: number, tipRadius: number, rootRadius: number): ToothForm {
  const pitchRadius = (module * teeth) / 2;
  const f: ToothForm = { teeth, pitchRadius, baseRadius: pitchRadius * Math.cos(alpha), tipRadius, rootRadius, psi: thicknessAtPitch / (2 * pitchRadius), alpha };
  if (toothHalfAngle(f, tipRadius) <= 0) {
    let lo = Math.max(rootRadius, f.baseRadius);
    let hi = tipRadius;
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2;
      if (toothHalfAngle(f, mid) > 0) lo = mid;
      else hi = mid;
    }
    f.tipRadius = lo;
  }
  return f;
}

/** Geschlossene Kontur (gegen den Uhrzeigersinn), Zahn i liegt bei Winkel i·2π/z. */
export function toothOutline(f: ToothForm, steps = 12): Point[] {
  const rStart = Math.max(f.rootRadius, f.baseRadius);
  const angularPitch = (2 * Math.PI) / f.teeth;
  // Radien entlang der Flanke (Wurzel → Kopf), dichter in Grundkreisnähe
  const radii: number[] = [];
  if (f.rootRadius < f.baseRadius) radii.push(f.rootRadius);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    radii.push(rStart + (f.tipRadius - rStart) * t ** 1.5);
  }

  const polar = (r: number, a: number): Point => [r * Math.cos(a), r * Math.sin(a)];
  const arc = (r: number, a0: number, a1: number, out: Point[]) => {
    const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 90)));
    for (let i = 1; i < n; i++) out.push(polar(r, a0 + ((a1 - a0) * i) / n));
  };

  const outline: Point[] = [];
  for (let i = 0; i < f.teeth; i++) {
    const c = i * angularPitch;
    // linke Flanke (aufsteigend)
    for (const r of radii) outline.push(polar(r, c - toothHalfAngle(f, r)));
    // Kopfkreisbogen
    const wTip = toothHalfAngle(f, f.tipRadius);
    arc(f.tipRadius, c - wTip, c + wTip, outline);
    // rechte Flanke (absteigend)
    for (let k = radii.length - 1; k >= 0; k--) outline.push(polar(radii[k], c + toothHalfAngle(f, radii[k])));
    // Fußkreisbogen bis zum nächsten Zahn
    const wRoot = toothHalfAngle(f, f.rootRadius);
    arc(f.rootRadius, c + wRoot, c + angularPitch - wRoot, outline);
  }
  return outline;
}

/**
 * Wie tief (in mm) liegt der Punkt (x, y) im Material eines Profils mit Zahnform f, das um `rot` gedreht ist?
 * Positiv = im Material, negativ = außerhalb (ungefährer Abstand).
 */
export function toothDepth(f: ToothForm, x: number, y: number, rot = 0): number {
  const r = Math.hypot(x, y);
  if (r >= f.tipRadius) return f.tipRadius - r;
  const pitch = (2 * Math.PI) / f.teeth;
  let a = Math.atan2(y, x) - rot;
  a -= Math.round(a / pitch) * pitch;
  const inTooth = Math.min((toothHalfAngle(f, r) - Math.abs(a)) * r, f.tipRadius - r);
  return Math.max(f.rootRadius - r, inTooth);
}

export function buildGear(p: GearParams): GearShape {
  const errors = validateGear(p);
  if (errors.length) throw new Error(errors.join(' '));
  const alpha = (p.pressureAngleDeg * Math.PI) / 180;
  const d = gearDimensions(p);
  // Zahndicke auf dem Teilkreis: s = π·m/2 + 2·x·m·tan α − Flankenspiel
  const form = makeToothForm(p.teeth, p.module, alpha, pitchThickness(p) - p.backlash, d.tipRadius, d.rootRadius);
  const outline = toothOutline(form, p.flankSteps ?? 12);
  return { params: p, dims: { ...d, tipRadius: form.tipRadius }, form, outline, boreRadius: p.bore > 0 ? p.bore / 2 : 0 };
}

export interface PairInfo {
  centerDistance: number;
  /** Achsabstand ohne Profilverschiebung */
  nominalDistance: number;
  ratio: number;
  contactRatio: number;
  warnings: string[];
}

/** Warnungen zu Unterschnitt und spitzem Zahnkopf eines einzelnen Rads (Text beginnt mit `name`). */
export function gearWarnings(g: GearShape, name: string): string[] {
  const out: string[] = [];
  const { teeth, pressureAngleDeg, module: m } = g.params;
  const x = g.params.shift ?? 0;
  const xMin = minShift(teeth, pressureAngleDeg);
  if (x < xMin - 0.01) {
    const sug = suggestShift(teeth, pressureAngleDeg);
    out.push(
      x === 0
        ? `${name}: Unter ${undercutTeeth(pressureAngleDeg)} Zähnen kommt es bei ${fmtNum(pressureAngleDeg)}° zu Unterschnitt (der Zahnfuß wird dünn). Abhilfe: Profilverschiebung x = ${fmtNum(sug)} einstellen.`
        : `${name}: Bei x = ${fmtNum(x)} gibt es noch Unterschnitt (der Zahnfuß wird dünn). Ohne Unterschnitt ab x = ${fmtNum(sug)}.`,
    );
  }
  const tipThickness = 2 * toothHalfAngle(g.form, g.form.tipRadius) * g.form.tipRadius;
  if (tipThickness < 0.15 * m)
    out.push(`${name}: Der Zahnkopf wird sehr spitz (${fmtNum(tipThickness)} mm breit). Profilverschiebung verkleinern.`);
  return out;
}

/** Kenngrößen eines Zahnradpaars (gleiches Modul und gleicher Eingriffswinkel vorausgesetzt). */
export function pairInfo(g1: GearShape, g2: GearShape): PairInfo {
  const m = g1.params.module;
  const alpha = (g1.params.pressureAngleDeg * Math.PI) / 180;
  const mesh = meshGeometry(m, g1.params.pressureAngleDeg, g1.params.teeth, g1.params.shift ?? 0, g2.params.teeth, g2.params.shift ?? 0);
  const a = mesh.centerDistance;
  const l1 = Math.sqrt(g1.dims.tipRadius ** 2 - g1.dims.baseRadius ** 2);
  const l2 = Math.sqrt(g2.dims.tipRadius ** 2 - g2.dims.baseRadius ** 2);
  const contactRatio = (l1 + l2 - a * Math.sin(mesh.workingAngle)) / (Math.PI * m * Math.cos(alpha));
  const warnings = [...gearWarnings(g1, 'Rad 1'), ...gearWarnings(g2, 'Rad 2')];
  if (contactRatio < 1.2) warnings.push(`Profilüberdeckung ${contactRatio.toFixed(2).replace('.', ',')} ist niedrig (empfohlen ≥ 1,2).`);
  return { centerDistance: a, nominalDistance: mesh.nominal, ratio: g2.params.teeth / g1.params.teeth, contactRatio, warnings };
}

/** Baut zwei kämmende Räder; bei positiver Summe der Profilverschiebungen werden die Köpfe gekürzt. */
export function buildPair(p1: GearParams, p2: GearParams): [GearShape, GearShape] {
  const k = meshGeometry(p1.module, p1.pressureAngleDeg, p1.teeth, p1.shift ?? 0, p2.teeth, p2.shift ?? 0).tipShortening;
  return [buildGear({ ...p1, tipShortening: k }), buildGear({ ...p2, tipShortening: k })];
}
