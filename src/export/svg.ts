import type { GearShape } from '../gear';
import { layoutForCutting, transformOutline } from './layout';

const f = (n: number) => +n.toFixed(4);

/**
 * SVG in Millimetern für den Lasercutter. Konturen als Haarlinie ohne Füllung.
 * Die SVG-y-Achse zeigt nach unten; das spiegelt die Zahnräder nur, was für Stirnräder egal ist.
 */
export function gearsToSvg(gears: GearShape[], margin = 2): string {
  const { placed, width, height } = layoutForCutting(gears);
  const W = width + 2 * margin;
  const H = height + 2 * margin;
  const paths = placed.map((p) => {
    const pts = transformOutline(p);
    const d = 'M' + pts.map(([x, y]) => `${f(x + margin)},${f(y + margin)}`).join('L') + 'Z';
    let out = `  <path d="${d}"/>\n`;
    if (p.gear.boreRadius > 0) out += `  <circle cx="${f(p.cx + margin)}" cy="${f(p.cy + margin)}" r="${f(p.gear.boreRadius)}"/>\n`;
    return out;
  });
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="http://www.w3.org/2000/svg" width="${f(W)}mm" height="${f(H)}mm" viewBox="0 0 ${f(W)} ${f(H)}">\n` +
    ` <g fill="none" stroke="#ff0000" stroke-width="0.1">\n` +
    paths.join('') +
    ` </g>\n</svg>\n`
  );
}
