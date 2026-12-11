/**
 * Hohlrad (Innenverzahnung) und Eingriff mit einem Ritzel.
 * Die Zahnlücke eines Hohlrads hat genau die Form eines Außenzahns. Die Innenkontur wird deshalb
 * wie ein Außenrad erzeugt, dessen „Zähne“ die Lücken des Hohlrads sind.
 */
import { gearWarnings, makeToothForm, toothDepth, toothOutline, type GearShape, type ToothForm } from './gear';
import { circlePoints, type Profile } from './profile';

export interface RingParams {
  module: number;
  pressureAngleDeg: number;
  /** Flankenspiel in mm (macht die Lücken auf dem Teilkreis entsprechend breiter) */
  backlash: number;
  clearance: number;
  teeth: number;
  /** Wandstärke außerhalb des Zahnfußes in mm */
  rim: number;
  /**
   * Profilverschiebung x. Das Hohlrad bekommt dieselbe Verschiebung wie das Ritzel,
   * dann bleibt der Achsabstand (r_Hohlrad − r_Ritzel) unverändert.
   */
  shift?: number;
  flankSteps?: number;
}

export interface RingGear {
  params: RingParams;
  pitchRadius: number;
  baseRadius: number;
  /** Kopfkreis (innen, kleinster Radius der Zähne) */
  tipRadius: number;
  /** Fußkreis (außen, Grund der Lücken) */
  rootRadius: number;
  outerRadius: number;
  /** Form der Lücken */
  space: ToothForm;
  profile: Profile;
}

export function validateRing(p: RingParams): string[] {
  const e: string[] = [];
  if (!Number.isInteger(p.teeth) || p.teeth < 12 || p.teeth > 1000) e.push('Zähnezahl des Hohlrads muss eine ganze Zahl zwischen 12 und 1000 sein.');
  if (!(p.rim > 0)) e.push('Randstärke des Hohlrads muss größer als 0 sein.');
  return e;
}

export function buildRing(p: RingParams): RingGear {
  const errors = validateRing(p);
  if (errors.length) throw new Error(errors.join(' '));
  const m = p.module;
  const alpha = (p.pressureAngleDeg * Math.PI) / 180;
  const r = (m * p.teeth) / 2;
  const rb = r * Math.cos(alpha);
  const x = p.shift ?? 0;
  // Zahnköpfe innen nicht unter den Grundkreis ziehen: darunter gibt es keine Evolvente
  const tip = Math.max(r - m * (1 - x), rb);
  const space = makeToothForm(p.teeth, m, alpha, (Math.PI * m) / 2 + 2 * x * m * Math.tan(alpha) + p.backlash, r + m * (1 + p.clearance + x), tip);
  const outerRadius = space.tipRadius + p.rim;
  return {
    params: p,
    pitchRadius: r,
    baseRadius: rb,
    tipRadius: tip,
    rootRadius: space.tipRadius,
    outerRadius,
    space,
    profile: { kind: 'profile', outline: circlePoints(outerRadius), outerCircle: outerRadius, inner: [toothOutline(space, p.flankSteps ?? 12)], holes: [] },
  };
}

export interface RingPairInfo {
  centerDistance: number;
  /** Übersetzung z_Hohlrad / z_Ritzel (beide drehen in dieselbe Richtung) */
  ratio: number;
  contactRatio: number;
  /** größte Durchdringung beim Abrollen in mm (≤ 0: keine Berührung) */
  interference: number;
  warnings: string[];
}

/** Drehwinkel des Hohlrads, wenn das Ritzel (Achse bei (a, 0)) um `pinionAngle` gedreht ist. */
export function ringAngle(pinion: GearShape, ring: RingGear, pinionAngle: number): number {
  return (pinionAngle * pinion.params.teeth) / ring.params.teeth;
}

const fmt = (n: number) => String(+n.toFixed(2)).replace('.', ',');

/** Größte Durchdringung (mm) von Ritzel und Hohlrad, geprüft über eine Zahnteilung des Ritzels. */
function ringInterference(pinion: GearShape, ring: RingGear, a: number): number {
  let worst = -Infinity;
  const steps = 32;
  const z1 = pinion.params.teeth;
  const reach = pinion.dims.tipRadius + 1e-9;
  const holePts = ring.profile.inner[0].filter(([x, y]) => Math.hypot(x - a, y) < reach + ring.params.module * 3);
  for (let i = 0; i <= steps; i++) {
    const th = ((i / steps) * 2 * Math.PI) / z1;
    const psi = ringAngle(pinion, ring, th);
    const c = Math.cos(th), s = Math.sin(th);
    const cp = Math.cos(-psi), sp = Math.sin(-psi);
    // Ritzelpunkte im Material des Hohlrads? (Material = außerhalb der Lückenform)
    for (const [x, y] of pinion.outline) {
      const X = a + x * c - y * s, Y = x * s + y * c;
      worst = Math.max(worst, -toothDepth(ring.space, X * cp - Y * sp, X * sp + Y * cp));
    }
    // Hohlradpunkte im Ritzel?
    const cr = Math.cos(psi), sr = Math.sin(psi);
    for (const [x, y] of holePts) worst = Math.max(worst, toothDepth(pinion.form, x * cr - y * sr - a, x * sr + y * cr, th));
  }
  return worst;
}

export function ringPairInfo(pinion: GearShape, ring: RingGear): RingPairInfo {
  const m = pinion.params.module;
  const alpha = (pinion.params.pressureAngleDeg * Math.PI) / 180;
  const z1 = pinion.params.teeth, z2 = ring.params.teeth;
  const a = ring.pitchRadius - pinion.dims.pitchRadius;
  const warnings: string[] = [];
  if (z2 <= z1) {
    warnings.push('Das Hohlrad braucht mehr Zähne als das Ritzel.');
    return { centerDistance: a, ratio: z2 / z1, contactRatio: 0, interference: Infinity, warnings };
  }
  const l1 = Math.sqrt(pinion.dims.tipRadius ** 2 - pinion.dims.baseRadius ** 2);
  const l2 = Math.sqrt(ring.tipRadius ** 2 - ring.baseRadius ** 2);
  // Eingriffsbeginn am Zahnkopf des Hohlrads, höchstens bis zum Grundkreis-Tangentenpunkt des Ritzels
  const approach = Math.min(ring.pitchRadius * Math.sin(alpha) - l2, pinion.dims.pitchRadius * Math.sin(alpha));
  const contactRatio = (approach + l1 - pinion.dims.pitchRadius * Math.sin(alpha)) / (Math.PI * m * Math.cos(alpha));
  const interference = ringInterference(pinion, ring, a);
  if (interference > 0.05 * m) {
    warnings.push(
      `Ritzel und Hohlrad stoßen beim Drehen aneinander (bis ${fmt(interference)} mm), das Getriebe würde klemmen. ` +
        `Abhilfe: Zähnezahlen weiter auseinander wählen (Hohlrad mindestens 8 Zähne mehr als das Ritzel), Profilverschiebung, mehr Flankenspiel oder einen größeren Eingriffswinkel.`,
    );
  } else if (interference > 0.02 * m) {
    warnings.push(`Ritzel und Hohlrad streifen sich leicht (bis ${fmt(interference)} mm). Etwas mehr Flankenspiel behebt das.`);
  }
  warnings.push(...gearWarnings(pinion, 'Ritzel'));
  if (contactRatio < 1.2) warnings.push(`Profilüberdeckung ${contactRatio.toFixed(2).replace('.', ',')} ist niedrig (empfohlen ≥ 1,2).`);
  return { centerDistance: a, ratio: z2 / z1, contactRatio, interference, warnings };
}
