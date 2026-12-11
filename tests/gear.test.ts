import { describe, expect, it } from 'vitest';
import { buildGear, gearDimensions, involute, pairInfo, validateGear, type GearParams } from '../src/gear';
import { gearsToSvg } from '../src/export/svg';
import { gearsToDxf } from '../src/export/dxf';
import { gearToStl } from '../src/export/stl';

const base: GearParams = { module: 2, teeth: 20, pressureAngleDeg: 20, backlash: 0, clearance: 0.25, bore: 5 };

/** Kleinster Abstand zum Ursprung entlang einer Polygonkante (für Zahndicke auf einem Kreis). */
function crossings(outline: [number, number][], r: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < outline.length; i++) {
    const [x0, y0] = outline[i];
    const [x1, y1] = outline[(i + 1) % outline.length];
    const r0 = Math.hypot(x0, y0);
    const r1 = Math.hypot(x1, y1);
    if ((r0 - r) * (r1 - r) < 0) {
      const t = (r - r0) / (r1 - r0);
      out.push(Math.atan2(y0 + (y1 - y0) * t, x0 + (x1 - x0) * t));
    }
  }
  return out;
}

describe('Zahnradgeometrie', () => {
  it('berechnet die Normmaße', () => {
    const d = gearDimensions(base);
    expect(d.pitchRadius).toBeCloseTo(20);
    expect(d.tipRadius).toBeCloseTo(22);
    expect(d.rootRadius).toBeCloseTo(17.5);
    expect(d.baseRadius).toBeCloseTo(20 * Math.cos((20 * Math.PI) / 180));
  });

  it('involute(20°) entspricht dem Tabellenwert', () => {
    expect(involute((20 * Math.PI) / 180)).toBeCloseTo(0.014904, 6);
  });

  it('Kontur liegt zwischen Fuß- und Kopfkreis', () => {
    const g = buildGear(base);
    for (const [x, y] of g.outline) {
      const r = Math.hypot(x, y);
      expect(r).toBeGreaterThanOrEqual(g.dims.rootRadius - 1e-9);
      expect(r).toBeLessThanOrEqual(g.dims.tipRadius + 1e-9);
    }
  });

  it.each([0, 0.2])('Zahndicke auf dem Teilkreis = π·m/2 − Flankenspiel (%s mm)', (backlash) => {
    const g = buildGear({ ...base, backlash, flankSteps: 200 });
    const angles = crossings(g.outline, g.dims.pitchRadius);
    expect(angles.length).toBe(2 * base.teeth);
    // erster Zahn liegt symmetrisch um 0°: Kreuzungen bei ±ψ
    const nearZero = angles.filter((a) => Math.abs(a) < Math.PI / base.teeth).sort((a, b) => a - b);
    const arcLen = (nearZero[1] - nearZero[0]) * g.dims.pitchRadius;
    expect(arcLen).toBeCloseTo((Math.PI * base.module) / 2 - backlash, 2);
  });

  it('begrenzt spitze Zähne auf den Schnittpunkt der Flanken', () => {
    const g = buildGear({ ...base, teeth: 6, pressureAngleDeg: 25, backlash: 0.5 });
    expect(g.dims.tipRadius).toBeLessThan(gearDimensions({ ...base, teeth: 6 }).tipRadius);
  });

  it('meldet ungültige Parameter', () => {
    expect(validateGear({ ...base, teeth: 3 })).not.toHaveLength(0);
    expect(validateGear({ ...base, bore: 40 })).not.toHaveLength(0);
    expect(validateGear(base)).toHaveLength(0);
  });
});

describe('Zahnradpaar', () => {
  it('Achsabstand, Übersetzung und Überdeckung', () => {
    const p = pairInfo(buildGear({ ...base, teeth: 12 }), buildGear({ ...base, teeth: 24 }));
    expect(p.centerDistance).toBeCloseTo(36);
    expect(p.ratio).toBeCloseTo(2);
    expect(p.contactRatio).toBeGreaterThan(1.4);
    expect(p.contactRatio).toBeLessThan(1.7);
    expect(p.warnings.some((w) => w.includes('Unterschnitt'))).toBe(true);
  });
});

describe('Export', () => {
  const gears = [buildGear({ ...base, teeth: 12 }), buildGear({ ...base, teeth: 24 })];

  it('SVG in mm mit einem Pfad und einer Bohrung je Rad', () => {
    const svg = gearsToSvg(gears);
    expect(svg).toMatch(/width="[\d.]+mm"/);
    expect(svg.match(/<path /g)).toHaveLength(2);
    expect(svg.match(/<circle /g)).toHaveLength(2);
  });

  it('DXF mit geschlossenen Polylinien und Kreisen', () => {
    const dxf = gearsToDxf(gears);
    expect(dxf.match(/\nPOLYLINE\n/g)).toHaveLength(2);
    expect(dxf.match(/\nCIRCLE\n/g)).toHaveLength(2);
    expect(dxf.trim().endsWith('EOF')).toBe(true);
  });

  it('STL ist binär und hat die erwartete Größe', () => {
    const buf = gearToStl(gears[0], 6);
    const view = new DataView(buf);
    const triangles = view.getUint32(80, true);
    expect(triangles).toBeGreaterThan(100);
    expect(buf.byteLength).toBe(84 + 50 * triangles);
  });
});
