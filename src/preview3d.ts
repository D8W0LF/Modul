import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { GearShape } from './gear';
import { gearGeometry } from './export/stl';

/** 3D-Vorschau mit three.js. Wird erst beim ersten Anzeigen erzeugt. */
export class Preview3D {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(40, 1, 0.1, 5000);
  private controls: OrbitControls;
  private meshes: THREE.Mesh[] = [];
  private materials = [
    new THREE.MeshStandardMaterial({ color: 0x3b82f6, metalness: 0.1, roughness: 0.6 }),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.1, roughness: 0.6 }),
  ];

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

  /** Setzt die Zahnräder; `centers` sind die x-Positionen der Mittelpunkte. */
  setGears(gears: GearShape[], centers: number[], thickness: number, resetCamera: boolean) {
    for (const m of this.meshes) {
      this.scene.remove(m);
      m.geometry.dispose();
    }
    this.meshes = gears.map((g, i) => {
      const mesh = new THREE.Mesh(gearGeometry(g, thickness), this.materials[i % 2]);
      mesh.position.set(centers[i], 0, -thickness / 2);
      this.scene.add(mesh);
      return mesh;
    });
    if (resetCamera) {
      const minX = Math.min(...gears.map((g, i) => centers[i] - g.dims.tipRadius));
      const maxX = Math.max(...gears.map((g, i) => centers[i] + g.dims.tipRadius));
      const cx = (minX + maxX) / 2;
      const span = maxX - minX;
      this.controls.target.set(cx, 0, 0);
      this.camera.position.set(cx, -span * 1.1, span * 0.9);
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
