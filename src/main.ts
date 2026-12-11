import './style.css';
import { buildGear, pairInfo, validateGear, type GearParams, type GearShape } from './gear';
import { gearsToSvg } from './export/svg';
import { gearsToDxf } from './export/dxf';
import { gearToStl } from './export/stl';
import type { Preview3D } from './preview3d';

const STORAGE_KEY = 'modul.params.v1';
const form = document.querySelector<HTMLFormElement>('#params')!;
const svg = document.querySelector<SVGSVGElement>('#svg2d')!;
const info = document.querySelector<HTMLTableElement>('#info')!;
const warningsEl = document.querySelector<HTMLUListElement>('#warnings')!;
const errorsEl = document.querySelector<HTMLDivElement>('#errors')!;
const animateEl = document.querySelector<HTMLInputElement>('#animate')!;
const view2d = document.querySelector<HTMLDivElement>('#view2d')!;
const view3d = document.querySelector<HTMLDivElement>('#view3d')!;

interface State {
  gears: GearShape[];
  centers: number[];
  thickness: number;
}
let state: State | null = null;
let view: '2d' | '3d' = '2d';
let preview3d: Preview3D | null = null;
let needsCameraReset = true;
let angle = 0;

// ---------- Parameter ----------
function readForm() {
  const fd = new FormData(form);
  const num = (k: string) => Number(fd.get(k));
  return {
    module: num('module'),
    pressureAngleDeg: num('pressureAngleDeg'),
    backlash: num('backlash'),
    clearance: num('clearance'),
    thickness: num('thickness'),
    teeth1: num('teeth1'),
    bore1: num('bore1'),
    teeth2: num('teeth2'),
    bore2: num('bore2'),
    pair: fd.get('pair') === 'on',
  };
}

function restoreForm() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (!saved) return;
    for (const [k, v] of Object.entries(saved)) {
      const el = form.elements.namedItem(k);
      if (el instanceof HTMLInputElement && el.type === 'checkbox') el.checked = !!v;
      else if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) el.value = String(v);
    }
  } catch {
    /* ungültige gespeicherte Werte ignorieren */
  }
}

function update() {
  const f = readForm();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(f));
  const common = { module: f.module, pressureAngleDeg: f.pressureAngleDeg, backlash: f.backlash, clearance: f.clearance };
  const p1: GearParams = { ...common, teeth: f.teeth1, bore: f.bore1 };
  const p2: GearParams = { ...common, teeth: f.teeth2, bore: f.bore2 };
  form.querySelectorAll<HTMLInputElement>('[name=teeth2],[name=bore2]').forEach((el) => (el.disabled = !f.pair));

  const errors = [
    ...validateGear(p1).map((e) => `Rad 1: ${e}`),
    ...(f.pair ? validateGear(p2).map((e) => `Rad 2: ${e}`) : []),
    ...(f.thickness > 0 ? [] : ['Dicke muss größer als 0 sein.']),
  ];
  errorsEl.hidden = errors.length === 0;
  errorsEl.innerHTML = errors.map(escape).join('<br>');
  document.querySelectorAll<HTMLButtonElement>('[data-export]').forEach((b) => {
    b.disabled = errors.length > 0 || (b.dataset.export === 'stl2' && !f.pair);
  });
  if (errors.length) return;

  const g1 = buildGear(p1);
  const gears = [g1];
  const centers = [0];
  const rows: [string, string, string?][] = [];
  const mm = (n: number) => n.toFixed(2).replace('.', ',') + ' mm';
  if (f.pair) {
    const g2 = buildGear(p2);
    const pi = pairInfo(g1, g2);
    gears.push(g2);
    centers.push(pi.centerDistance);
    rows.push(['', 'Rad 1', 'Rad 2']);
    rows.push(['Teilkreis Ø', mm(2 * g1.dims.pitchRadius), mm(2 * g2.dims.pitchRadius)]);
    rows.push(['Kopfkreis Ø', mm(2 * g1.dims.tipRadius), mm(2 * g2.dims.tipRadius)]);
    rows.push(['Fußkreis Ø', mm(2 * g1.dims.rootRadius), mm(2 * g2.dims.rootRadius)]);
    rows.push(['Achsabstand', mm(pi.centerDistance)]);
    rows.push(['Übersetzung', `1 : ${pi.ratio.toFixed(3).replace('.', ',')}`]);
    rows.push(['Profilüberdeckung', pi.contactRatio.toFixed(2).replace('.', ',')]);
    warningsEl.innerHTML = pi.warnings.map((w) => `<li>${escape(w)}</li>`).join('');
  } else {
    rows.push(['', 'Rad 1']);
    rows.push(['Teilkreis Ø', mm(2 * g1.dims.pitchRadius)]);
    rows.push(['Kopfkreis Ø', mm(2 * g1.dims.tipRadius)]);
    rows.push(['Fußkreis Ø', mm(2 * g1.dims.rootRadius)]);
    warningsEl.innerHTML = '';
  }
  info.innerHTML = rows
    .map(([a, b, c], i) => `<tr${i === 0 ? ' class="head"' : ''}><th>${a}</th><td${c === undefined && i > 0 ? ' colspan="2"' : ''}>${b}</td>${c !== undefined ? `<td>${c}</td>` : ''}</tr>`)
    .join('');

  const prevCount = state?.gears.length;
  state = { gears, centers, thickness: f.thickness };
  if (prevCount !== gears.length) needsCameraReset = true;
  draw2d();
  if (preview3d) {
    preview3d.setGears(gears, centers, f.thickness, needsCameraReset);
    needsCameraReset = false;
  }
}

function escape(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

// ---------- Drehwinkel ----------
/** Drehwinkel je Rad, so dass die Zähne kämmen: Rad 2 ist um eine halbe Teilung versetzt. */
function rotations(): number[] {
  if (!state) return [];
  const [g1, g2] = state.gears;
  const r = [angle];
  if (g2) r.push(Math.PI + Math.PI / g2.params.teeth - (angle * g1.params.teeth) / g2.params.teeth);
  return r;
}

// ---------- 2D-Vorschau ----------
const SVG_NS = 'http://www.w3.org/2000/svg';
let gearGroups: SVGGElement[] = [];

function draw2d() {
  if (!state) return;
  const { gears, centers } = state;
  const minX = Math.min(...gears.map((g, i) => centers[i] - g.dims.tipRadius));
  const maxX = Math.max(...gears.map((g, i) => centers[i] + g.dims.tipRadius));
  const maxR = Math.max(...gears.map((g) => g.dims.tipRadius));
  const pad = maxR * 0.1 + 2;
  svg.setAttribute('viewBox', `${minX - pad} ${-maxR - pad} ${maxX - minX + 2 * pad} ${2 * maxR + 2 * pad}`);
  const sw = (maxX - minX) / 600;
  const colors = ['#3b82f6', '#f59e0b'];
  svg.innerHTML = '';
  const root = document.createElementNS(SVG_NS, 'g');
  root.setAttribute('transform', 'scale(1,-1)');
  svg.appendChild(root);
  gearGroups = gears.map((g, i) => {
    const outer = document.createElementNS(SVG_NS, 'g');
    outer.setAttribute('transform', `translate(${centers[i]},0)`);
    const rot = document.createElementNS(SVG_NS, 'g');
    const path = document.createElementNS(SVG_NS, 'path');
    let d = 'M' + g.outline.map(([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`).join('L') + 'Z';
    if (g.boreRadius > 0) {
      const b = g.boreRadius;
      d += `M${b},0A${b},${b} 0 1 0 ${-b},0A${b},${b} 0 1 0 ${b},0Z`;
    }
    path.setAttribute('d', d);
    path.setAttribute('fill', colors[i] + '33');
    path.setAttribute('fill-rule', 'evenodd');
    path.setAttribute('stroke', colors[i]);
    path.setAttribute('stroke-width', String(sw * 1.5));
    rot.appendChild(path);
    // Markierung zum Erkennen der Drehung
    const mark = document.createElementNS(SVG_NS, 'line');
    mark.setAttribute('x1', String(g.boreRadius || 0));
    mark.setAttribute('x2', String(g.dims.rootRadius * 0.8));
    mark.setAttribute('stroke', colors[i]);
    mark.setAttribute('stroke-width', String(sw * 2));
    rot.appendChild(mark);
    outer.appendChild(rot);
    const pitch = document.createElementNS(SVG_NS, 'circle');
    pitch.setAttribute('r', String(g.dims.pitchRadius));
    pitch.setAttribute('fill', 'none');
    pitch.setAttribute('stroke', '#6b7280');
    pitch.setAttribute('stroke-width', String(sw));
    pitch.setAttribute('stroke-dasharray', `${sw * 8} ${sw * 4}`);
    outer.appendChild(pitch);
    root.appendChild(outer);
    return rot;
  });
  applyRotations();
}

function applyRotations() {
  const r = rotations();
  gearGroups.forEach((g, i) => g.setAttribute('transform', `rotate(${(r[i] * 180) / Math.PI})`));
  preview3d?.setRotations(r);
}

// ---------- Ansicht & Animation ----------
document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((btn) =>
  btn.addEventListener('click', async () => {
    view = btn.dataset.view as '2d' | '3d';
    document.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('active', b === btn));
    view2d.hidden = view !== '2d';
    view3d.hidden = view !== '3d';
    if (view === '3d' && !preview3d) {
      const { Preview3D } = await import('./preview3d');
      preview3d = new Preview3D(view3d);
      needsCameraReset = true;
      update();
    }
  }),
);

let last = performance.now();
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (animateEl.checked && state) {
    angle += dt * 0.5;
    applyRotations();
  }
  if (view === '3d') preview3d?.render();
  requestAnimationFrame(frame);
}

// ---------- Export ----------
function download(data: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function baseName(g: GearShape) {
  return `zahnrad_m${g.params.module}_z${g.params.teeth}`.replace('.', '-');
}

document.querySelectorAll<HTMLButtonElement>('[data-export]').forEach((btn) =>
  btn.addEventListener('click', () => {
    if (!state) return;
    const { gears, thickness } = state;
    const pairName = gears.map((g) => `z${g.params.teeth}`).join('-');
    const prefix = `zahnrad_m${gears[0].params.module}`.replace('.', '-');
    switch (btn.dataset.export) {
      case 'svg':
        return download(gearsToSvg(gears), `${prefix}_${pairName}.svg`, 'image/svg+xml');
      case 'dxf':
        return download(gearsToDxf(gears), `${prefix}_${pairName}.dxf`, 'application/dxf');
      case 'stl1':
        return download(gearToStl(gears[0], thickness), `${baseName(gears[0])}.stl`, 'model/stl');
      case 'stl2':
        if (gears[1]) download(gearToStl(gears[1], thickness), `${baseName(gears[1])}.stl`, 'model/stl');
    }
  }),
);

restoreForm();
form.addEventListener('input', update);
update();
requestAnimationFrame(frame);
