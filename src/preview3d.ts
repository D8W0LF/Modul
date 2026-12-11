import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { GearShape } from './gear';
import { gearGeometry } from './export/stl';
import { GEAR_COLORS } from './colors';

export interface PlacedGear3D {
  gear: GearShape;
  x: number;
  y: number;
  /** Ebene (0 = unten); je Ebene eine Dicke nach oben versetzt */
  layer: number;
}

/** 3D-Vorschau mit three.js. Wird erst beim ersten Anzeigen erzeugt. */
export class Preview3D {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(40, 1, 0.1, 5000);
  private controls: OrbitControls;
  private meshes: THREE.Mesh[] = [];
  private materials = GEAR_COLORS.map((c) => new THREE.MeshStandardMaterial({ color: c, metalness: 0.1, roughness: 0.6 }));

  constructor(private container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(window.devicePixelRatio);
    container.appendChild(this.renderer.domElement);
    this.scene.background = new THREE.Color(0xf3f4f6);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x888888, 1.2));
    const sun = new THREE.DirectionalLight(0xffffff, 1.5);
    sun.position.set(1, -2, 3);
    this.scene.add(sun);
    this.camera.up.set(0, 0, 1);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
  }

  private resize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Setzt die Zahnräder. Räder einer Ebene liegen auf gleicher Höhe, die Ebenen sind gestapelt. */
  setGears(items: PlacedGear3D[], thickness: number, resetCamera: boolean) {
    for (const m of this.meshes) {
      this.scene.remove(m);
      m.geometry.dispose();
    }
    const maxLayer = Math.max(...items.map((it) => it.layer));
    const z0 = (-(maxLayer + 1) * thickness) / 2;
    this.meshes = items.map((it, i) => {
      const mesh = new THREE.Mesh(gearGeometry(it.gear, thickness), this.materials[i % this.materials.length]);
      mesh.position.set(it.x, it.y, z0 + it.layer * thickness);
      this.scene.add(mesh);
      return mesh;
    });
    if (resetCamera) {
      const minX = Math.min(...items.map((it) => it.x - it.gear.dims.tipRadius));
      const maxX = Math.max(...items.map((it) => it.x + it.gear.dims.tipRadius));
      const minY = Math.min(...items.map((it) => it.y - it.gear.dims.tipRadius));
      const maxY = Math.max(...items.map((it) => it.y + it.gear.dims.tipRadius));
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      const span = Math.max(maxX - minX, maxY - minY);
      this.controls.target.set(cx, cy, 0);
      this.camera.position.set(cx, cy - span * 1.1, span * 0.9);
      this.controls.update();
    }
  }

  setRotations(angles: number[]) {
    this.meshes.forEach((m, i) => (m.rotation.z = angles[i] ?? 0));
  }

  render() {
    this.resize();
    this.renderer.render(this.scene, this.camera);
  }
}
