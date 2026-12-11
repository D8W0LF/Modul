/**
 * Allgemeines ebenes Bauteil für Vorschau und Export: Außenkontur, verzahnte Innenkonturen
 * (z. B. beim Hohlrad) und runde Löcher. Zahnräder (GearShape) lassen sich damit umwandeln.
 */
import type { GearShape, Point } from './gear';

export interface Circle {
  cx: number;
  cy: number;
  r: number;
}

export interface Profile {
  kind: 'profile';
  /** Außenkontur gegen den Uhrzeigersinn */
  outline: Point[];
  /** Ist die Außenkontur ein Kreis um (0, 0), dann sein Radius (Exporte schreiben einen echten Kreis). */
  outerCircle?: number;
  /** Innenkonturen (Löcher mit beliebiger Form, z. B. Innenverzahnung), gegen den Uhrzeigersinn */
  inner: Point[][];
  /** Runde Löcher */
  holes: Circle[];
}

export type Shape = GearShape | Profile;

export function toProfile(s: Shape): Profile {
  if ('kind' in s) return s;
  const f = s.features;
  const roundBore = s.boreRadius > 0 && !f?.bore;
  return {
    kind: 'profile',
    outline: s.outline,
    inner: [...(f?.bore ? [f.bore] : []), ...(f?.cutouts ?? [])],
    holes: roundBore ? [{ cx: 0, cy: 0, r: s.boreRadius }] : [],
  };
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function bounds(pts: Point[]): Bounds {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

/** Kreis als Polygon gegen den Uhrzeigersinn */
export function circlePoints(r: number, n = 256): Point[] {
  return Array.from({ length: n }, (_, i) => [r * Math.cos((2 * Math.PI * i) / n), r * Math.sin((2 * Math.PI * i) / n)] as Point);
}

/** Radius, der alle Punkte eines um (0, 0) drehbaren Bauteils einschließt */
export function shapeRadius(s: Shape): number {
  return 'kind' in s ? Math.max(...s.outline.map(([x, y]) => Math.hypot(x, y))) : s.dims.tipRadius;
}
