import * as THREE from 'three';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import { toProfile, type Profile, type Shape } from '../profile';
import type { GearShape } from '../gear';
import { FEATURE_ANGLE } from '../hub';
import { Brush, Evaluator, SUBTRACTION } from 'three-bvh-csg';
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

function shapeOf(p: Profile): THREE.Shape {
  const shape = new THREE.Shape(p.outline.map(([x, y]) => new THREE.Vector2(x, y)));
  // Löcher im Uhrzeigersinn
  for (const c of p.inner) shape.holes.push(new THREE.Path([...c].reverse().map(([x, y]) => new THREE.Vector2(x, y))));
  for (const c of p.holes) shape.holes.push(new THREE.Path(circlePath(c.cx, c.cy, c.r)));
  return shape;
}

function circlePath(cx: number, cy: number, r: number, n = 96): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i < n; i++) {
    const a = -(i / n) * 2 * Math.PI;
    pts.push(new THREE.Vector2(cx + r * Math.cos(a), cy + r * Math.sin(a)));
  }
  return pts;
}

/** Nur Positionen, ohne Index (für das Zusammenfügen mehrerer Teile) */
function plain(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', g.getAttribute('position'));
  return out;
}

/** Extrudiert die Kontur eines Bauteils (inkl. Bohrungen, Innenverzahnung, Aussparungen und Nabe) auf die Dicke `thickness` in mm. */
export function gearGeometry(part: Shape, thickness: number, helix?: Helix): THREE.BufferGeometry {
  const body = bodyGeometry(part, thickness, helix);
  const hub = 'kind' in part ? undefined : part.features?.hub;
  if (!hub) return body;
  const merged = mergeGeometries([plain(body), plain(hubGeometry(part as GearShape, thickness))])!;
  merged.computeVertexNormals();
  return merged;
}

function bodyGeometry(part: Shape, thickness: number, helix?: Helix): THREE.BufferGeometry {
  const p = toProfile(part);
  const shape = shapeOf(p);
  if (!helix || helix.rate === 0) return new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 1 });

  // Größter seitlicher Versatz bestimmt die Zahl der Zwischenlagen (ca. 0,3 mm je Lage)
  const reach = helix.shear ? 1 : Math.max(...p.outline.map(([x, y]) => Math.hypot(x, y)));
  const travel = Math.abs(helixAt(helix, helix.herringbone ? thickness / 2 : thickness, thickness)) * reach;
  let steps = Math.min(400, Math.max(2, Math.ceil(travel / 0.3)));
  if (helix.herringbone && steps % 2) steps++;
  const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 1, steps });
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  // Nut/Abflachung bleiben gerade: innen keine Verdrehung, bis zum Zahnfuß übergeblendet
  const f = 'kind' in part ? undefined : part.features;
  const rs = f?.straightRadius ?? 0;
  const rf = 'kind' in part ? 0 : part.dims.rootRadius;
  const weight = (r: number) => {
    if (rs <= 0 || r >= rf) return 1;
    if (r <= rs) return 0;
    const t = (r - rs) / (rf - rs);
    return t * t * (3 - 2 * t);
  };
  const twist = (x: number, y: number, z: number): [number, number] => {
    const t = helixAt(helix, z, thickness) * weight(Math.hypot(x, y));
    if (helix.shear) return [x + t, y];
    const c = Math.cos(t), s = Math.sin(t);
    return [x * c - y * s, x * s + y * c];
  };
  for (let i = 0; i < pos.count; i++) {
    const [x, y] = twist(pos.getX(i), pos.getY(i), pos.getZ(i));
    pos.setXY(i, x, y);
  }
  if (rs > 0 && !helix.shear) {
    // Die Verdrehung hängt vom Radius ab: Deckflächen neu triangulieren, damit keine Dreiecke umklappen
    const side = geo.groups.find((g) => g.materialIndex === 1)!;
    const sides = new THREE.BufferGeometry();
    sides.setAttribute('position', new THREE.BufferAttribute((pos.array as Float32Array).slice(side.start * 3, (side.start + side.count) * 3), 3));
    // Eingaben wie in der Extrusion auf float32 runden, damit Seiten und Deckel exakt dieselben Punkte haben
    const map = (z: number) => (v: THREE.Vector2) => new THREE.Vector2(...twist(Math.fround(v.x), Math.fround(v.y), z));
    const cap = (z: number, up: boolean) => {
      const m = map(z);
      const sh = new THREE.Shape(shape.getPoints(1).map(m));
      for (const h of shape.holes) sh.holes.push(new THREE.Path(h.getPoints(1).map(m)));
      const g = plain(new THREE.ShapeGeometry(sh, 1));
      const a = g.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < a.count; i++) a.setZ(i, z);
      if (!up) for (let i = 0; i < a.count; i += 3) {
        // Umlaufsinn umkehren: Unterseite zeigt nach unten
        const x = a.getX(i + 1), y = a.getY(i + 1);
        a.setXYZ(i + 1, a.getX(i + 2), a.getY(i + 2), z);
        a.setXYZ(i + 2, x, y, z);
      }
      return g;
    };
    const out = mergeGeometries([cap(0, false), cap(thickness, true), sides])!;
    out.computeVertexNormals();
    return out;
  }
  geo.computeVertexNormals();
  return geo;
}

/** Nabe auf der Oberseite des Rads, mit Bohrung (gleiche Form wie im Rad) und radialem Loch für eine Madenschraube */
export function hubGeometry(g: GearShape, thickness: number): THREE.BufferGeometry {
  const f = g.features!;
  const hub = f.hub!;
  const shape = new THREE.Shape(circlePath(0, 0, hub.radius).reverse());
  if (f.bore) shape.holes.push(new THREE.Path([...f.bore].reverse().map(([x, y]) => new THREE.Vector2(x, y))));
  else if (g.boreRadius > 0) shape.holes.push(new THREE.Path(circlePath(0, 0, g.boreRadius)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: hub.height, bevelEnabled: false, curveSegments: 1 });
  geo.translate(0, 0, thickness);
  if (!(hub.screw > 0)) return geo;
  // Madenschraube: von der Mitte radial nach außen in Richtung der Abflachung/Nut
  const len = hub.radius + 2;
  const cyl = new THREE.CylinderGeometry(hub.screw / 2, hub.screw / 2, len, 32);
  // Zylinder liegt entlang y: um die Hälfte verschieben, dann um die z-Achse in Richtung FEATURE_ANGLE drehen
  cyl.translate(0, len / 2, 0);
  cyl.rotateZ(FEATURE_ANGLE - Math.PI / 2);
  cyl.translate(0, 0, thickness + hub.height / 2);
  const ev = new Evaluator();
  ev.attributes = ['position', 'normal'];
  ev.useGroups = false;
  const strip = (x: THREE.BufferGeometry) => {
    const o = x.index ? x.toNonIndexed() : x;
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', o.getAttribute('position'));
    out.setAttribute('normal', o.getAttribute('normal'));
    return out;
  };
  const res = ev.evaluate(new Brush(strip(geo)), new Brush(strip(cyl)), SUBTRACTION);
  return res.geometry;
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
