import { describe, expect, it } from 'vitest';
import { buildGear, type Point } from '../src/gear';
import { buildRack, rackPairInfo } from '../src/rack';
import { buildRing, ringPairInfo, validateRing } from '../src/ring';
import { rackScene, ringScene } from '../src/scene';
import { toProfile } from '../src/profile';
import { signedArea } from '../src/offset';
import { layoutForCutting } from '../src/export/layout';
import { gearsToSvg } from '../src/export/svg';
import { gearsToDxf } from '../src/export/dxf';
import { gearToStl } from '../src/export/stl';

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

const common = { module: 2, pressureAngleDeg: 20, backlash: 0.05, clearance: 0.25 };

describe('Zahnstange', () => {
  const rack = buildRack({ ...common, teeth: 10, back: 6 });

  it('Maße und Kontur', () => {
    expect(rack.tipY).toBeCloseTo(2);
    expect(rack.rootY).toBeCloseTo(-2.5);
    expect(rack.bottomY).toBeCloseTo(-8.5);
    expect(rack.xMax - rack.xMin).toBeCloseTo(10 * Math.PI * 2);
    expect(signedArea(rack.profile.outline)).toBeGreaterThan(0);
    // 4 Ecken je Zahn + 2 Enden + 2 Rückenecken
    expect(rack.profile.outline).toHaveLength(10 * 4 + 4);
    // Zahndicke auf der Teillinie = π·m/2 − Flankenspiel
    expect(2 * rack.halfWidth(0)).toBeCloseTo(Math.PI - 0.05);
  });

  it('Ritzel rollt ab, ohne einzudringen (Bewegung aus der Vorschau)', () => {
    const sc = rackScene({ common, pinion: { teeth: 18, bore: 0 }, rack: { teeth: 12, back: 6 } });
    expect(sc.warnings).toEqual([]);
    const rackPts = toProfile(sc.items[0].shape).outline;
    const pin = sc.items[1];
    for (let k = 0; k < 40; k++) {
      const pose = sc.pose(k * 0.37)[1];
      const p = place(sc.pinion.outline, pose.rot, pin.x + pose.dx, pin.y);
      const hits = p.filter((q) => inside(q, rackPts)).length + rackPts.filter((q) => inside(q, p)).length;
      expect(hits).toBe(0);
    }
  });

  it('Kennwerte', () => {
    const info = rackPairInfo(buildGear({ ...common, teeth: 20, bore: 0 }), rack);
    expect(info.travelPerRev).toBeCloseTo(Math.PI * 2 * 20);
    expect(info.axisAboveBottom).toBeCloseTo(20 + 8.5);
    expect(info.contactRatio).toBeGreaterThan(1.5);
    expect(info.contactRatio).toBeLessThan(2);
  });

  it('warnt bei zu kleinem Ritzel', () => {
    const info = rackPairInfo(buildGear({ ...common, backlash: 0, teeth: 8, bore: 0 }), buildRack({ ...common, backlash: 0, teeth: 10, back: 6 }));
    expect(info.warnings.join()).toMatch(/stoßen|streifen/);
  });
});

describe('Hohlrad', () => {
  it('Maße', () => {
    const ring = buildRing({ ...common, teeth: 60, rim: 5 });
    expect(ring.pitchRadius).toBe(60);
    expect(ring.tipRadius).toBeCloseTo(58);
    expect(ring.rootRadius).toBeCloseTo(62.5);
    expect(ring.outerRadius).toBeCloseTo(67.5);
    const radii = ring.profile.inner[0].map(([x, y]) => Math.hypot(x, y));
    expect(Math.min(...radii)).toBeCloseTo(58, 5);
    expect(Math.max(...radii)).toBeCloseTo(62.5, 5);
    // kleine Hohlräder: Zahnköpfe nicht unter den Grundkreis
    const small = buildRing({ ...common, teeth: 24, rim: 5 });
    expect(small.tipRadius).toBeCloseTo(24 * Math.cos((20 * Math.PI) / 180));
  });

  it.each([
    [12, 36],
    [18, 30],
    [17, 60],
  ])('Ritzel z=%i läuft im Hohlrad z=%i ohne Durchdringung', { timeout: 30000 }, (z1, z2) => {
    const c = { ...common, backlash: 0.1, flankSteps: 30 };
    const sc = ringScene({ common: c, pinion: { teeth: z1, bore: 0 }, ring: { teeth: z2, rim: 5 } });
    expect(sc.warnings.filter((w) => /stoßen|streifen/.test(w)), sc.warnings.join()).toEqual([]);
    const hole = toProfile(sc.items[0].shape).inner[0];
    const a = sc.items[1].x;
    for (let k = 0; k < 12; k++) {
      const [pr, pp] = sc.pose((k / 12) * ((2 * Math.PI) / z1));
      const h = place(hole, pr.rot, 0, 0);
      const p = place(sc.pinion.outline, pp.rot, a, 0);
      const near = h.filter(([x, y]) => Math.hypot(x - a, y) < sc.pinion.dims.tipRadius + 1);
      const hits = p.filter((q) => !inside(q, h)).length + near.filter((q) => inside(q, p)).length;
      expect(hits).toBe(0);
    }
  });

  it('warnt, wenn Ritzel und Hohlrad zu ähnlich sind', () => {
    const info = ringPairInfo(buildGear({ ...common, teeth: 20, bore: 0 }), buildRing({ ...common, teeth: 24, rim: 5 }));
    expect(info.warnings.join()).toMatch(/klemmen/);
    expect(info.ratio).toBeCloseTo(1.2);
    expect(info.centerDistance).toBeCloseTo(4);
  });

  it('meldet ungültige Werte', () => {
    expect(validateRing({ ...common, teeth: 8, rim: 5 })).toHaveLength(1);
    expect(validateRing({ ...common, teeth: 40, rim: 0 })).toHaveLength(1);
  });
});

describe('Export Zahnstange und Hohlrad', () => {
  const ring = buildRing({ ...common, teeth: 40, rim: 4 });
  const pinion = buildGear({ ...common, teeth: 12, bore: 5 });
  const rack = buildRack({ ...common, teeth: 8, back: 6 });

  it('Hohlrad: Außenkreis wächst, Innenverzahnung schrumpft mit Kerf', () => {
    const a = layoutForCutting([ring.profile]);
    const b = layoutForCutting([ring.profile], { kerf: 0.2 });
    expect(a.circles).toHaveLength(1);
    expect(b.circles[0].r).toBeCloseTo(ring.outerRadius + 0.1);
    const minR = (s: typeof a) => Math.min(...s.polygons[0].map(([x, y]) => Math.hypot(x - s.circles[0].cx, y - s.circles[0].cy)));
    expect(minR(b)).toBeCloseTo(minR(a) - 0.1, 2);
  });

  it('Zahnstange: wird um die halbe Schnittbreite größer', () => {
    const a = layoutForCutting([rack.profile]);
    const b = layoutForCutting([rack.profile], { kerf: 0.2 });
    expect(b.width).toBeCloseTo(a.width + 0.2, 3);
    expect(b.height).toBeCloseTo(a.height + 0.2, 3);
  });

  it('SVG und DXF enthalten alle Konturen', () => {
    const svg = gearsToSvg([pinion, ring.profile, rack.profile]);
    expect(svg.match(/<path /g)).toHaveLength(3);
    expect(svg.match(/<circle /g)).toHaveLength(2);
    const dxf = gearsToDxf([pinion, ring.profile, rack.profile]);
    expect(dxf.match(/\nPOLYLINE\n/g)).toHaveLength(3);
    expect(dxf.match(/\nCIRCLE\n/g)).toHaveLength(2);
  });

  it('STL von Hohlrad und Zahnstange', () => {
    for (const p of [ring.profile, rack.profile]) {
      const buf = gearToStl(p, 6);
      const n = new DataView(buf).getUint32(80, true);
      expect(n).toBeGreaterThan(50);
      expect(buf.byteLength).toBe(84 + 50 * n);
    }
  });
});
