import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildGear, type GearShape } from '../src/gear';
import { applyFeatures, FEATURE_ANGLE, keySize, NO_FEATURES, type FeatureSettings } from '../src/hub';
import { toProfile } from '../src/profile';
import { signedArea } from '../src/offset';
import { layoutForCutting } from '../src/export/layout';
import { gearGeometry } from '../src/export/stl';
import { trainScene } from '../src/scene';
import { buildTrain } from '../src/train';

const common = { module: 2, pressureAngleDeg: 20, backlash: 0.1, clearance: 0.25 };
const gear = (teeth: number, bore: number) => buildGear({ ...common, teeth, bore });
const dir = [Math.cos(FEATURE_ANGLE), Math.sin(FEATURE_ANGLE)];

/** Jede Kante (nach Zusammenführen gleicher Punkte) gehört zu genau zwei Dreiecken → geschlossener Körper */
function openEdges(geo: THREE.BufferGeometry): number {
  const pos = geo.getAttribute('position');
  const key = (i: number) => [pos.getX(i), pos.getY(i), pos.getZ(i)].map((v) => Math.round(v * 1e4)).join(',');
  const edges = new Map<string, number>();
  const count = geo.index ? geo.index.count : pos.count;
  const idx = (i: number) => (geo.index ? geo.index.getX(i) : i);
  for (let t = 0; t < count; t += 3) {
    const k = [key(idx(t)), key(idx(t + 1)), key(idx(t + 2))];
    for (let e = 0; e < 3; e++) {
      const a = k[e], b = k[(e + 1) % 3];
      if (a === b) continue;
      const id = a < b ? a + '|' + b : b + '|' + a;
      edges.set(id, (edges.get(id) ?? 0) + 1);
    }
  }
  return [...edges.values()].filter((n) => n !== 2).length;
}

describe('Passfeder DIN 6885', () => {
  it('liefert die Normmaße', () => {
    expect(keySize(5)).toBeUndefined();
    expect(keySize(8)).toEqual({ b: 2, h: 2, t1: 1.2, t2: 1.0 });
    expect(keySize(10)).toMatchObject({ b: 3, h: 3 });
    expect(keySize(20)).toMatchObject({ b: 6, h: 6, t2: 2.8 });
    expect(keySize(111)).toBeUndefined();
  });

  it('Nut reicht genau t2 über die Bohrung hinaus', () => {
    const r = applyFeatures(gear(30, 10), { boreKind: 'key', flatDepth: 0 }, 'Rad');
    expect(r.errors).toEqual([]);
    const bore = r.gear.features!.bore!;
    const reach = Math.max(...bore.map(([x, y]) => x * dir[0] + y * dir[1]));
    expect(reach).toBeCloseTo(5 + 1.4, 6);
    expect(signedArea(bore)).toBeGreaterThan(0);
  });

  it('meldet zu kleine Wellen', () => {
    expect(applyFeatures(gear(20, 5), { boreKind: 'key', flatDepth: 0 }, 'Rad 1').errors[0]).toMatch(/6 bis 110/);
  });
});

describe('D-Abflachung', () => {
  it('Fläche liegt R − Tiefe von der Mitte entfernt', () => {
    const r = applyFeatures(gear(20, 5), { boreKind: 'd', flatDepth: 0.5 }, 'Rad');
    const bore = r.gear.features!.bore!;
    expect(Math.max(...bore.map(([x, y]) => x * dir[0] + y * dir[1]))).toBeCloseTo(2, 6);
    expect(Math.min(...bore.map(([x, y]) => x * dir[0] + y * dir[1]))).toBeCloseTo(-2.5, 3);
    // keine runde Bohrung mehr, sondern Innenkontur
    const p = toProfile(r.gear);
    expect(p.holes).toEqual([]);
    expect(p.inner).toHaveLength(1);
  });

  it('Kerf vergrößert die Innenkontur nicht, sondern zieht sie zusammen', () => {
    const r = applyFeatures(gear(20, 5), { boreKind: 'd', flatDepth: 0.5 }, 'Rad');
    const a = layoutForCutting([r.gear], { kerf: 0 });
    const b = layoutForCutting([r.gear], { kerf: 0.2 });
    const area = (s: typeof a) => Math.abs(signedArea(s.polygons[1]));
    expect(area(b)).toBeLessThan(area(a));
  });
});

describe('Speichen', () => {
  it('erzeugt Aussparungen zwischen Bohrungsring und Zahnkranz', () => {
    const g = gear(40, 8);
    const r = applyFeatures(g, { boreKind: 'round', flatDepth: 0, spokes: { count: 5, web: 3 } }, 'Rad');
    const f = r.gear.features!;
    expect(f.cutouts).toHaveLength(5);
    for (const c of f.cutouts) {
      expect(signedArea(c)).toBeGreaterThan(0);
      for (const [x, y] of c) {
        const rr = Math.hypot(x, y);
        expect(rr).toBeGreaterThan(f.innerRing! - 1e-6);
        expect(rr).toBeLessThan(g.dims.rootRadius - 3 + 1e-6);
      }
    }
    // SVG/DXF: Außenkontur + 5 Aussparungen, Bohrung als Kreis
    const sheet = layoutForCutting([r.gear]);
    expect(sheet.polygons).toHaveLength(6);
    expect(sheet.circles).toHaveLength(1);
  });

  it('kleine Räder bleiben voll', () => {
    const r = applyFeatures(gear(12, 5), { boreKind: 'round', flatDepth: 0, spokes: { count: 5, web: 3 } }, 'Rad');
    expect(r.noRoomForSpokes).toBe(true);
    expect(r.gear.features).toBeUndefined();
  });
});

describe('3D-Körper', () => {
  const keyed = (): GearShape =>
    applyFeatures(gear(30, 10), { boreKind: 'key', flatDepth: 0, spokes: { count: 4, web: 3 } }, 'Rad').gear;

  it('Schrägverzahnung mit Nut ist geschlossen und die Nut bleibt gerade', () => {
    const g = keyed();
    const geo = gearGeometry(g, 8, { rate: Math.tan(0.4) / g.dims.pitchRadius, shear: false, herringbone: false });
    expect(openEdges(geo)).toBe(0);
    // Nutgrund (Radius 5 + 1,4 in Richtung FEATURE_ANGLE) oben und unten an derselben Stelle
    const pos = geo.getAttribute('position');
    const atKey = (z: number) => {
      let best = -Infinity;
      for (let i = 0; i < pos.count; i++) {
        if (Math.abs(pos.getZ(i) - z) > 1e-6) continue;
        const x = pos.getX(i), y = pos.getY(i);
        if (Math.hypot(x, y) < 7) best = Math.max(best, x * dir[0] + y * dir[1]);
      }
      return best;
    };
    expect(atKey(8)).toBeCloseTo(atKey(0), 6);
  });

  it('gerades Rad mit Nabe und Madenschraubenloch', () => {
    const g0 = gear(30, 8);
    const g = applyFeatures(g0, { boreKind: 'd', flatDepth: 0.5, hub: { diameter: 16, height: 8, screw: 2.5 } }, 'Rad').gear;
    const geo = gearGeometry(g, 6);
    geo.computeBoundingBox();
    expect(geo.boundingBox!.max.z).toBeCloseTo(14, 5);
    // Loch durch die Nabenwand: in Richtung der Abflachung auf halber Höhe kein Material am Außenrand
    const pos = geo.getAttribute('position');
    let holeVerts = 0;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (Math.abs(Math.hypot(x, y) - 8) < 0.05 && Math.abs(z - 10) <= 1.3 && x * dir[0] + y * dir[1] > 7) holeVerts++;
    }
    expect(holeVerts).toBeGreaterThan(8);
  });

  it('meldet zu kleine Nabe', () => {
    const r = applyFeatures(gear(30, 10), { boreKind: 'key', flatDepth: 0, hub: { diameter: 12, height: 8, screw: 0 } }, 'Rad 1');
    expect(r.errors[0]).toMatch(/Nabe Ø muss mindestens/);
  });
});

describe('Getriebe', () => {
  const fs: FeatureSettings = { ...NO_FEATURES, boreKind: 'd', hub: { diameter: 12, height: 5, screw: 2.5 }, scope: 'all' };
  it('Nabe nur auf dem obersten Rad jeder Welle', () => {
    const t = buildTrain({
      common,
      input: { teeth: 12, bore: 5 },
      stages: [
        { pinionTeeth: 12, gearTeeth: 30, bore: 5, angleDeg: 0 },
        { pinionTeeth: 12, gearTeeth: 30, bore: 5, angleDeg: 90 },
      ],
    });
    const s = trainScene(t, false, fs, 6);
    expect(s.errors).toEqual([]);
    const hubs = s.items.map((it) => !('kind' in it.shape) && !!it.shape.features?.hub);
    // Welle 1: Rad 1; Welle 2: Rad (Ebene 0) + Ritzel (Ebene 1, Nabe); Welle 3: Rad
    expect(hubs).toEqual([true, false, true, true]);
    expect(s.info.some((r) => r[0].startsWith('D-Bohrung'))).toBe(true);
  });

  it('nur Antrieb: andere Räder behalten runde Bohrung', () => {
    const t = buildTrain({ common, input: { teeth: 12, bore: 5 }, stages: [{ pinionTeeth: 12, gearTeeth: 30, bore: 5, angleDeg: 0 }] });
    const s = trainScene(t, false, { ...fs, scope: 'input' }, 6);
    expect(toProfile(s.items[0].shape).inner).toHaveLength(1);
    expect(toProfile(s.items[1].shape).holes).toHaveLength(1);
  });
});
