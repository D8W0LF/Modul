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
  /** nicht anzeigen (außer bei Platten) */
  hidden?: boolean;
  /** Halte-/Trägerplatte: halbtransparent, per `setPlatesVisible` ein-/ausblendbar */
  plate?: boolean;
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
  /** Platten und Wellen, die sich gemeinsam ausblenden lassen */
  private extras: THREE.Object3D[] = [];
  private platesVisible = true;
  private shaftMaterial = new THREE.MeshStandardMaterial({ color: 0x6b7280, metalness: 0.6, roughness: 0.35 });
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
  setGears(items: PlacedGear3D[], thickness: number, resetCamera: boolean, b: Bounds, shafts: { x: number; y: number; r: number }[] = []) {
    for (const m of [...this.meshes, ...this.extras]) {
      this.scene.remove(m);
      if (!(m instanceof THREE.Mesh)) continue;
      m.geometry.dispose();
      const mat = m.material as THREE.MeshStandardMaterial;
      if (!this.materials.includes(mat) && mat !== this.shaftMaterial) mat.dispose();
    }
    this.extras = [];
    // Höhe nach den Zahnrädern ausrichten, damit Ein-/Ausblenden der Platten nichts verschiebt
    const gearLayers = items.filter((it) => !it.hidden && !it.plate).map((it) => it.layer);
    const shown = gearLayers.length ? gearLayers : items.map((it) => it.layer);
    const minLayer = Math.min(...shown);
    const maxLayer = Math.max(...shown);
    const z0 = (-(maxLayer - minLayer + 1) * thickness) / 2 - minLayer * thickness;
    this.meshes = items.map((it, i) => {
      let mat: THREE.MeshStandardMaterial;
      if (it.plate)
        mat = new THREE.MeshStandardMaterial({ color: it.color ?? 0x9ca3af, metalness: 0, roughness: 0.4, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide });
      else if (it.color) mat = new THREE.MeshStandardMaterial({ color: it.color, metalness: 0.1, roughness: 0.7 });
      else mat = this.materials[i % this.materials.length];
      const mesh = new THREE.Mesh(gearGeometry(it.gear, thickness, it.helix), mat);
      mesh.position.set(it.x, it.y, z0 + it.layer * thickness);
      if (it.plate) {
        // Kanten betonen, damit die durchsichtige Platte gut zu erkennen ist
        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 20), new THREE.LineBasicMaterial({ color: 0x4b5563 }));
        mesh.add(edges);
        mesh.renderOrder = 1;
        this.extras.push(mesh);
        mesh.visible = this.platesVisible;
      } else mesh.visible = !it.hidden;
      this.scene.add(mesh);
      return mesh;
    });
    // Wellen von der Unterseite der untersten bis zur Oberseite der obersten Platte, etwas überstehend
    if (shafts.length) {
      const all = items.map((it) => it.layer);
      const zBottom = z0 + Math.min(...all) * thickness - thickness;
      const zTop = z0 + (Math.max(...all) + 1) * thickness + thickness;
      for (const s of shafts) {
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(s.r, s.r, zTop - zBottom, 32), this.shaftMaterial);
        rod.rotation.x = Math.PI / 2;
        rod.position.set(s.x, s.y, (zTop + zBottom) / 2);
        rod.visible = this.platesVisible;
        this.scene.add(rod);
        this.extras.push(rod);
      }
    }
    this.base = items.map((it) => ({ x: it.x, y: it.y }));
    if (resetCamera) {
      // Platten sind größer als die Räder: Kamera so wählen, dass sie ganz ins Bild passen
      const box = new THREE.Box3();
      for (const m of this.extras) box.expandByObject(m);
      const minX = Math.min(b.minX, box.isEmpty() ? Infinity : box.min.x);
      const minY = Math.min(b.minY, box.isEmpty() ? Infinity : box.min.y);
      const maxX = Math.max(b.maxX, box.isEmpty() ? -Infinity : box.max.x);
      const maxY = Math.max(b.maxY, box.isEmpty() ? -Infinity : box.max.y);
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      const span = Math.max(maxX - minX, maxY - minY);
      this.controls.target.set(cx, cy, 0);
      this.camera.position.set(cx, cy - span * 1.1, span * 0.9);
      this.controls.update();
    }
  }

  /** Platten und Wellen ein- oder ausblenden */
  setPlatesVisible(v: boolean) {
    this.platesVisible = v;
    for (const m of this.extras) m.visible = v;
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
