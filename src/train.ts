/**
 * Mehrstufige Getriebe aus Stirnradpaaren. Jede Stufe besteht aus einem Ritzel auf der
 * vorhandenen Welle und einem Rad auf einer neuen Welle. Rad der Stufe k und Ritzel der
 * Stufe k+1 sitzen fest auf derselben Welle (Doppelrad) und liegen in benachbarten Ebenen.
 */
import { buildGear, buildPair, gearWarnings, pairInfo, validateGear, type GearParams, type GearShape, type PairInfo } from './gear';
import type { Profile } from './profile';

export const MAX_STAGES = 6;

export type CommonParams = Pick<GearParams, 'module' | 'pressureAngleDeg' | 'backlash' | 'clearance'>;

export interface StageParams {
  /** Zähne des Ritzels auf der vorhandenen Welle. Wird in Stufe 1 ignoriert (dort treibt Rad 1). */
  pinionTeeth: number;
  /** Zähne des Rads auf der neuen Welle */
  gearTeeth: number;
  /** Bohrung der neuen Welle in mm */
  bore: number;
  /** Richtung von der vorhandenen zur neuen Welle in Grad (0° = nach rechts, 90° = nach oben) */
  angleDeg: number;
  /** Profilverschiebung des Ritzels (in Stufe 1 ignoriert, dort gilt `input.shift`) und des Rads */
  pinionShift?: number;
  gearShift?: number;
}

export interface TrainParams {
  common: CommonParams;
  /** Rad 1 auf der Antriebswelle */
  input: { teeth: number; bore: number; shift?: number };
  /** 0 Stufen = einzelnes Zahnrad */
  stages: StageParams[];
}

export interface TrainGear {
  gear: GearShape;
  /** Index der Welle */
  shaft: number;
  /** Ebene (0 = unten); entspricht der Stufe, in der das Rad kämmt */
  layer: number;
  /** Bezeichnung für Meldungen, z. B. „Rad 2“ oder „Stufe 2, Ritzel“ */
  label: string;
}

export interface Shaft {
  x: number;
  y: number;
  bore: number;
  /** Indizes in `GearTrain.gears` */
  gears: number[];
}

export interface TrainStage {
  /** Index des treibenden und des getriebenen Rads in `GearTrain.gears` */
  driver: number;
  driven: number;
  /** Richtung der Verbindungslinie in Radiant */
  angle: number;
  info: PairInfo;
}

export interface GearTrain {
  params: TrainParams;
  gears: TrainGear[];
  shafts: Shaft[];
  stages: TrainStage[];
  /** Gesamtübersetzung n_an / n_ab (Produkt der Stufen) */
  totalRatio: number;
  /** true, wenn sich die Abtriebswelle entgegen der Antriebswelle dreht */
  outputReversed: boolean;
  warnings: string[];
}

const labels = (k: number, total: number) =>
  total === 1 ? { pinion: 'Rad 1', gear: 'Rad 2' } : { pinion: k === 0 ? 'Rad 1' : `Stufe ${k + 1}, Ritzel`, gear: `Stufe ${k + 1}, Rad` };

const fmt = (n: number) => String(+n.toFixed(2)).replace('.', ',');

export function validateTrain(p: TrainParams): string[] {
  const errors: string[] = [];
  const n = p.stages.length;
  if (n > MAX_STAGES) errors.push(`Höchstens ${MAX_STAGES} Stufen.`);
  const check = (label: string, teeth: number, bore: number, shift = 0) =>
    errors.push(...validateGear({ ...p.common, teeth, bore, shift }).map((e) => `${label}: ${e}`));
  check(n === 0 ? 'Rad 1' : labels(0, n).pinion, p.input.teeth, p.input.bore, p.input.shift);
  p.stages.forEach((s, k) => {
    const l = labels(k, n);
    if (k > 0) {
      // Ritzel sitzt auf derselben Welle wie das Rad der vorigen Stufe → deren Bohrung
      check(l.pinion, s.pinionTeeth, p.stages[k - 1].bore, s.pinionShift);
    }
    check(l.gear, s.gearTeeth, s.bore, s.gearShift);
    if (!Number.isFinite(s.angleDeg)) errors.push(`Stufe ${k + 1}: Richtung muss eine Zahl sein.`);
  });
  // Doppelte Meldungen (z. B. gleiche Welle) zusammenfassen
  return [...new Set(errors)];
}

export function buildTrain(p: TrainParams): GearTrain {
  const errors = validateTrain(p);
  if (errors.length) throw new Error(errors.join(' '));
  const n = p.stages.length;
  const gears: TrainGear[] = [];
  const shafts: Shaft[] = [];
  const stages: TrainStage[] = [];
  shafts.push({ x: 0, y: 0, bore: p.input.bore, gears: [] });
  const inputParams: GearParams = { ...p.common, teeth: p.input.teeth, bore: p.input.bore, shift: p.input.shift ?? 0 };
  if (n === 0) {
    gears.push({ gear: buildGear(inputParams), shaft: 0, layer: 0, label: labels(0, n).pinion });
    shafts[0].gears.push(0);
  }
  let totalRatio = 1;
  p.stages.forEach((s, k) => {
    const l = labels(k, n);
    const pinionParams: GearParams = k === 0 ? inputParams : { ...p.common, teeth: s.pinionTeeth, bore: shafts[k].bore, shift: s.pinionShift ?? 0 };
    const [pinion, g] = buildPair(pinionParams, { ...p.common, teeth: s.gearTeeth, bore: s.bore, shift: s.gearShift ?? 0 });
    gears.push({ gear: pinion, shaft: k, layer: k, label: l.pinion });
    const driver = gears.length - 1;
    shafts[k].gears.push(driver);
    const angle = (s.angleDeg * Math.PI) / 180;
    const info = pairInfo(pinion, g);
    const from = shafts[k];
    shafts.push({ x: from.x + info.centerDistance * Math.cos(angle), y: from.y + info.centerDistance * Math.sin(angle), bore: s.bore, gears: [] });
    gears.push({ gear: g, shaft: k + 1, layer: k, label: l.gear });
    shafts[k + 1].gears.push(gears.length - 1);
    stages.push({ driver, driven: gears.length - 1, angle, info });
    totalRatio *= info.ratio;
  });

  const warnings: string[] = [];
  stages.forEach((st, k) => {
    const prefix = n > 1 ? `Stufe ${k + 1}: ` : '';
    for (const w of st.info.warnings) {
      // „Rad 1/Rad 2“ aus pairInfo durch die echten Bezeichnungen ersetzen; die nennen die Stufe schon
      if (w.startsWith('Rad 1')) warnings.push(gears[st.driver].label + w.slice(5));
      else if (w.startsWith('Rad 2')) warnings.push(gears[st.driven].label + w.slice(5));
      else warnings.push(prefix + w);
    }
  });
  if (n === 0) warnings.push(...gearWarnings(gears[0].gear, 'Rad 1'));
  warnings.push(...collisionWarnings(gears, shafts));

  return { params: p, gears, shafts, stages, totalRatio, outputReversed: n % 2 === 1, warnings };
}

/**
 * Prüft, ob eine Welle (Achse mit Bohrungsdurchmesser, mindestens 1 mm) durch ein fremdes Rad läuft.
 * Die Achsen gehen durch alle Ebenen, Räder verschiedener Ebenen berühren sich dagegen nicht.
 */
function collisionWarnings(gears: TrainGear[], shafts: Shaft[]): string[] {
  const out: string[] = [];
  shafts.forEach((sh, j) => {
    const axle = Math.max(sh.bore / 2, 0.5);
    for (const g of gears) {
      if (g.shaft === j) continue;
      const other = shafts[g.shaft];
      const dist = Math.hypot(sh.x - other.x, sh.y - other.y);
      if (dist < 1e-6) {
        out.push(`Welle ${j + 1} liegt auf derselben Achse wie Welle ${g.shaft + 1}. Das geht nur, wenn sich die Räder frei auf einer gemeinsamen Achse drehen.`);
      } else if (dist < g.gear.dims.tipRadius + axle) {
        out.push(`Welle ${j + 1} läuft durch ${g.label}. Ändere die Richtung einer Stufe, damit die Welle am Rad vorbeigeht (Abstand jetzt ${fmt(dist)} mm, nötig mindestens ${fmt(g.gear.dims.tipRadius + axle)} mm).`);
      }
    }
  });
  return [...new Set(out)];
}

/**
 * Drehwinkel jeder Welle, so dass alle Stufen kämmen.
 * `inputAngle` ist der Winkel der Antriebswelle. Zahn 0 jedes Rads liegt im Radsystem bei 0°.
 */
export function shaftRotations(t: GearTrain, inputAngle: number): number[] {
  const rot = [inputAngle];
  for (const st of t.stages) {
    const z1 = t.gears[st.driver].gear.params.teeth;
    const z2 = t.gears[st.driven].gear.params.teeth;
    const theta = rot[t.gears[st.driver].shaft];
    const phi = st.angle;
    rot.push(phi + Math.PI + Math.PI / z2 - ((theta - phi) * z1) / z2);
  }
  return rot;
}

/** Halteplatte: Rechteck um alle Räder mit Bohrungen für die Wellen und vier Befestigungslöchern (M3). */
export interface Plate {
  width: number;
  height: number;
  /** Lage der linken unteren Ecke im Getriebe (Welle 1 liegt bei 0, 0) */
  x: number;
  y: number;
  /** Lochmittelpunkte relativ zur linken unteren Ecke */
  holes: { cx: number; cy: number; r: number }[];
}

export function trainPlate(t: GearTrain, margin = 8, mountHole = 3.2, mountInset = 5): Plate {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const g of t.gears) {
    const s = t.shafts[g.shaft];
    const r = g.gear.dims.tipRadius;
    minX = Math.min(minX, s.x - r); maxX = Math.max(maxX, s.x + r);
    minY = Math.min(minY, s.y - r); maxY = Math.max(maxY, s.y + r);
  }
  minX -= margin; minY -= margin; maxX += margin; maxY += margin;
  const width = maxX - minX;
  const height = maxY - minY;
  const holes = t.shafts.filter((s) => s.bore > 0).map((s) => ({ cx: s.x - minX, cy: s.y - minY, r: s.bore / 2 }));
  const m = mountHole / 2;
  for (const [cx, cy] of [[mountInset, mountInset], [width - mountInset, mountInset], [width - mountInset, height - mountInset], [mountInset, height - mountInset]])
    holes.push({ cx, cy, r: m });
  return { width, height, x: minX, y: minY, holes };
}

/** Halteplatte als Bauteil in Getriebekoordinaten (für 3D-Vorschau und STL). */
export function plateProfile(p: Plate): Profile {
  const { x, y, width: w, height: h } = p;
  return {
    kind: 'profile',
    outline: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]],
    inner: [],
    holes: p.holes.map((c) => ({ cx: x + c.cx, cy: y + c.cy, r: c.r })),
  };
}
