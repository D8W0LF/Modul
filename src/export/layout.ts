import type { GearShape, Point } from '../gear';

export interface PlacedGear {
  gear: GearShape;
  /** Mittelpunkt in mm */
  cx: number;
  cy: number;
  /** Drehung in Radiant */
  rotation: number;
}

export function transformOutline(p: PlacedGear): Point[] {
  const c = Math.cos(p.rotation);
  const s = Math.sin(p.rotation);
  return p.gear.outline.map(([x, y]) => [p.cx + x * c - y * s, p.cy + x * s + y * c]);
}

/** Legt Zahnräder für den Zuschnitt nebeneinander (nicht kämmend), mit Abstand `gap` in mm. */
export function layoutForCutting(gears: GearShape[], gap = 5): { placed: PlacedGear[]; width: number; height: number } {
  let x = 0;
  const height = Math.max(...gears.map((g) => 2 * g.dims.tipRadius));
  const placed = gears.map((gear) => {
    const r = gear.dims.tipRadius;
    const p: PlacedGear = { gear, cx: x + r, cy: height / 2, rotation: 0 };
    x += 2 * r + gap;
    return p;
  });
  return { placed, width: x - gap, height };
}
