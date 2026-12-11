import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildGear, buildPair, meshGeometry, minShift, pairInfo, suggestShift, toothHalfAngle, type GearParams, type Point } from '../src/gear';
import { buildTrain, shaftRotations } from '../src/train';
import { itemHelix, planetScene, rackScene, ringScene, trainScene } from '../src/scene';
import { toProfile } from '../src/profile';
import { gearGeometry, helixAt, stackedGearsToStl } from '../src/export/stl';

function inside(pt: Point, poly: Point[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
const place = (pts: Point[], rot: number, dx: number, dy: number): Point[] =>
  pts.map(([x, y]) => [dx + x * Math.cos(rot) - y * Math.sin(rot), dy + x * Math.sin(rot) + y * Math.cos(rot)]);

const common = { module: 2, pressureAngleDeg: 20, backlash: 0.1, clearance: 0.25 };
const base: GearParams = { ...common, teeth: 12, bore: 0 };

describe('Profilverschiebung', () => {
  it('Vorschlag und Grenzwerte', () => {
    expect(minShift(17, 20)).toBeCloseTo(1 - (17 * Math.sin((20 * Math.PI) / 180) ** 2) / 2);
    expect(suggestShift(12, 20)).toBeCloseTo(0.3);
    expect(suggestShift(8, 20)).toBeCloseTo(0.55);
    expect(suggestShift(30, 20)).toBe(0);
  });

  it('Maße und Zahndicke des verschobenen Rads', () => {
    const g = buildGear({ ...base, backlash: 0, shift: 0.3, flankSteps: 200 });
    expect(g.dims.tipRadius).toBeCloseTo(12 + 2 * 1.3);
    expect(g.dims.rootRadius).toBeCloseTo(12 - 2 * 0.95);
    const s = 2 * toothHalfAngle(g.form, 12) * 12;
    expect(s).toBeCloseTo(Math.PI + 2 * 0.3 * 2 * Math.tan((20 * Math.PI) / 180), 6);
  });

  it('Achsabstand nach DIN 3992', () => {
    expect(meshGeometry(2, 20, 12, 0.3, 24, -0.3).centerDistance).toBeCloseTo(36);
    const m = meshGeometry(2, 20, 12, 0.5, 24, 0.5);
    expect(m.centerDistance).toBeGreaterThan(36);
    expect(m.centerDistance).toBeLessThan(38);
    expect(m.tipShortening).toBeGreaterThan(0);
    // Kontrolle: inv α_w = inv α + 2·(x1+x2)·tan α/(z1+z2)
    const inv = (a: number) => Math.tan(a) - a;
    const aw = Math.acos((36 * Math.cos((20 * Math.PI) / 180)) / m.centerDistance);
    expect(inv(aw)).toBeCloseTo(inv((20 * Math.PI) / 180) + (2 * Math.tan((20 * Math.PI) / 180)) / 36, 9);
  });

  it('Unterschnitt-Warnung verschwindet mit Vorschlag', () => {
    const [a, b] = [buildGear(base), buildGear({ ...base, teeth: 30 })];
    expect(pairInfo(a, b).warnings.join()).toMatch(/Unterschnitt.*x = 0,3/);
    const [c, d] = buildPair({ ...base, shift: 0.3 }, { ...base, teeth: 30 });
    expect(pairInfo(c, d).warnings).toEqual([]);
  });

  it('warnt bei spitzem Zahnkopf', () => {
    const [a, b] = buildPair({ ...base, teeth: 8, shift: 1.2 }, { ...base, teeth: 30 });
    expect(pairInfo(a, b).warnings.join()).toMatch(/spitz/);
  });

  it.each([
    [10, 0.45, 20, 0],
    [12, 0.5, 24, 0.5],
    [9, 0.5, 15, 0.4],
  ])('Paar z1=%i x1=%f / z2=%i x2=%f kämmt ohne Durchdringung', { timeout: 30000 }, (z1, x1, z2, x2) => {
    const t = buildTrain({ common: { ...common, flankSteps: 30 } as typeof common, input: { teeth: z1, bore: 0, shift: x1 }, stages: [{ pinionTeeth: 0, gearTeeth: z2, bore: 0, angleDeg: 0, gearShift: x2 }] });
    const [g1, g2] = t.gears.map((g) => g.gear);
    const a = t.stages[0].info.centerDistance;
    // Kopfspiel bleibt erhalten
    expect(a - g1.dims.tipRadius - g2.dims.rootRadius).toBeGreaterThan(0.25 * 2 - 1e-6);
    for (let k = 0; k < 16; k++) {
      const r = shaftRotations(t, (k / 16) * ((2 * Math.PI) / z1));
      const p1 = place(g1.outline, r[0], 0, 0);
      const p2 = place(g2.outline, r[1], a, 0);
      expect(p2.filter((p) => inside(p, p1)).length + p1.filter((p) => inside(p, p2)).length).toBe(0);
    }
  });

  it('Zahnstange: verschobenes Ritzel mit 10 Zähnen läuft frei', { timeout: 30000 }, () => {
    const c = { ...common, flankSteps: 30 } as typeof common;
    const bad = rackScene({ common: c, pinion: { teeth: 10, bore: 0 }, rack: { teeth: 12, back: 6 } });
    expect(bad.warnings.join()).toMatch(/Unterschnitt/);
    const sc = rackScene({ common: c, pinion: { teeth: 10, bore: 0, shift: 0.45 }, rack: { teeth: 12, back: 6 } });
    expect(sc.warnings).toEqual([]);
    expect(sc.items[1].y).toBeCloseTo(10 + 0.9);
    const rackPts = toProfile(sc.items[0].shape).outline;
    for (let k = 0; k < 30; k++) {
      const pose = sc.pose(k * 0.37)[1];
      const p = place(sc.pinion.outline, pose.rot, sc.items[1].x + pose.dx, sc.items[1].y);
      expect(p.filter((q) => inside(q, rackPts)).length + rackPts.filter((q) => inside(q, p)).length).toBe(0);
    }
  });

  it('Hohlrad: Ritzel und Hohlrad mit gleicher Verschiebung', { timeout: 30000 }, () => {
    const c = { ...common, flankSteps: 30 } as typeof common;
    const sc = ringScene({ common: c, pinion: { teeth: 10, bore: 0, shift: 0.45 }, ring: { teeth: 30, rim: 5 } });
    expect(sc.warnings.filter((w) => /stoßen|streifen|Unterschnitt/.test(w)), sc.warnings.join()).toEqual([]);
    expect(sc.items[1].x).toBeCloseTo(20);
    const hole = toProfile(sc.items[0].shape).inner[0];
    for (let k = 0; k < 12; k++) {
      const [pr, pp] = sc.pose((k / 12) * ((2 * Math.PI) / 10));
      const h = place(hole, pr.rot, 0, 0);
      const p = place(sc.pinion.outline, pp.rot, 20, 0);
      const near = h.filter(([x, y]) => Math.hypot(x - 20, y) < sc.pinion.dims.tipRadius + 1);
      expect(p.filter((q) => !inside(q, h)).length + near.filter((q) => inside(q, p)).length).toBe(0);
    }
  });

  it('Planetengetriebe: Sonne +x, Planeten und Hohlrad −x', () => {
    const sc = planetScene({ common, sun: { teeth: 12, bore: 5, shift: 0.3 }, planet: { teeth: 24, bore: 3, count: 3 }, ringRim: 5, carrierBore: 5, fixed: 'ring' }, true);
    expect(sc.gearbox.planet.params.shift).toBeCloseTo(-0.3);
    expect(sc.gearbox.centerDistance).toBeCloseTo(36);
    expect(sc.warnings.filter((w) => /stoßen|streifen|Unterschnitt|spitz/.test(w)), sc.warnings.join()).toEqual([]);
  });
});

describe('Schräg- und Pfeilverzahnung', () => {
  const g = buildGear({ ...base, teeth: 20 });
  const item = trainScene(buildTrain({ common, input: { teeth: 20, bore: 0 }, stages: [{ pinionTeeth: 0, gearTeeth: 30, bore: 0, angleDeg: 0 }] }), false).items;

  it('kämmende Außenräder haben entgegengesetzte Steigung, gleiche Umfangsverschiebung', () => {
    const h1 = itemHelix(item[0], { style: 'helical', angleDeg: 20 })!;
    const h2 = itemHelix(item[1], { style: 'helical', angleDeg: 20 })!;
    expect(Math.sign(h1.rate)).toBe(-Math.sign(h2.rate));
    expect(h1.rate * 20).toBeCloseTo(-h2.rate * 30);
    expect(h1.rate * 20).toBeCloseTo(Math.tan((20 * Math.PI) / 180));
    expect(itemHelix(item[0], { style: 'straight', angleDeg: 20 })).toBeUndefined();
  });

  it('Kontur wird über die Höhe verdreht, Pfeil kehrt in der Mitte um', () => {
    const t = 10;
    const rate = Math.tan((20 * Math.PI) / 180) / 20;
    for (const herringbone of [false, true]) {
      const geo = gearGeometry(g, t, { rate, shear: false, herringbone });
      const pos = geo.getAttribute('position');
      // Kopfpunkte oben: Winkel gegenüber unten um helixAt verdreht
      const topAngle = helixAt({ rate, shear: false, herringbone }, t, t);
      expect(topAngle).toBeCloseTo(herringbone ? 0 : rate * t);
      const v = new THREE.Vector3();
      let maxR = 0;
      for (let i = 0; i < pos.count; i++) maxR = Math.max(maxR, v.fromBufferAttribute(pos, i).setZ(0).length());
      expect(maxR).toBeCloseTo(g.dims.tipRadius, 3);
    }
    expect(helixAt({ rate: 1, shear: false, herringbone: true }, 5, 10)).toBeCloseTo(5);
    expect(helixAt({ rate: 1, shear: false, herringbone: true }, 8, 10)).toBeCloseTo(2);
  });

  it('STL mit Doppelrad und Schrägverzahnung', () => {
    const helix = { rate: 0.02, shear: false, herringbone: false };
    const buf = stackedGearsToStl([g, buildGear({ ...base, teeth: 30 })], [0, 1], 6, [helix, { ...helix, rate: -0.01 }]);
    const n = new DataView(buf).getUint32(80, true);
    expect(n).toBeGreaterThan(1000);
    expect(buf.byteLength).toBe(84 + 50 * n);
  });

  it('Zahnstange wird geschert, Träger bleibt gerade', () => {
    const rs = rackScene({ common, pinion: { teeth: 18, bore: 0 }, rack: { teeth: 10, back: 6 } });
    const h = itemHelix(rs.items[0], { style: 'herringbone', angleDeg: 30 })!;
    expect(h.shear).toBe(true);
    expect(h.rate).toBeCloseTo(Math.tan(Math.PI / 6));
    const ps = planetScene({ common, sun: { teeth: 12, bore: 5 }, planet: { teeth: 12, bore: 3, count: 3 }, ringRim: 5, carrierBore: 5, fixed: 'ring' }, true);
    const carrier = ps.items.find((it) => it.label === 'Planetenträger')!;
    expect(itemHelix(carrier, { style: 'helical', angleDeg: 20 })).toBeUndefined();
    // Planeten und Hohlrad drehen gleichsinnig, Sonne gegenläufig
    const [ring, sun, planet] = ps.items.map((it) => itemHelix(it, { style: 'helical', angleDeg: 20 })!);
    expect(Math.sign(ring.rate)).toBe(Math.sign(planet.rate));
    expect(Math.sign(sun.rate)).toBe(-Math.sign(planet.rate));
  });
});
