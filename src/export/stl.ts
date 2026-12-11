import * as THREE from 'three';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import type { GearShape } from '../gear';

/** Extrudiert die Zahnradkontur (inkl. Bohrung) auf die Dicke `thickness` in mm. */
export function gearGeometry(gear: GearShape, thickness: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape(gear.outline.map(([x, y]) => new THREE.Vector2(x, y)));
  if (gear.boreRadius > 0) {
    const n = 96;
    const hole: THREE.Vector2[] = [];
    // Löcher im Uhrzeigersinn
    for (let i = 0; i < n; i++) {
      const a = -(i / n) * 2 * Math.PI;
      hole.push(new THREE.Vector2(gear.boreRadius * Math.cos(a), gear.boreRadius * Math.sin(a)));
    }
    shape.holes.push(new THREE.Path(hole));
  }
  return new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 1 });
}

/** Binäre STL-Datei eines Zahnrads. */
export function gearToStl(gear: GearShape, thickness: number): ArrayBuffer {
  const mesh = new THREE.Mesh(gearGeometry(gear, thickness));
  const view = new STLExporter().parse(mesh, { binary: true }) as DataView;
  return view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength) as ArrayBuffer;
}
