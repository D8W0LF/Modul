import type { GearShape } from '../gear';
import { layoutForCutting, type CutOptions } from './layout';

/** DXF (R12/AC1009, ASCII) mit geschlossenen Polylinien und Kreisen für Bohrungen. Einheit: mm. */
export function gearsToDxf(gears: GearShape[], opts: CutOptions = {}): string {
  const sheet = layoutForCutting(gears, opts);
  const out: string[] = [];
  const g = (code: number, value: string | number) => out.push(String(code), typeof value === 'number' ? value.toFixed(6) : value);

  g(0, 'SECTION'); g(2, 'HEADER');
  g(9, '$ACADVER'); g(1, 'AC1009');
  g(9, '$INSUNITS'); g(70, '4');
  g(0, 'ENDSEC');

  g(0, 'SECTION'); g(2, 'ENTITIES');
  for (const pts of sheet.polygons) {
    g(0, 'POLYLINE'); g(8, '0'); g(66, '1'); g(10, 0); g(20, 0); g(30, 0); g(70, '1');
    for (const [x, y] of pts) {
      g(0, 'VERTEX'); g(8, '0'); g(10, x); g(20, y); g(30, 0);
    }
    g(0, 'SEQEND'); g(8, '0');
  }
  for (const c of sheet.circles) {
    if (c.r > 0) {
      g(0, 'CIRCLE'); g(8, '0'); g(10, c.cx); g(20, c.cy); g(30, 0); g(40, c.r);
    }
  }
  g(0, 'ENDSEC');
  g(0, 'EOF');
  return out.join('\n') + '\n';
}
