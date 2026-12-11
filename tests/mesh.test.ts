import { describe, expect, it } from 'vitest';
import { buildGear, type GearParams, type Point } from '../src/gear';

function inside(pt: Point, poly: Point[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

const rot = (pts: Point[], a: number, dx = 0): Point[] =>
  pts.map(([x, y]) => [dx + x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]);

describe('Eingriff', () => {
  it.each([
    [12, 24],
    [17, 17],
    [20, 53],
  ])('z1=%i, z2=%i kämmen ohne Durchdringung', { timeout: 30000 }, (z1, z2) => {
    const base: GearParams = { module: 2, teeth: z1, pressureAngleDeg: 20, backlash: 0.05, clearance: 0.25, bore: 0, flankSteps: 40 };
    const g1 = buildGear(base);
    const g2 = buildGear({ ...base, teeth: z2 });
    const a = g1.dims.pitchRadius + g2.dims.pitchRadius;
    for (let k = 0; k < 20; k++) {
      const angle = (k / 20) * ((2 * Math.PI) / z1);
      const p1 = rot(g1.outline, angle);
      const p2 = rot(g2.outline, Math.PI + Math.PI / z2 - (angle * z1) / z2, a);
      const hits = p2.filter((p) => inside(p, p1)).length + p1.filter((p) => inside(p, p2)).length;
      expect(hits).toBe(0);
    }
  });
});
