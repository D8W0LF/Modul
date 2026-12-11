/**
 * Was die Oberfläche anzeigt und exportiert, unabhängig von der Art des Getriebes:
 * Teile mit Lage, Bewegung, Kennwerten, Warnungen, STL-Teilen und Zuschnittteilen.
 */
import { buildGear, type GearShape } from './gear';
import type { Helix } from './export/stl';
import { buildRack, rackPairInfo, rackPinionAngle, type Rack } from './rack';
import { buildRing, ringAngle, ringPairInfo, type RingGear } from './ring';
import { plateProfile, shaftRotations, trainPlate, type GearTrain, type CommonParams } from './train';
import { toProfile, bounds, type Bounds, type Profile, type Shape } from './profile';
import type { Plate } from './train';
import { applyFeatures, boreInfo, NO_FEATURES, type FeatureSettings, type GearFeatureSpec } from './hub';
import { buildPlanet, carrierPlate, planetPose, PART_NAMES, type PlanetGearbox, type PlanetParams } from './planet';

export interface SceneItem {
  shape: Shape;
  /** Lage des Teil-Ursprungs (Zahnradmitte) in Ruhelage */
  x: number;
  y: number;
  layer: number;
  label: string;
  /** Kennzeichen zum Erkennen der Drehung zeichnen (nur Zahnräder) */
  mark: boolean;
  /** Teilkreis (gestrichelt) bzw. Teillinie der Zahnstange */
  pitch?: { circle: number } | { line: [number, number] };
  /** Nicht in der 2D-Vorschau zeigen (in 3D nur, wenn es eine Platte ist) */
  hidden?: boolean;
  /** Halte- oder Trägerplatte: in 3D halbtransparent und per Schalter ausblendbar */
  plate?: boolean;
  /** eigene Farbe statt der Radfarbe (z. B. grau für den Träger) */
  color?: string;
  /** Richtung der Schrägverzahnung: +1 oder −1 (kämmende Außenräder haben entgegengesetzte Richtung) */
  hand?: 1 | -1;
}

export type ToothStyle = 'straight' | 'helical' | 'herringbone';
export interface HelixSettings {
  style: ToothStyle;
  /** Schrägungswinkel β in Grad */
  angleDeg: number;
}

/**
 * Verdrehung eines Teils über die Höhe für Schräg- und Pfeilverzahnung.
 * Zahnräder (Teilkreis) werden verdreht: tan β / r Radiant je mm. Die Zahnstange wird geschert: tan β mm je mm.
 * Teile ohne Verzahnung (Träger) bleiben gerade.
 */
export function itemHelix(it: SceneItem, h: HelixSettings): Helix | undefined {
  if (h.style === 'straight' || !(h.angleDeg > 0) || !it.pitch) return undefined;
  const t = Math.tan((h.angleDeg * Math.PI) / 180) * (it.hand ?? 1);
  const herringbone = h.style === 'herringbone';
  return 'circle' in it.pitch ? { rate: t / it.pitch.circle, shear: false, herringbone } : { rate: t, shear: true, herringbone };
}

export interface Pose {
  /** Drehung um den Teil-Ursprung */
  rot: number;
  /** Verschiebung gegenüber der Ruhelage */
  dx: number;
  dy: number;
}

export interface StlPart {
  label: string;
  title: string;
  file: string;
  /** Indizes in `items` (mehrere = übereinander gestapelt, ein Teil) */
  items: number[];
}

export interface Scene {
  items: SceneItem[];
  pose(angle: number): Pose[];
  /** Bereich, den alle Teile während der Bewegung überstreichen */
  bounds: Bounds;
  /** Schlüssel, der sich ändert, wenn sich die Anordnung grundlegend ändert (Kamera neu ausrichten) */
  layoutKey: string;
  info: string[][];
  warnings: string[];
  stl: StlPart[];
  cut: { shapes: Shape[]; plate?: Plate };
  name: string;
  /** Welle(n) beschriften */
  shaftLabels: { x: number; y: number; text: string }[];
  /** Fehler aus Bohrungsform/Nabe/Speichen (Export gesperrt) */
  errors: string[];
  /** Wellen für die 3D-Vorschau (Radius in mm); gehen durch alle Ebenen, mit den Platten ein-/ausgeblendet */
  shafts3d?: { x: number; y: number; r: number }[];
}

const dec = (n: number, d = 2) => n.toFixed(d).replace('.', ',');
export const mm = (n: number) => dec(n) + ' mm';
const prefix = (m: number) => `m${m}`.replace('.', '-');

function itemBounds(items: SceneItem[]): Bounds {
  const b: Bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const it of items) {
    if (it.hidden) continue;
    let ib: Bounds;
    if ('kind' in it.shape && !it.mark) {
      const pb = bounds(it.shape.outline);
      ib = { minX: it.x + pb.minX, maxX: it.x + pb.maxX, minY: it.y + pb.minY, maxY: it.y + pb.maxY };
    } else {
      const r = 'kind' in it.shape ? Math.max(...it.shape.outline.map(([x, y]) => Math.hypot(x, y))) : it.shape.dims.tipRadius;
      ib = { minX: it.x - r, maxX: it.x + r, minY: it.y - r, maxY: it.y + r };
    }
    b.minX = Math.min(b.minX, ib.minX); b.minY = Math.min(b.minY, ib.minY);
    b.maxX = Math.max(b.maxX, ib.maxX); b.maxY = Math.max(b.maxY, ib.maxY);
  }
  return b;
}

const gearItem = (g: GearShape, x: number, y: number, layer: number, label: string, hand: 1 | -1 = 1): SceneItem => ({
  shape: g, x, y, layer, label, mark: true, pitch: { circle: g.dims.pitchRadius }, hand,
});

const xs = (g: GearShape) => dec(g.params.shift ?? 0);
const shifted = (...g: GearShape[]) => g.some((x) => (x.params.shift ?? 0) !== 0);

/** Farbe der Halte- und Trägerplatten */
const PLATE_COLOR = '#9ca3af';
const CARRIER_COLOR = PLATE_COLOR;


// ---------- Bohrung, Nabe, Speichen ----------
interface FeatureTarget {
  gear: GearShape;
  label: string;
  /** Bohrungsform und Nabe anwenden (Antriebsrad bzw. alle Räder) */
  shaft: boolean;
  /** Nabe darauf setzen (oberstes Rad der Welle) */
  hub: boolean;
}

/** Wendet die Einstellungen auf mehrere Räder an; gleiche Räder werden nur einmal gemeldet. */
function withFeatures(fs: FeatureSettings, targets: FeatureTarget[]) {
  const errors: string[] = [];
  const warnings: string[] = [];
  const tight: string[] = [];
  const gears = targets.map((t) => {
    const spec: GearFeatureSpec = {
      boreKind: t.shaft ? fs.boreKind : 'round',
      flatDepth: fs.flatDepth,
      hub: t.shaft && t.hub && fs.hub.diameter > 0 ? fs.hub : undefined,
      spokes: fs.spokes.count > 0 ? fs.spokes : undefined,
    };
    const r = applyFeatures(t.gear, spec, t.label);
    errors.push(...r.errors);
    warnings.push(...r.warnings);
    if (r.noRoomForSpokes) tight.push(t.label);
    return r.gear;
  });
  // Kleine Ritzel bleiben stillschweigend voll; Hinweis nur, wenn kein Rad Platz hat
  if (tight.length && tight.length === targets.length)
    warnings.push(
      targets.length === 1
        ? `Aussparungen: ${tight[0]} ist zu klein für Speichen und bleibt voll.`
        : 'Aussparungen: Die Räder sind zu klein für Speichen und bleiben voll. Kleinere Stegbreite oder weniger Speichen versuchen.',
    );
  return { gears, errors: [...new Set(errors)], warnings: [...new Set(warnings)] };
}

/** Kenntabellen-Zeilen zu Bohrungsform und Nabe */
function featureRows(fs: FeatureSettings, bores: number[]): string[][] {
  const rows: string[][] = [];
  for (const d of [...new Set(bores)].filter((d) => d > 0)) rows.push(...boreInfo(fs.boreKind, d, fs.flatDepth));
  if (fs.hub.diameter > 0) rows.push(['Nabe (nur 3D)', `Ø ${dec(fs.hub.diameter, 1)} × ${dec(fs.hub.height, 1)} mm` + (fs.hub.screw > 0 ? `, Loch Ø ${dec(fs.hub.screw, 1)}` : '')]);
  return rows;
}

/** Ragt eine Nabe in ein Rad einer höheren Ebene auf einer anderen Welle? */
function hubCollisions(items: SceneItem[], thickness: number): string[] {
  const out: string[] = [];
  for (const it of items) {
    const hub = 'kind' in it.shape ? undefined : it.shape.features?.hub;
    if (!hub) continue;
    const top = it.layer + 1 + Math.ceil(hub.height / thickness - 1e-9);
    for (const o of items) {
      if (o === it || o.plate || o.layer <= it.layer || o.layer >= top) continue;
      if (Math.hypot(o.x - it.x, o.y - it.y) < 1e-6) continue;
      const r = 'kind' in o.shape ? Math.max(...o.shape.outline.map(([x, y]) => Math.hypot(x, y))) : o.shape.dims.tipRadius;
      if (Math.hypot(o.x - it.x, o.y - it.y) < r + hub.radius) out.push(`Die Nabe von ${it.label} stößt an ${o.label} in der Ebene darüber. Nabe kleiner/niedriger machen oder die Richtung einer Stufe ändern.`);
    }
  }
  return out;
}

// ---------- Stirnräder / mehrstufig ----------
export function trainScene(t: GearTrain, withPlate: boolean, fs: FeatureSettings = NO_FEATURES, thickness = 1): Scene {
  const topLayer = t.shafts.map((s) => Math.max(...s.gears.map((i) => t.gears[i].layer)));
  const feat = withFeatures(fs, t.gears.map((g) => ({
    gear: g.gear, label: g.label, shaft: fs.scope === 'all' || g.shaft === 0, hub: g.layer === topLayer[g.shaft],
  })));
  t = { ...t, gears: t.gears.map((g, i) => ({ ...g, gear: feat.gears[i] })) };
  // treibendes Rad jeder Stufe rechtssteigend, getriebenes linkssteigend
  const driven = new Set(t.stages.map((s) => s.driven));
  const items = t.gears.map((g, i) => gearItem(g.gear, t.shafts[g.shaft].x, t.shafts[g.shaft].y, g.layer, g.label, driven.has(i) ? -1 : 1));
  const g = t.gears;
  const rows: string[][] = [];
  if (t.stages.length === 0) {
    const d = g[0].gear.dims;
    rows.push(['', 'Rad 1'], ['Teilkreis Ø', mm(2 * d.pitchRadius)], ['Kopfkreis Ø', mm(2 * d.tipRadius)], ['Fußkreis Ø', mm(2 * d.rootRadius)]);
    if (shifted(g[0].gear)) rows.push(['Profilverschiebung x', xs(g[0].gear)]);
  } else if (t.stages.length === 1) {
    const [a, b] = [g[0].gear.dims, g[1].gear.dims];
    const st = t.stages[0].info;
    rows.push(
      ['', 'Rad 1', 'Rad 2'],
      ['Teilkreis Ø', mm(2 * a.pitchRadius), mm(2 * b.pitchRadius)],
      ['Kopfkreis Ø', mm(2 * a.tipRadius), mm(2 * b.tipRadius)],
      ['Fußkreis Ø', mm(2 * a.rootRadius), mm(2 * b.rootRadius)],
      ...(shifted(g[0].gear, g[1].gear) ? [['Profilverschiebung x', xs(g[0].gear), xs(g[1].gear)]] : []),
      ['Achsabstand', mm(st.centerDistance) + (Math.abs(st.centerDistance - st.nominalDistance) > 0.005 ? ` (ohne Verschiebung ${mm(st.nominalDistance)})` : '')],
      ['Übersetzung', `1 : ${dec(st.ratio, 3)}`],
      ['Profilüberdeckung', dec(st.contactRatio)],
    );
  } else {
    rows.push(['Stufe', 'Zähne', 'Achsabst.', 'Übers.']);
    t.stages.forEach((st, k) =>
      rows.push([
        String(k + 1),
        [g[st.driver].gear, g[st.driven].gear].map((x) => String(x.params.teeth) + (shifted(x) ? ` (x ${xs(x)})` : '')).join(' → '),
        mm(st.info.centerDistance),
        `1 : ${dec(st.info.ratio)}`,
      ]),
    );
    rows.push(['Gesamtübersetzung', `1 : ${dec(t.totalRatio, 3)}`]);
    rows.push(['Abtrieb dreht', t.outputReversed ? 'entgegen dem Antrieb' : 'wie der Antrieb']);
    const last = t.shafts[t.shafts.length - 1];
    rows.push(['Abstand An-/Abtriebswelle', mm(Math.hypot(last.x, last.y))]);
    rows.push(['Kleinste Profilüberdeckung', dec(Math.min(...t.stages.map((s) => s.info.contactRatio)))]);
  }
  rows.push(...featureRows(fs, fs.scope === 'all' ? t.shafts.map((s) => s.bore) : [t.shafts[0].bore]));
  const multi = t.stages.length > 1;
  const pre = `zahnrad_${prefix(t.params.common.module)}`;
  // Halteplatten unter und über den Rädern (nur 3D und STL; in 2D würden sie alles verdecken)
  const plate = withPlate && t.stages.length > 0 ? trainPlate(t) : undefined;
  const iPlate = items.length;
  if (plate) {
    const shape = plateProfile(plate);
    for (const [layer, label] of [[-1, 'Halteplatte unten'], [t.stages.length, 'Halteplatte oben']] as const)
      items.push({ shape, x: 0, y: 0, layer, label, mark: false, hidden: true, plate: true, color: PLATE_COLOR });
  }
  const bounds = itemBounds(items);
  return {
    items,
    pose: (angle) => {
      const r = shaftRotations(t, angle);
      return items.map((_, i) => (i < t.gears.length ? { rot: r[t.gears[i].shaft], dx: 0, dy: 0 } : { rot: 0, dx: 0, dy: 0 }));
    },
    bounds,
    layoutKey: (plate ? 'train+plate:' : 'train:') + t.gears.map((x) => x.shaft).join() + t.stages.map((s) => s.angle).join(),
    info: rows,
    warnings: [
      ...t.warnings, ...feat.warnings, ...hubCollisions(items, thickness),
      ...(plate && items.some((it) => !('kind' in it.shape) && it.shape.features?.hub)
        ? ['Die Naben stehen über die Räder hinaus: Die obere Halteplatte um die Nabenhöhe höher setzen (längere Abstandshülsen).'] : []),
    ],
    errors: feat.errors,
    stl: t.shafts.map((s, j) => {
      const z = s.gears.map((i) => t.gears[i].gear.params.teeth);
      return {
        label: multi ? `STL Welle ${j + 1} (z${z.join('+')})` : `STL Rad ${j + 1}`,
        title: s.gears.length > 1 ? 'Doppelrad für den 3D-Druck: beide Räder als ein Teil' : 'Für 3D-Druck',
        file: `${pre}_${z.map((n) => `z${n}`).join('-')}.stl`,
        items: s.gears,
      };
    }).concat(plate ? [{ label: 'STL Halteplatte (2×)', title: 'Halteplatte mit Wellenbohrungen und M3-Löchern, 2-mal drucken', file: `${pre}_halteplatte.stl`, items: [iPlate] }] : []),
    cut: { shapes: t.gears.map((x) => x.gear), plate },
    name: `${pre}_${t.gears.map((x) => `z${x.gear.params.teeth}`).join('-')}`,
    shaftLabels: t.shafts.length < 3 ? [] : t.shafts.map((s, j) => ({ x: s.x, y: s.y, text: String(j + 1) })),
    shafts3d: plate ? t.shafts.filter((s) => s.bore > 0).map((s) => ({ x: s.x, y: s.y, r: s.bore / 2 })) : undefined,
  };
}

// ---------- Zahnstange + Ritzel ----------
export interface RackSceneParams {
  common: CommonParams;
  pinion: { teeth: number; bore: number; shift?: number };
  rack: { teeth: number; back: number };
}

export function rackScene(p: RackSceneParams, fs: FeatureSettings = NO_FEATURES): Scene & { rack: Rack; pinion: GearShape } {
  const feat = withFeatures(fs, [{ gear: buildGear({ ...p.common, ...p.pinion }), label: 'Ritzel', shaft: true, hub: true }]);
  const pinion = feat.gears[0];
  const rack = buildRack({ ...p.common, ...p.rack });
  const info = rackPairInfo(pinion, rack);
  const r1 = pinion.dims.pitchRadius;
  const travel = info.travelMax > info.travelMin;
  const mid = travel ? (info.travelMin + info.travelMax) / 2 : 0;
  const amp = travel ? (info.travelMax - info.travelMin) / 2 : 0;
  const items: SceneItem[] = [
    { shape: rack.profile, x: 0, y: 0, layer: 0, label: 'Zahnstange', mark: false, pitch: { line: [rack.xMin, rack.xMax] } },
    gearItem(pinion, mid, info.centerHeight, 0, 'Ritzel'),
  ];
  const b = itemBounds(items);
  b.minX = Math.min(b.minX, mid - amp - pinion.dims.tipRadius);
  b.maxX = Math.max(b.maxX, mid + amp + pinion.dims.tipRadius);
  const pre = `zahnstange_${prefix(p.common.module)}`;
  const length = rack.xMax - rack.xMin;
  return {
    rack,
    pinion,
    items,
    // Das Ritzel rollt auf der feststehenden Zahnstange hin und her.
    pose: (angle) => {
      const s = amp > 0 ? mid + amp * Math.sin((angle * r1) / amp) : mid;
      return [
        { rot: 0, dx: 0, dy: 0 },
        { rot: rackPinionAngle(pinion, s), dx: s - mid, dy: 0 },
      ];
    },
    bounds: b,
    layoutKey: 'rack',
    info: [
      ['', 'Ritzel'],
      ['Teilkreis Ø', mm(2 * r1)],
      ['Kopfkreis Ø', mm(2 * pinion.dims.tipRadius)],
      ['Fußkreis Ø', mm(2 * pinion.dims.rootRadius)],
      ...(shifted(pinion) ? [['Profilverschiebung x', xs(pinion)]] : []),
      ['', 'Zahnstange'],
      ['Länge', mm(length)],
      ['Höhe gesamt', mm(rack.tipY - rack.bottomY)],
      ['Zahnabstand (Teilung)', mm(rack.pitch)],
      ['', 'Zusammen'],
      ['Ritzelachse über Unterkante', mm(info.axisAboveBottom)],
      ['Weg je Ritzelumdrehung', mm(info.travelPerRev)],
      ['Nutzbarer Verfahrweg', mm(Math.max(0, info.travelMax - info.travelMin))],
      ['Profilüberdeckung', dec(info.contactRatio)],
      ...featureRows(fs, [p.pinion.bore]),
    ],
    warnings: [...info.warnings, ...feat.warnings],
    errors: feat.errors,
    stl: [
      { label: 'STL Ritzel', title: 'Für 3D-Druck', file: `${pre}_ritzel_z${p.pinion.teeth}.stl`, items: [1] },
      { label: 'STL Zahnstange', title: 'Für 3D-Druck', file: `${pre}_z${p.rack.teeth}.stl`, items: [0] },
    ],
    cut: { shapes: [pinion, rack.profile] },
    name: `${pre}_ritzel-z${p.pinion.teeth}_stange-z${p.rack.teeth}`,
    shaftLabels: [],
  };
}

// ---------- Hohlrad + Ritzel ----------
export interface RingSceneParams {
  common: CommonParams;
  pinion: { teeth: number; bore: number; shift?: number };
  ring: { teeth: number; rim: number };
}

export function ringScene(p: RingSceneParams, fs: FeatureSettings = NO_FEATURES): Scene & { ring: RingGear; pinion: GearShape } {
  const feat = withFeatures(fs, [{ gear: buildGear({ ...p.common, ...p.pinion }), label: 'Ritzel', shaft: true, hub: true }]);
  const pinion = feat.gears[0];
  // Hohlrad mit derselben Profilverschiebung wie das Ritzel: Achsabstand bleibt gleich
  const ring = buildRing({ ...p.common, ...p.ring, shift: p.pinion.shift ?? 0 });
  const info = ringPairInfo(pinion, ring);
  const a = info.centerDistance;
  const items: SceneItem[] = [
    { shape: ring.profile, x: 0, y: 0, layer: 0, label: 'Hohlrad', mark: true, pitch: { circle: ring.pitchRadius } },
    gearItem(pinion, a, 0, 0, 'Ritzel'),
  ];
  const pre = `hohlrad_${prefix(p.common.module)}`;
  return {
    ring,
    pinion,
    items,
    pose: (angle) => [
      { rot: ringAngle(pinion, ring, angle), dx: 0, dy: 0 },
      { rot: angle, dx: 0, dy: 0 },
    ],
    bounds: itemBounds(items),
    layoutKey: 'ring',
    info: [
      ['', 'Ritzel', 'Hohlrad'],
      ['Teilkreis Ø', mm(2 * pinion.dims.pitchRadius), mm(2 * ring.pitchRadius)],
      ['Kopfkreis Ø', mm(2 * pinion.dims.tipRadius), mm(2 * ring.tipRadius)],
      ['Fußkreis Ø', mm(2 * pinion.dims.rootRadius), mm(2 * ring.rootRadius)],
      ['Außen Ø', '', mm(2 * ring.outerRadius)],
      ...(shifted(pinion) ? [['Profilverschiebung x', xs(pinion), xs(pinion)]] : []),
      ['Achsabstand', mm(a)],
      ['Übersetzung', `1 : ${dec(info.ratio, 3)}`],
      ['Hohlrad dreht', 'wie das Ritzel'],
      ['Profilüberdeckung', dec(info.contactRatio)],
      ...featureRows(fs, [p.pinion.bore]),
    ],
    warnings: [...info.warnings, ...feat.warnings],
    errors: feat.errors,
    stl: [
      { label: 'STL Ritzel', title: 'Für 3D-Druck', file: `${pre}_ritzel_z${p.pinion.teeth}.stl`, items: [1] },
      { label: 'STL Hohlrad', title: 'Für 3D-Druck', file: `${pre}_z${p.ring.teeth}.stl`, items: [0] },
    ],
    cut: { shapes: [pinion, ring.profile] },
    name: `${pre}_ritzel-z${p.pinion.teeth}_hohlrad-z${p.ring.teeth}`,
    shaftLabels: [],
  };
}

// ---------- Planetengetriebe ----------
export function planetScene(p: PlanetParams, withCarrier: boolean, fs: FeatureSettings = NO_FEATURES): Scene & { gearbox: PlanetGearbox } {
  const g0 = buildPlanet(p);
  // Sonne: Bohrungsform und Nabe; Planeten drehen frei auf Achsen und bekommen nur Speichen
  const feat = withFeatures(fs, [
    { gear: g0.sun, label: 'Sonnenrad', shaft: true, hub: true },
    { gear: g0.planet, label: 'Planeten', shaft: false, hub: false },
  ]);
  const g = { ...g0, sun: feat.gears[0], planet: feat.gears[1] };
  const featWarnings = [...feat.warnings];
  const sunHub = g.sun.features?.hub;
  if (sunHub) {
    // Durchgang im Träger auf der Antriebsseite für die Nabe vergrößern
    const pass = 2 * sunHub.radius + 1;
    g.carrierIn = carrierPlate(g.carrierRadius, g.centerDistance, g.planetAngles, p.planet.bore, pass);
    if (pass / 2 + 1 > g.centerDistance - p.planet.bore / 2)
      featWarnings.push('Die Nabe des Sonnenrads reicht im Träger bis an die Planetenachsen. Kleinere Nabe wählen.');
  }
  const n = p.planet.count;
  const a = g.centerDistance;
  const items: SceneItem[] = [
    { shape: g.ring.profile, x: 0, y: 0, layer: 0, label: 'Hohlrad', mark: true, pitch: { circle: g.ring.pitchRadius }, hand: -1 },
    gearItem(g.sun, 0, 0, 0, 'Sonnenrad'),
    ...g.planetAngles.map((phi, k) => gearItem(g.planet, a * Math.cos(phi), a * Math.sin(phi), 0, `Planet ${k + 1}`, -1)),
    { shape: g.carrierOut, x: 0, y: 0, layer: -1, label: 'Planetenträger', mark: false, plate: true, color: CARRIER_COLOR },
    { shape: g.carrierIn, x: 0, y: 0, layer: 1, label: 'Planetenträger (Antriebsseite)', mark: false, hidden: true, plate: true, color: CARRIER_COLOR },
  ];
  const iCarrier = n + 2;
  const zs = p.sun.teeth, zp = p.planet.teeth, zr = g.ringTeeth;
  const pre = `planeten_${prefix(p.common.module)}`;
  const dir = g.ratio < 0 ? 'entgegen dem Antrieb' : 'wie der Antrieb';
  return {
    gearbox: g,
    items,
    pose: (angle) => {
      const ps = planetPose(g, angle);
      const rotCarrier = (phi: number) => ({ dx: a * (Math.cos(phi + ps.carrier) - Math.cos(phi)), dy: a * (Math.sin(phi + ps.carrier) - Math.sin(phi)) });
      return [
        { rot: ps.ring, dx: 0, dy: 0 },
        { rot: ps.sun, dx: 0, dy: 0 },
        ...g.planetAngles.map((phi, k) => ({ rot: ps.planets[k], ...rotCarrier(phi) })),
        { rot: ps.carrier, dx: 0, dy: 0 },
        { rot: ps.carrier, dx: 0, dy: 0 },
      ];
    },
    bounds: itemBounds(items),
    layoutKey: `planet:${n}`,
    info: [
      ['Maße in mm', 'Sonne', 'Planet', 'Hohlrad'],
      ['Zähne', String(zs), String(zp), String(zr)],
      ['Teilkreis Ø', dec(2 * g.sun.dims.pitchRadius), dec(2 * g.planet.dims.pitchRadius), dec(2 * g.ring.pitchRadius)],
      ['Kopfkreis Ø', dec(2 * g.sun.dims.tipRadius), dec(2 * g.planet.dims.tipRadius), dec(2 * g.ring.tipRadius)],
      ['Fußkreis Ø', dec(2 * g.sun.dims.rootRadius), dec(2 * g.planet.dims.rootRadius), dec(2 * g.ring.rootRadius)],
      ['Außen Ø', '', '', dec(2 * g.ring.outerRadius)],
      ...(shifted(g.sun) ? [['Profilverschiebung x', xs(g.sun), xs(g.planet), dec(g.ring.params.shift ?? 0)]] : []),
      ['Fest', PART_NAMES[p.fixed]],
      ['Antrieb', PART_NAMES[g.input]],
      ['Abtrieb', PART_NAMES[g.output]],
      ['Übersetzung', `1 : ${dec(Math.abs(g.ratio), 3)}`],
      ['Abtrieb dreht', dir],
      ['Achsabstand', mm(a)],
      ['Träger Ø', mm(2 * g.carrierRadius)],
      ['Planeten', `${n}, ${g.evenlySpaced ? 'gleichmäßig verteilt' : 'leicht versetzt'}`],
      ['Profilüberdeckung', `${dec(g.sunPlanet.contactRatio)} / ${dec(g.planetRing.contactRatio)}`],
      ...featureRows(fs, [p.sun.bore]),
    ],
    warnings: [...g.warnings, ...featWarnings],
    errors: feat.errors,
    stl: [
      { label: 'STL Sonnenrad', title: 'Für 3D-Druck', file: `${pre}_sonne_z${zs}.stl`, items: [1] },
      { label: `STL Planet (${n}× drucken)`, title: `Für 3D-Druck, ${n}-mal drucken`, file: `${pre}_planet_z${zp}.stl`, items: [2] },
      { label: 'STL Hohlrad', title: 'Für 3D-Druck', file: `${pre}_hohlrad_z${zr}.stl`, items: [0] },
      { label: 'STL Träger Abtrieb', title: 'Trägerplatte mit Bohrung für die Abtriebswelle', file: `${pre}_traeger_abtrieb.stl`, items: [iCarrier] },
      { label: 'STL Träger Antrieb', title: 'Trägerplatte mit Durchgang für die Sonnenwelle', file: `${pre}_traeger_antrieb.stl`, items: [iCarrier + 1] },
    ],
    cut: { shapes: [g.sun, ...Array(n).fill(g.planet), g.ring.profile, ...(withCarrier ? [g.carrierOut, g.carrierIn] : [])] },
    name: `${pre}_s${zs}-p${zp}x${n}-h${zr}`,
    shaftLabels: [],
  };
}

export { toProfile };
export type { Profile };
