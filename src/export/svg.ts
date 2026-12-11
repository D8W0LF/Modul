import type { GearShape } from '../gear';
import { layoutForCutting, type CutOptions } from './layout';

const f = (n: number) => +n.toFixed(4);

/**
 * SVG in Millimetern für den Lasercutter. Konturen als Haarlinie ohne Füllung.
 * Die SVG-y-Achse zeigt nach unten; das spiegelt die Teile nur, was für Stirnräder
 * und Halteplatten (vorne/hinten sind ohnehin spiegelbildlich) egal ist.
 */
export function gearsToSvg(gears: GearShape[], opts: CutOptions & { margin?: number } = {}): string {
  const margin = opts.margin ?? 2;
  const sheet = layoutForCutting(gears, opts);
  const W = sheet.width + 2 * margin;
  const H = sheet.height + 2 * margin;
  const paths = sheet.polygons.map((pts) => `  <path d="M${pts.map(([x, y]) => `${f(x + margin)},${f(y + margin)}`).join('L')}Z"/>\n`);
  const circles = sheet.circles.filter((c) => c.r > 0).map((c) => `  <circle cx="${f(c.cx + margin)}" cy="${f(c.cy + margin)}" r="${f(c.r)}"/>\n`);
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="http://www.w3.org/2000/svg" width="${f(W)}mm" height="${f(H)}mm" viewBox="0 0 ${f(W)} ${f(H)}">\n` +
    (opts.kerf ? `<!-- Schnittfuge ${opts.kerf} mm ist bereits ausgeglichen -->\n` : '') +
    ` <g fill="none" stroke="#ff0000" stroke-width="0.1">\n` +
    paths.join('') +
    circles.join('') +
    ` </g>\n</svg>\n`
  );
}
