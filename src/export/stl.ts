import * as THREE from 'three';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import { toProfile, type Shape } from '../profile';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Schräg- oder Pfeilverzahnung: Die 2D-Kontur wird über die Höhe verdreht (Zahnrad) oder geschert (Zahnstange).
 * `rate`: Radiant je mm (Verdrehung um die Achse) bzw. mm je mm (Scherung in x-Richtung).
 * Pfeilverzahnung: bis zur halben Höhe in die eine, danach zurück in die andere Richtung.
 */
export interface Helix {
  rate: number;
  shear: boolean;
  herringbone: boolean;
}

/** Verdrehung bzw. Verschiebung in Höhe z */
export function helixAt(h: Helix, z: number, thickness: number): number {
  return h.rate * (h.herringbone ? thickness / 2 - Math.abs(z - thickness / 2) : z);
}

/** Extrudiert die Kontur eines Bauteils (inkl. Bohrungen und Innenverzahnung) auf die Dicke `thickness` in mm. */
export function gearGeometry(part: Shape, thickness: number, helix?: Helix): THREE.BufferGeometry {
  const p = toProfile(part);
  const shape = new THREE.Shape(p.outline.map(([x, y]) => new THREE.Vector2(x, y)));
  // Löcher im Uhrzeigersinn
  for (const c of p.inner) shape.holes.push(new THREE.Path([...c].reverse().map(([x, y]) => new THREE.Vector2(x, y))));
  for (const c of p.holes) {
    const n = 96;
    const hole: THREE.Vector2[] = [];
    for (let i = 0; i < n; i++) {
      const a = -(i / n) * 2 * Math.PI;
      hole.push(new THREE.Vector2(c.cx + c.r * Math.cos(a), c.cy + c.r * Math.sin(a)));
    }
    shape.holes.push(new THREE.Path(hole));
  }
  if (!helix || helix.rate === 0) return new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 1 });

  // Größter seitlicher Versatz bestimmt die Zahl der Zwischenlagen (ca. 0,3 mm je Lage)
  const reach = helix.shear ? 1 : Math.max(...p.outline.map(([x, y]) => Math.hypot(x, y)));
  const travel = Math.abs(helixAt(helix, helix.herringbone ? thickness / 2 : thickness, thickness)) * reach;
  let steps = Math.min(400, Math.max(2, Math.ceil(travel / 0.3)));
  if (helix.herringbone && steps % 2) steps++;
  const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 1, steps });
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const t = helixAt(helix, z, thickness);
    if (helix.shear) pos.setX(i, x + t);
    else {
      const c = Math.cos(t), s = Math.sin(t);
      pos.setXY(i, x * c - y * s, x * s + y * c);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

/** Binäre STL-Datei eines Zahnrads. */
export function gearToStl(gear: Shape, thickness: number, helix?: Helix): ArrayBuffer {
  const mesh = new THREE.Mesh(gearGeometry(gear, thickness, helix));
  const view = new STLExporter().parse(mesh, { binary: true }) as DataView;
  return view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength) as ArrayBuffer;
}

/**
 * Binäre STL-Datei eines Doppelrads (mehrere Räder auf einer Welle, übereinander gestapelt).
 * `layers` gibt je Rad die Ebene an; die unterste Ebene liegt auf z = 0.
 */
export function stackedGearsToStl(gears: Shape[], layers: number[], thickness: number, helices: (Helix | undefined)[] = []): ArrayBuffer {
  const min = Math.min(...layers);
  // mergeGeometries braucht einheitliche Attribute: Normalen/UVs weglassen, STL berechnet Normalen selbst
  const geoms = gears.map((g, i) => {
    const geo = gearGeometry(g, thickness, helices[i]).translate(0, 0, (layers[i] - min) * thickness);
    const plain = new THREE.BufferGeometry();
    plain.setAttribute('position', geo.getAttribute('position'));
    return plain;
  });
  const merged = geoms.length === 1 ? geoms[0] : mergeGeometries(geoms)!;
  const view = new STLExporter().parse(new THREE.Mesh(merged), { binary: true }) as DataView;
  return view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength) as ArrayBuffer;
}
