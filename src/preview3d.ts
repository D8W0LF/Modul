import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Shape } from './profile';
import type { Bounds } from './profile';
import type { Pose } from './scene';
import { gearGeometry, type Helix } from './export/stl';
import { GEAR_COLORS } from './colors';

export interface PlacedGear3D {
  gear: Shape;
  x: number;
  y: number;
  /** Ebene (0 = unten); je Ebene eine Dicke nach oben versetzt */
  layer: number;
  /** nicht anzeigen (z. B. obere Trägerplatte, die sonst alles verdeckt) */
  hidden?: boolean;
  color?: string;
  /** Schräg-/Pfeilverzahnung */
  helix?: Helix;
}

/** 3D-Vorschau mit three.js. Wird erst beim ersten Anzeigen erzeugt. */
export class Preview3D {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(40, 1, 0.1, 5000);
  private controls: OrbitControls;
  private meshes: THREE.Mesh[] = [];
  private base: { x: number; y: number }[] = [];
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
  setGears(items: PlacedGear3D[], thickness: number, resetCamera: boolean, b: Bounds) {
    for (const m of this.meshes) {
      this.scene.remove(m);
      m.geometry.dispose();
      const mat = m.material as THREE.MeshStandardMaterial;
      if (!this.materials.includes(mat)) mat.dispose();
    }
    const shown = items.filter((it) => !it.hidden).map((it) => it.layer);
    const minLayer = Math.min(...shown);
    const maxLayer = Math.max(...shown);
    const z0 = (-(maxLayer - minLayer + 1) * thickness) / 2 - minLayer * thickness;
    this.meshes = items.map((it, i) => {
      const mat = it.color ? new THREE.MeshStandardMaterial({ color: it.color, metalness: 0.1, roughness: 0.7 }) : this.materials[i % this.materials.length];
      const mesh = new THREE.Mesh(gearGeometry(it.gear, thickness, it.helix), mat);
      mesh.position.set(it.x, it.y, z0 + it.layer * thickness);
      mesh.visible = !it.hidden;
      this.scene.add(mesh);
      return mesh;
    });
    this.base = items.map((it) => ({ x: it.x, y: it.y }));
    if (resetCamera) {
      const { minX, maxX, minY, maxY } = b;
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      const span = Math.max(maxX - minX, maxY - minY);
      this.controls.target.set(cx, cy, 0);
      this.camera.position.set(cx, cy - span * 1.1, span * 0.9);
      this.controls.update();
    }
  }

  setPoses(poses: Pose[]) {
    this.meshes.forEach((m, i) => {
      const p = poses[i];
      if (!p) return;
      m.rotation.z = p.rot;
      m.position.x = this.base[i].x + p.dx;
      m.position.y = this.base[i].y + p.dy;
    });
  }

  render() {
    this.resize();
    this.renderer.render(this.scene, this.camera);
  }
}
