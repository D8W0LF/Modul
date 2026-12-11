import { describe, expect, it } from 'vitest';
import type { Point } from '../src/gear';
import { buildPlanet, evenlyAssemblable, maxPlanets, planetAngles, planetPose, suggestSunTeeth, validatePlanet, type PlanetParams } from '../src/planet';
import { planetScene } from '../src/scene';
import { toProfile } from '../src/profile';
import { gearsToSvg } from '../src/export/svg';
import { gearsToDxf } from '../src/export/dxf';
import { gearToStl } from '../src/export/stl';
import { layoutForCutting } from '../src/export/layout';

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
const params = (o: Partial<PlanetParams> & { zs?: number; zp?: number; n?: number } = {}): PlanetParams => ({
  common,
  sun: { teeth: o.zs ?? 12, bore: 5 },
  planet: { teeth: o.zp ?? 12, bore: 3, count: o.n ?? 3 },
  ringRim: 5,
  carrierBore: 5,
  fixed: o.fixed ?? 'ring',
});

describe('Planetengetriebe', () => {
  it('Zähnezahl Hohlrad, Achsabstand und Übersetzungen', () => {
    const g = buildPlanet(params());
    expect(g.ringTeeth).toBe(36);
    expect(g.centerDistance).toBeCloseTo(24);
    expect(g.ratio).toBeCloseTo(4);
    expect([g.input, g.output]).toEqual(['sun', 'carrier']);
    expect(buildPlanet(params({ fixed: 'carrier' })).ratio).toBeCloseTo(-3);
    expect(buildPlanet(params({ fixed: 'sun' })).ratio).toBeCloseTo(4 / 3);
    expect(g.evenlySpaced).toBe(true);
    expect(g.warnings.filter((w) => !/Unterschnitt/.test(w))).toEqual([]);
    expect(buildPlanet(params({ zs: 18, zp: 18 })).warnings).toEqual([]);
  });

  it('Bewegung: festes Teil steht, Übersetzung stimmt', () => {
    for (const fixed of ['ring', 'carrier', 'sun'] as const) {
      const g = buildPlanet(params({ fixed }));
      const p0 = planetPose(g, 0), p1 = planetPose(g, 1);
      const d = (k: 'sun' | 'ring' | 'carrier') => p1[k] - p0[k];
      expect(d(fixed)).toBeCloseTo(0);
      expect(d(g.input) / d(g.output)).toBeCloseTo(g.ratio);
    }
  });

  it('Zusammenbaubedingung und Vorschläge', () => {
    expect(evenlyAssemblable(12, 12, 3)).toBe(true);
    expect(evenlyAssemblable(13, 12, 3)).toBe(false);
    const g = buildPlanet(params({ zs: 13 }));
    expect(g.evenlySpaced).toBe(false);
    expect(g.warnings.join()).toMatch(/nicht gleichmäßig/);
    const sug = suggestSunTeeth(params({ zs: 13 }));
    expect(sug.length).toBeGreaterThan(0);
    for (const z of sug) expect(evenlyAssemblable(z, 12, 3)).toBe(true);
    // versetzte Winkel sind Vielfache von 2π/(zs+zr)
    const ang = planetAngles(13, 37, 3);
    for (const a of ang) expect(((a * 50) / (2 * Math.PI)) % 1).toBeCloseTo(0);
  });

  it('erkennt sich überschneidende Planeten', () => {
    const g = buildPlanet(params({ zs: 12, zp: 24, n: 6 }));
    expect(g.planetGap).toBeLessThan(0);
    expect(g.warnings.join()).toMatch(/überschneiden/);
    expect(maxPlanets(g.centerDistance, g.planet.dims.tipRadius, 0.5)).toBeLessThan(6);
    expect(maxPlanets(24, 14, 0.5)).toBe(4);
  });

  it('meldet ungültige Werte', () => {
    expect(validatePlanet(params({ n: 1 })).join()).toMatch(/Anzahl/);
    expect(validatePlanet({ ...params(), carrierBore: -1 }).join()).toMatch(/Träger/);
  });

  it.each([
    [12, 12, 3, 'ring'],
    [13, 12, 3, 'carrier'],
    [18, 15, 4, 'sun'],
  ] as const)('Sonne z=%i, Planeten z=%i (×%i), fest: %s – alles kämmt ohne Durchdringung', { timeout: 60000 }, (zs, zp, n, fixed) => {
    const sc = planetScene({ ...params({ zs, zp, n, fixed }), common: { ...common, flankSteps: 24 } as typeof common }, true);
    expect(sc.warnings.filter((w) => /stoßen|streifen|überschneiden|berühren/.test(w)), sc.warnings.join()).toEqual([]);
    const g = sc.gearbox;
    const hole = toProfile(sc.items[0].shape).inner[0];
    for (let k = 0; k < 10; k++) {
      const angle = k * 0.173;
      const poses = sc.pose(angle);
      const ring = place(hole, poses[0].rot, 0, 0);
      const sun = place(g.sun.outline, poses[1].rot, 0, 0);
      for (let j = 0; j < n; j++) {
        const it = sc.items[2 + j];
        const ps = poses[2 + j];
        const cx = it.x + ps.dx, cy = it.y + ps.dy;
        // Planet bleibt auf dem Lochkreis des Trägers
        expect(Math.hypot(cx, cy)).toBeCloseTo(g.centerDistance);
        const pl = place(g.planet.outline, ps.rot, cx, cy);
        const near = (pts: Point[]) => pts.filter(([x, y]) => Math.hypot(x - cx, y - cy) < g.planet.dims.tipRadius + 1);
        const hits =
          pl.filter((q) => !inside(q, ring)).length +
          near(ring).filter((q) => inside(q, pl)).length +
          pl.filter((q) => inside(q, sun)).length +
          near(sun).filter((q) => inside(q, pl)).length;
        expect(hits, `Planet ${j + 1} bei Winkel ${angle}`).toBe(0);
      }
    }
  });

  it('Export: Lasercut mit Träger, STL je Teil', () => {
    const sc = planetScene(params(), true);
    // Sonne + 3 Planeten + Hohlrad + 2 Trägerplatten
    expect(sc.cut.shapes).toHaveLength(7);
    expect(planetScene(params(), false).cut.shapes).toHaveLength(5);
    const svg = gearsToSvg(sc.cut.shapes, { kerf: 0.15, sheetWidth: 300 });
    // Konturen: 4 Räder + Innenverzahnung
    expect(svg.match(/<path /g)).toHaveLength(5);
    // Kreise: 4 Radbohrungen, Hohlrad außen, 2 Träger außen, 2×3 Planetenachsen, 2 Mittellöcher
    expect(svg.match(/<circle /g)).toHaveLength(4 + 1 + 2 + 6 + 2);
    expect(gearsToDxf(sc.cut.shapes).match(/\nCIRCLE\n/g)).toHaveLength(15);
    const sheet = layoutForCutting(sc.cut.shapes, { sheetWidth: 300 });
    expect(sheet.width).toBeLessThanOrEqual(300);
    expect(sc.stl).toHaveLength(5);
    for (const part of sc.stl) {
      const buf = gearToStl(sc.items[part.items[0]].shape, 6);
      const n = new DataView(buf).getUint32(80, true);
      expect(buf.byteLength).toBe(84 + 50 * n);
    }
    // Trägerplatten: Lochkreis = Achsabstand
    const holes = sc.gearbox.carrierOut.holes.filter((h) => Math.hypot(h.cx, h.cy) > 1);
    for (const h of holes) expect(Math.hypot(h.cx, h.cy)).toBeCloseTo(24);
  });
});
