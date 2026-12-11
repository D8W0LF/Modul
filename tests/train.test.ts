import { describe, expect, it } from 'vitest';
import { buildGear, type GearParams, type Point } from '../src/gear';
import { offsetPolygon, signedArea } from '../src/offset';
import { buildTrain, plateProfile, shaftRotations, trainPlate, validateTrain, type TrainParams } from '../src/train';
import { trainScene } from '../src/scene';
import { layoutForCutting } from '../src/export/layout';
import { gearsToSvg } from '../src/export/svg';
import { gearsToDxf } from '../src/export/dxf';
import { gearToStl, stackedGearsToStl } from '../src/export/stl';

const base: GearParams = { module: 2, teeth: 20, pressureAngleDeg: 20, backlash: 0, clearance: 0.25, bore: 5 };

function inside(pt: Point, poly: Point[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** Anzahl sich kreuzender, nicht benachbarter Kanten. */
function selfIntersections(p: Point[]): number {
  const n = p.length;
  const orient = (a: Point, b: Point, c: Point) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  let hits = 0;
  for (let i = 0; i < n; i++) {
    const a = p[i], b = p[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = p[j], d = p[(j + 1) % n];
      if (orient(a, b, c) * orient(a, b, d) < 0 && orient(c, d, a) * orient(c, d, b) < 0) hits++;
    }
  }
  return hits;
}

function pitchThickness(outline: Point[], r: number, teeth: number): number {
  const angles: number[] = [];
  for (let i = 0; i < outline.length; i++) {
    const [x0, y0] = outline[i];
    const [x1, y1] = outline[(i + 1) % outline.length];
    const r0 = Math.hypot(x0, y0), r1 = Math.hypot(x1, y1);
    if ((r0 - r) * (r1 - r) < 0) {
      const t = (r - r0) / (r1 - r0);
      angles.push(Math.atan2(y0 + (y1 - y0) * t, x0 + (x1 - x0) * t));
    }
  }
  const near = angles.filter((a) => Math.abs(a) < Math.PI / teeth).sort((a, b) => a - b);
  return (near[1] - near[0]) * r;
}

describe('Kerf-Ausgleich (Konturversatz)', () => {
  const square: Point[] = [[0, 0], [10, 0], [10, 10], [0, 10]];

  it('vergrößert ein Quadrat nach außen mit runden Ecken', () => {
    expect(signedArea(offsetPolygon(square, 1))).toBeCloseTo(100 + 40 + Math.PI, 1);
  });

  it('verkleinert nach innen mit scharfen Ecken', () => {
    expect(signedArea(offsetPolygon(square, -1))).toBeCloseTo(64, 6);
  });

  it('funktioniert auch bei Konturen im Uhrzeigersinn', () => {
    const cw = [...square].reverse();
    expect(Math.abs(signedArea(offsetPolygon(cw, 1)))).toBeCloseTo(100 + 40 + Math.PI, 1);
  });

  it('Zahnkontur wird überall um die halbe Schnittbreite größer', () => {
    const g = buildGear({ ...base, flankSteps: 200 });
    const k = 0.2;
    const o = offsetPolygon(g.outline, k / 2);
    const radii = o.map(([x, y]) => Math.hypot(x, y));
    expect(Math.max(...radii)).toBeCloseTo(g.dims.tipRadius + k / 2, 3);
    expect(Math.min(...radii)).toBeCloseTo(g.dims.rootRadius + k / 2, 2);
    // Evolvente bleibt Evolvente: Zahndicke am Teilkreis wächst um k / cos(α)
    const t0 = pitchThickness(g.outline, g.dims.pitchRadius, base.teeth);
    const t1 = pitchThickness(o, g.dims.pitchRadius, base.teeth);
    expect(t1 - t0).toBeCloseTo(k / Math.cos((20 * Math.PI) / 180), 3);
  });

  it.each([
    [0.5, 10, 0.3],
    [1, 12, 0.2],
    [2, 40, 0.3],
    [3, 8, 0.5],
  ])('m=%f z=%i Kerf %f mm: Kontur schneidet sich nicht selbst', (module, teeth, kerf) => {
    const g = buildGear({ ...base, module, teeth, bore: 0 });
    expect(selfIntersections(offsetPolygon(g.outline, kerf / 2))).toBe(0);
  });
});

const train2: TrainParams = {
  common: { module: 2, pressureAngleDeg: 20, backlash: 0.05, clearance: 0.25 },
  input: { teeth: 12, bore: 5 },
  stages: [
    { pinionTeeth: 0, gearTeeth: 36, bore: 5, angleDeg: 0 },
    { pinionTeeth: 12, gearTeeth: 30, bore: 6, angleDeg: 60 },
  ],
};

describe('Mehrstufiges Getriebe', () => {
  it('Gesamtübersetzung, Drehrichtung und Wellenlagen', () => {
    const t = buildTrain(train2);
    expect(t.gears).toHaveLength(4);
    expect(t.shafts).toHaveLength(3);
    expect(t.totalRatio).toBeCloseTo(3 * 2.5);
    expect(t.outputReversed).toBe(false);
    expect(t.shafts[1].x).toBeCloseTo(48);
    expect(t.shafts[2].x).toBeCloseTo(48 + 42 * Math.cos(Math.PI / 3));
    expect(t.shafts[2].y).toBeCloseTo(42 * Math.sin(Math.PI / 3));
    // Rad der Stufe 1 und Ritzel der Stufe 2 sitzen auf derselben Welle in benachbarten Ebenen
    expect(t.shafts[1].gears.map((i) => t.gears[i].layer)).toEqual([0, 1]);
    expect(t.warnings.some((w) => w.includes('Welle'))).toBe(false);
  });

  it('eine Stufe verhält sich wie das bisherige Radpaar', () => {
    const t = buildTrain({ ...train2, stages: [train2.stages[0]] });
    expect(t.outputReversed).toBe(true);
    expect(t.gears.map((g) => g.label)).toEqual(['Rad 1', 'Rad 2']);
    expect(t.warnings.some((w) => w.startsWith('Rad 1: Unter'))).toBe(true);
  });

  it('ohne Stufen nur ein Zahnrad', () => {
    const t = buildTrain({ ...train2, stages: [] });
    expect(t.gears).toHaveLength(1);
    expect(t.totalRatio).toBe(1);
  });

  it('alle Stufen kämmen auch bei schräger Wellenlage', { timeout: 30000 }, () => {
    const t = buildTrain({ ...train2, common: { ...train2.common, backlash: 0.1 } });
    const at = (i: number, rot: number[]): Point[] => {
      const g = t.gears[i];
      const s = t.shafts[g.shaft];
      const a = rot[g.shaft];
      return g.gear.outline.map(([x, y]) => [s.x + x * Math.cos(a) - y * Math.sin(a), s.y + x * Math.sin(a) + y * Math.cos(a)]);
    };
    for (let k = 0; k < 12; k++) {
      const rot = shaftRotations(t, (k / 12) * ((2 * Math.PI) / 12));
      for (const st of t.stages) {
        const p1 = at(st.driver, rot);
        const p2 = at(st.driven, rot);
        expect(p2.filter((p) => inside(p, p1)).length + p1.filter((p) => inside(p, p2)).length).toBe(0);
      }
    }
  });

  it('warnt, wenn eine Welle durch ein Rad läuft', () => {
    const t = buildTrain({ ...train2, stages: [train2.stages[0], { ...train2.stages[1], angleDeg: 160 }] });
    expect(t.warnings.some((w) => w.includes('läuft durch'))).toBe(true);
  });

  it('meldet ungültige Stufen', () => {
    const errs = validateTrain({ ...train2, stages: [train2.stages[0], { ...train2.stages[1], pinionTeeth: 3 }] });
    expect(errs.some((e) => e.startsWith('Stufe 2, Ritzel'))).toBe(true);
  });

  it('Halteplatte umschließt alle Räder und hat Wellen- und Befestigungslöcher', () => {
    const t = buildTrain(train2);
    const p = trainPlate(t);
    expect(p.holes).toHaveLength(3 + 4);
    for (const g of t.gears) {
      const s = t.shafts[g.shaft];
      const h = p.holes.find((h) => h.r === s.bore / 2 && Math.abs(h.cx - p.holes[0].cx - (s.x - t.shafts[0].x)) < 1e-9)!;
      expect(h.cx - g.gear.dims.tipRadius).toBeGreaterThan(0);
      expect(h.cy + g.gear.dims.tipRadius).toBeLessThan(p.height);
    }
  });
});

describe('Zuschnitt-Layout', () => {
  const t = buildTrain(train2);
  const gears = t.gears.map((g) => g.gear);

  it('Kerf: Bohrungen kleiner, Teile größer', () => {
    const a = layoutForCutting(gears);
    const b = layoutForCutting(gears, { kerf: 0.2 });
    expect(b.circles[0].r).toBeCloseTo(2.5 - 0.1);
    expect(b.width).toBeCloseTo(a.width + 4 * 0.2, 3);
    expect(gearsToSvg(gears, { kerf: 0.2 })).toContain('r="2.4"');
  });

  it('bricht an der Materialbreite um, ohne dass sich Teile überlappen', () => {
    const s = layoutForCutting(gears, { sheetWidth: 120, plate: trainPlate(t) });
    expect(s.polygons).toHaveLength(gears.length + 2);
    const boxes = s.polygons.map((pts) => {
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    });
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const [a, b] = [boxes[i], boxes[j]];
        expect(a[2] < b[0] || b[2] < a[0] || a[3] < b[1] || b[3] < a[1]).toBe(true);
      }
    // Halteplatte ist breiter als 120 mm → steht allein in ihrer Zeile, sonst ist alles innerhalb
    for (const b of boxes) if (b[2] - b[0] <= 120) expect(b[2]).toBeLessThanOrEqual(120 + 1e-9);
  });

  it('DXF enthält Platten und alle Löcher', () => {
    const dxf = gearsToDxf(gears, { plate: trainPlate(t) });
    expect(dxf.match(/\nPOLYLINE\n/g)).toHaveLength(gears.length + 2);
    expect(dxf.match(/\nCIRCLE\n/g)).toHaveLength(gears.length + 2 * 7);
  });

  it('Doppelrad als ein STL', () => {
    const tri = (b: ArrayBuffer) => new DataView(b).getUint32(80, true);
    const shaft = t.shafts[1].gears.map((i) => t.gears[i]);
    const both = stackedGearsToStl(shaft.map((g) => g.gear), shaft.map((g) => g.layer), 5);
    expect(tri(both)).toBe(tri(gearToStl(shaft[0].gear, 5)) + tri(gearToStl(shaft[1].gear, 5)));
  });
});

describe('Halteplatten in 3D', () => {
  const t = buildTrain(train2);

  it('Bohrungen der Platte liegen genau auf den Wellen', () => {
    const p = plateProfile(trainPlate(t));
    for (const s of t.shafts) expect(p.holes.some((h) => Math.hypot(h.cx - s.x, h.cy - s.y) < 1e-9 && h.r === s.bore / 2)).toBe(true);
  });

  it('Platten liegen unter und über den Rädern, nur mit Schalter', () => {
    const sc = trainScene(t, true);
    const plates = sc.items.filter((it) => it.plate);
    expect(plates.map((it) => it.layer)).toEqual([-1, t.stages.length]);
    expect(plates.every((it) => it.hidden)).toBe(true);
    expect(sc.pose(1)).toHaveLength(sc.items.length);
    expect(sc.stl.at(-1)!.label).toContain('Halteplatte');
    expect(sc.shafts3d).toHaveLength(t.shafts.length);
    expect(trainScene(t, false).items.some((it) => it.plate)).toBe(false);
    // Platten ändern den 2D-Ausschnitt nicht
    expect(sc.bounds).toEqual(trainScene(t, false).bounds);
  });
});
