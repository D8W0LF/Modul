import type { Point } from './gear';

/** Vorzeichenbehaftete Fläche: positiv = gegen den Uhrzeigersinn. */
export function signedArea(pts: Point[]): number {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
  return a / 2;
}

/**
 * Verschiebt eine geschlossene Kontur um `d` mm nach außen (d < 0: nach innen).
 * Außen liegende Ecken werden gerundet (wie sie der Laserstrahl auch schneidet),
 * innen liegende Ecken auf den Schnittpunkt der verschobenen Kanten gesetzt.
 * Gedacht für kleine Abstände wie die halbe Schnittfuge eines Lasers.
 */
export function offsetPolygon(input: Point[], d: number): Point[] {
  // doppelte Punkte entfernen
  const pts: Point[] = [];
  for (const p of input) {
    const q = pts[pts.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-9) pts.push(p);
  }
  if (pts.length > 1 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) <= 1e-9) pts.pop();
  if (d === 0 || pts.length < 3) return pts.map(([x, y]) => [x, y]);

  const s = signedArea(pts) > 0 ? 1 : -1; // Richtung der Außennormalen
  const n = pts.length;
  const out: Point[] = [];
  const maxStep = (5 * Math.PI) / 180;
  for (let i = 0; i < n; i++) {
    const [px, py] = pts[(i - 1 + n) % n];
    const [cx, cy] = pts[i];
    const [nx, ny] = pts[(i + 1) % n];
    let e1x = cx - px, e1y = cy - py;
    let e2x = nx - cx, e2y = ny - cy;
    const l1 = Math.hypot(e1x, e1y), l2 = Math.hypot(e2x, e2y);
    e1x /= l1; e1y /= l1; e2x /= l2; e2y /= l2;
    const n1x = s * e1y, n1y = -s * e1x;
    const n2x = s * e2y, n2y = -s * e2x;
    const cross = e1x * e2y - e1y * e2x;
    const turn = Math.atan2(cross, e1x * e2x + e1y * e2y);
    // Ecke, an der beim Verschieben eine Lücke entsteht → Bogen
    const opens = s * cross * d > 0;
    if (opens && Math.abs(turn) > maxStep) {
      const steps = Math.ceil(Math.abs(turn) / maxStep);
      for (let k = 0; k <= steps; k++) {
        const a = (turn * k) / steps;
        const c = Math.cos(a), sn = Math.sin(a);
        out.push([cx + d * (n1x * c - n1y * sn), cy + d * (n1x * sn + n1y * c)]);
      }
    } else {
      const denom = Math.max(0.05, 1 + n1x * n2x + n1y * n2y);
      const k = d / denom;
      out.push([cx + (n1x + n2x) * k, cy + (n1y + n2y) * k]);
    }
  }
  return out;
}
