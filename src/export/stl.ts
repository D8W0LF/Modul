import * as THREE from 'three';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import { toProfile, type Shape } from '../profile';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Extrudiert die Kontur eines Bauteils (inkl. Bohrungen und Innenverzahnung) auf die Dicke `thickness` in mm. */
export function gearGeometry(part: Shape, thickness: number): THREE.ExtrudeGeometry {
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
  return new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 1 });
}

/** Binäre STL-Datei eines Zahnrads. */
export function gearToStl(gear: Shape, thickness: number): ArrayBuffer {
  const mesh = new THREE.Mesh(gearGeometry(gear, thickness));
  const view = new STLExporter().parse(mesh, { binary: true }) as DataView;
  return view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength) as ArrayBuffer;
}

/**
 * Binäre STL-Datei eines Doppelrads (mehrere Räder auf einer Welle, übereinander gestapelt).
 * `layers` gibt je Rad die Ebene an; die unterste Ebene liegt auf z = 0.
 */
export function stackedGearsToStl(gears: Shape[], layers: number[], thickness: number): ArrayBuffer {
  const min = Math.min(...layers);
  const geoms = gears.map((g, i) => gearGeometry(g, thickness).translate(0, 0, (layers[i] - min) * thickness));
  const merged = geoms.length === 1 ? geoms[0] : mergeGeometries(geoms)!;
  const view = new STLExporter().parse(new THREE.Mesh(merged), { binary: true }) as DataView;
  return view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength) as ArrayBuffer;
}
