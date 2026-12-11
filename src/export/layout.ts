import type { GearShape, Point } from '../gear';
import { offsetPolygon } from '../offset';
import type { Plate } from '../train';
import { bounds, toProfile, type Circle, type Profile, type Shape } from '../profile';

export type { Circle };

/** Fertig angeordnete Schnittkonturen in mm (y nach oben, Ursprung links unten). */
export interface CutSheet {
  polygons: Point[][];
  circles: Circle[];
  width: number;
  height: number;
}

export interface CutOptions {
  /**
   * Schnittbreite des Lasers in mm. Außenkonturen werden um die halbe Schnittbreite
   * nach außen, Bohrungen nach innen verschoben, damit die Teile maßhaltig werden.
   */
  kerf?: number;
  /** Breite des Materials in mm; Teile werden zeilenweise darauf verteilt. */
  sheetWidth?: number;
  /** Abstand zwischen den Teilen in mm */
  gap?: number;
  /** Halteplatte(n) mit Wellenbohrungen */
  plate?: Plate;
  /** Anzahl Halteplatten (Standard 2: vorne und hinten) */
  plateCount?: number;
}

interface Part {
  w: number;
  h: number;
  emit(x: number, y: number, sheet: CutSheet): void;
}

const hole = (r: number, kerf: number) => Math.max(0, r - kerf / 2);

function gearPart(g: GearShape, kerf: number): Part {
  const outline = offsetPolygon(g.outline, kerf / 2);
  const R = Math.max(...outline.map(([x, y]) => Math.hypot(x, y)));
  return {
    w: 2 * R,
    h: 2 * R,
    emit(x, y, sheet) {
      sheet.polygons.push(outline.map(([px, py]) => [x + R + px, y + R + py]));
      if (g.boreRadius > 0) sheet.circles.push({ cx: x + R, cy: y + R, r: hole(g.boreRadius, kerf) });
    },
  };
}

/** Beliebiges Bauteil: Außenkontur wächst, Innenkonturen und Löcher schrumpfen um die halbe Schnittbreite. */
function profilePart(p: Profile, kerf: number): Part {
  const k = kerf / 2;
  const outline = p.outerCircle ? null : offsetPolygon(p.outline, k);
  const inner = p.inner.map((c) => offsetPolygon(c, -k));
  const b = p.outerCircle
    ? { minX: -p.outerCircle - k, minY: -p.outerCircle - k, maxX: p.outerCircle + k, maxY: p.outerCircle + k }
    : bounds(outline!);
  return {
    w: b.maxX - b.minX,
    h: b.maxY - b.minY,
    emit(x, y, sheet) {
      const ox = x - b.minX, oy = y - b.minY;
      if (outline) sheet.polygons.push(outline.map(([px, py]) => [ox + px, oy + py]));
      else sheet.circles.push({ cx: ox, cy: oy, r: p.outerCircle! + k });
      for (const c of inner) sheet.polygons.push(c.map(([px, py]) => [ox + px, oy + py]));
      for (const c of p.holes) sheet.circles.push({ cx: ox + c.cx, cy: oy + c.cy, r: hole(c.r, kerf) });
    },
  };
}

function platePart(p: Plate, kerf: number): Part {
  const outline = offsetPolygon([[0, 0], [p.width, 0], [p.width, p.height], [0, p.height]], kerf / 2);
  const k = kerf / 2;
  return {
    w: p.width + kerf,
    h: p.height + kerf,
    emit(x, y, sheet) {
      sheet.polygons.push(outline.map(([px, py]) => [x + k + px, y + k + py]));
      for (const c of p.holes) sheet.circles.push({ cx: x + k + c.cx, cy: y + k + c.cy, r: hole(c.r, kerf) });
    },
  };
}

/**
 * Verteilt alle Teile für den Zuschnitt: zeilenweise, größte Teile zuerst,
 * Zeilenumbruch bei der Materialbreite.
 */
export function layoutForCutting(gears: Shape[], opts: CutOptions = {}): CutSheet {
  const kerf = opts.kerf ?? 0;
  const gap = opts.gap ?? 5;
  const sheetWidth = opts.sheetWidth ?? Infinity;
  const parts = gears.map((g) => ('kind' in g ? profilePart(g, kerf) : g.features ? profilePart(toProfile(g), kerf) : gearPart(g, kerf)));
  if (opts.plate) for (let i = 0; i < (opts.plateCount ?? 2); i++) parts.push(platePart(opts.plate, kerf));
  // stabil sortieren: größte zuerst
  const order = parts.map((p, i) => [p, i] as const).sort((a, b) => b[0].h - a[0].h || a[1] - b[1]).map(([p]) => p);

  const sheet: CutSheet = { polygons: [], circles: [], width: 0, height: 0 };
  let x = 0, y = 0, rowH = 0;
  for (const p of order) {
    if (x > 0 && x + p.w > sheetWidth) {
      y += rowH + gap;
      x = 0;
      rowH = 0;
    }
    p.emit(x, y, sheet);
    sheet.width = Math.max(sheet.width, x + p.w);
    rowH = Math.max(rowH, p.h);
    x += p.w + gap;
  }
  sheet.height = y + rowH;
  return sheet;
}
