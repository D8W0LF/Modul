import './style.css';
import { validateGear } from './gear';
import { buildTrain, MAX_STAGES, shaftRotations, trainPlate, validateTrain, type GearTrain, type StageParams, type TrainParams } from './train';
import { gearsToSvg } from './export/svg';
import { gearsToDxf } from './export/dxf';
import { stackedGearsToStl } from './export/stl';
import { GEAR_COLORS } from './colors';
import type { Preview3D } from './preview3d';

const STORAGE_KEY = 'modul.params.v1';
const form = document.querySelector<HTMLFormElement>('#params')!;
const stagesEl = document.querySelector<HTMLDivElement>('#stages')!;
const addStageBtn = document.querySelector<HTMLButtonElement>('#addStage')!;
const stageCountEl = form.elements.namedItem('stageCount') as HTMLInputElement;
const svg = document.querySelector<SVGSVGElement>('#svg2d')!;
const info = document.querySelector<HTMLTableElement>('#info')!;
const warningsEl = document.querySelector<HTMLUListElement>('#warnings')!;
const errorsEl = document.querySelector<HTMLDivElement>('#errors')!;
const animateEl = document.querySelector<HTMLInputElement>('#animate')!;
const view2d = document.querySelector<HTMLDivElement>('#view2d')!;
const view3d = document.querySelector<HTMLDivElement>('#view3d')!;
const stlButtons = document.querySelector<HTMLDivElement>('#stlButtons')!;

interface State {
  train: GearTrain;
  thickness: number;
  kerf: number;
  sheetWidth: number;
  plates: boolean;
}
let state: State | null = null;
let view: '2d' | '3d' = '2d';
let preview3d: Preview3D | null = null;
let needsCameraReset = true;
let angle = 0;

// ---------- Stufen ----------
/** Felder der Stufen 2 … n (Stufe 1 sind „Rad 1“ und „Rad 2“). */
function renderStages(count: number) {
  const existing = stagesEl.children.length;
  for (let k = existing + 2; k <= count; k++) {
    const fs = document.createElement('fieldset');
    fs.dataset.stage = String(k);
    fs.innerHTML = `
      <legend>Stufe ${k}</legend>
      <label title="Sitzt fest auf derselben Welle wie das Rad der vorigen Stufe (Doppelrad)">Ritzel Zähnezahl <input name="s${k}_pinion" type="number" step="1" min="6" value="12" /></label>
      <label title="Sitzt auf einer neuen Welle">Rad Zähnezahl <input name="s${k}_gear" type="number" step="1" min="6" value="24" /></label>
      <label title="Bohrung der neuen Welle">Bohrung Ø [mm] <input name="s${k}_bore" type="number" step="0.1" min="0" value="5" /></label>
      <label title="Richtung von der vorigen zur neuen Welle: 0° = nach rechts, 90° = nach oben, 180° = nach links">Richtung [°] <input name="s${k}_angle" type="number" step="5" value="0" /></label>
      <button type="button" class="remove wide">Stufe ${k} entfernen</button>`;
    stagesEl.appendChild(fs);
  }
  while (stagesEl.children.length > Math.max(0, count - 1)) stagesEl.lastElementChild!.remove();
  // nur die letzte Stufe lässt sich entfernen
  stagesEl.querySelectorAll<HTMLButtonElement>('.remove').forEach((b, i, all) => (b.hidden = i !== all.length - 1));
  stageCountEl.value = String(count);
  addStageBtn.disabled = count >= MAX_STAGES;
}

addStageBtn.addEventListener('click', () => {
  const pairEl = form.elements.namedItem('pair') as HTMLInputElement;
  if (!pairEl.checked) pairEl.checked = true;
  else renderStages(Math.min(MAX_STAGES, Number(stageCountEl.value) + 1));
  update();
});
stagesEl.addEventListener('click', (e) => {
  if ((e.target as HTMLElement).classList.contains('remove')) {
    renderStages(Number(stageCountEl.value) - 1);
    update();
  }
});

// ---------- Parameter ----------
function readForm() {
  const fd = new FormData(form);
  const num = (k: string) => Number(fd.get(k));
  const pair = fd.get('pair') === 'on';
  const stageCount = pair ? Math.max(1, num('stageCount') || 1) : 0;
  const stages: StageParams[] = [];
  if (pair) stages.push({ pinionTeeth: num('teeth1'), gearTeeth: num('teeth2'), bore: num('bore2'), angleDeg: 0 });
  for (let k = 2; k <= stageCount; k++)
    stages.push({ pinionTeeth: num(`s${k}_pinion`), gearTeeth: num(`s${k}_gear`), bore: num(`s${k}_bore`), angleDeg: num(`s${k}_angle`) });
  const params: TrainParams = {
    common: { module: num('module'), pressureAngleDeg: num('pressureAngleDeg'), backlash: num('backlash'), clearance: num('clearance') },
    input: { teeth: num('teeth1'), bore: num('bore1') },
    stages,
  };
  return { params, pair, thickness: num('thickness'), kerf: num('kerf'), sheetWidth: num('sheetWidth'), plates: fd.get('plates') === 'on' };
}

function saveForm() {
  const saved: Record<string, string | boolean> = {};
  for (const el of Array.from(form.elements)) {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement) || !el.name) continue;
    saved[el.name] = el instanceof HTMLInputElement && el.type === 'checkbox' ? el.checked : el.value;
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
}

function restoreForm() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (!saved) return;
    renderStages(Math.min(MAX_STAGES, Math.max(1, Number(saved.stageCount) || 1)));
    for (const [k, v] of Object.entries(saved)) {
      const el = form.elements.namedItem(k);
      if (el instanceof HTMLInputElement && el.type === 'checkbox') el.checked = !!v;
      else if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) el.value = String(v);
    }
  } catch {
    /* ungültige gespeicherte Werte ignorieren */
  }
}

const dec = (n: number, d = 2) => n.toFixed(d).replace('.', ',');
const mm = (n: number) => dec(n) + ' mm';

function update() {
  const f = readForm();
  saveForm();
  form.querySelectorAll<HTMLInputElement>('[name=teeth2],[name=bore2]').forEach((el) => (el.disabled = !f.pair));
  stagesEl.hidden = !f.pair;

  const errors = [
    ...(f.pair ? validateTrain(f.params) : validateGear({ ...f.params.common, ...f.params.input }).map((e) => `Rad 1: ${e}`)),
    ...(f.thickness > 0 ? [] : ['Dicke muss größer als 0 sein.']),
    ...(f.kerf >= 0 && f.kerf <= 1 ? [] : ['Schnittbreite muss zwischen 0 und 1 mm liegen.']),
    ...(f.sheetWidth > 0 ? [] : ['Materialbreite muss größer als 0 sein.']),
  ];
  errorsEl.hidden = errors.length === 0;
  errorsEl.innerHTML = errors.map(escape).join('<br>');
  document.querySelectorAll<HTMLButtonElement>('[data-export]').forEach((b) => (b.disabled = errors.length > 0));
  if (errors.length) return;

  const train = buildTrain(f.params);
  renderInfo(train);
  warningsEl.innerHTML = train.warnings.map((w) => `<li>${escape(w)}</li>`).join('');
  renderStlButtons(train);

  const prevShape = state ? state.train.gears.map((g) => g.shaft).join() + state.train.stages.map((s) => s.angle).join() : '';
  state = { train, thickness: f.thickness, kerf: f.kerf, sheetWidth: f.sheetWidth, plates: f.plates };
  if (prevShape !== train.gears.map((g) => g.shaft).join() + train.stages.map((s) => s.angle).join()) needsCameraReset = true;
  draw2d();
  if (preview3d) {
    preview3d.setGears(train.gears.map((g) => ({ gear: g.gear, x: train.shafts[g.shaft].x, y: train.shafts[g.shaft].y, layer: g.layer })), f.thickness, needsCameraReset);
    needsCameraReset = false;
  }
}

function renderInfo(t: GearTrain) {
  const rows: string[][] = [];
  const g = t.gears;
  if (t.stages.length === 0) {
    const d = g[0].gear.dims;
    rows.push(['', 'Rad 1'], ['Teilkreis Ø', mm(2 * d.pitchRadius)], ['Kopfkreis Ø', mm(2 * d.tipRadius)], ['Fußkreis Ø', mm(2 * d.rootRadius)]);
  } else if (t.stages.length === 1) {
    const [a, b] = [g[0].gear.dims, g[1].gear.dims];
    const st = t.stages[0].info;
    rows.push(
      ['', 'Rad 1', 'Rad 2'],
      ['Teilkreis Ø', mm(2 * a.pitchRadius), mm(2 * b.pitchRadius)],
      ['Kopfkreis Ø', mm(2 * a.tipRadius), mm(2 * b.tipRadius)],
      ['Fußkreis Ø', mm(2 * a.rootRadius), mm(2 * b.rootRadius)],
      ['Achsabstand', mm(st.centerDistance)],
      ['Übersetzung', `1 : ${dec(st.ratio, 3)}`],
      ['Profilüberdeckung', dec(st.contactRatio)],
    );
  } else {
    rows.push(['Stufe', 'Zähne', 'Achsabst.', 'Übers.']);
    t.stages.forEach((st, k) =>
      rows.push([String(k + 1), `${g[st.driver].gear.params.teeth} → ${g[st.driven].gear.params.teeth}`, mm(st.info.centerDistance), `1 : ${dec(st.info.ratio)}`]),
    );
    rows.push(['Gesamtübersetzung', `1 : ${dec(t.totalRatio, 3)}`]);
    rows.push(['Abtrieb dreht', t.outputReversed ? 'entgegen dem Antrieb' : 'wie der Antrieb']);
    const last = t.shafts[t.shafts.length - 1];
    rows.push(['Abstand An-/Abtriebswelle', mm(Math.hypot(last.x, last.y))]);
    rows.push(['Kleinste Profilüberdeckung', dec(Math.min(...t.stages.map((s) => s.info.contactRatio)))]);
  }
  const cols = rows[0].length;
  info.innerHTML = rows
    .map((r, i) => {
      const cells = r.slice(1);
      const span = cells.length === 1 && cols > 2 ? ` colspan="${cols - 1}"` : '';
      return `<tr${i === 0 ? ' class="head"' : ''}><th>${escape(r[0])}</th>${cells.map((c) => `<td${span}>${escape(c)}</td>`).join('')}</tr>`;
    })
    .join('');
}

function escape(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

// ---------- 2D-Vorschau ----------
const SVG_NS = 'http://www.w3.org/2000/svg';
let gearGroups: SVGGElement[] = [];

function draw2d() {
  if (!state) return;
  const { train } = state;
  const items = train.gears.map((g, i) => ({ ...g, i, c: train.shafts[g.shaft] }));
  const minX = Math.min(...items.map((it) => it.c.x - it.gear.dims.tipRadius));
  const maxX = Math.max(...items.map((it) => it.c.x + it.gear.dims.tipRadius));
  const minY = Math.min(...items.map((it) => it.c.y - it.gear.dims.tipRadius));
  const maxY = Math.max(...items.map((it) => it.c.y + it.gear.dims.tipRadius));
  const span = Math.max(maxX - minX, maxY - minY);
  const pad = span * 0.05 + 2;
  // y nach oben: SVG-Koordinaten werden unten gespiegelt
  svg.setAttribute('viewBox', `${minX - pad} ${-maxY - pad} ${maxX - minX + 2 * pad} ${maxY - minY + 2 * pad}`);
  const sw = span / 600;
  svg.innerHTML = '';
  const root = document.createElementNS(SVG_NS, 'g');
  root.setAttribute('transform', 'scale(1,-1)');
  svg.appendChild(root);
  gearGroups = [];
  // untere Ebenen zuerst zeichnen
  for (const it of [...items].sort((a, b) => a.layer - b.layer || a.i - b.i)) {
    const g = it.gear;
    const color = GEAR_COLORS[it.i % GEAR_COLORS.length];
    const outer = document.createElementNS(SVG_NS, 'g');
    outer.setAttribute('transform', `translate(${it.c.x},${it.c.y})`);
    const rot = document.createElementNS(SVG_NS, 'g');
    rot.dataset.shaft = String(it.shaft);
    const path = document.createElementNS(SVG_NS, 'path');
    let d = 'M' + g.outline.map(([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`).join('L') + 'Z';
    if (g.boreRadius > 0) {
      const b = g.boreRadius;
      d += `M${b},0A${b},${b} 0 1 0 ${-b},0A${b},${b} 0 1 0 ${b},0Z`;
    }
    path.setAttribute('d', d);
    path.setAttribute('fill', color + '33');
    path.setAttribute('fill-rule', 'evenodd');
    path.setAttribute('stroke', color);
    path.setAttribute('stroke-width', String(sw * 1.5));
    rot.appendChild(path);
    // Markierung zum Erkennen der Drehung
    const mark = document.createElementNS(SVG_NS, 'line');
    mark.setAttribute('x1', String(g.boreRadius || 0));
    mark.setAttribute('x2', String(g.dims.rootRadius * 0.8));
    mark.setAttribute('stroke', color);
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
    gearGroups.push(rot);
  }
  // Wellennummern
  train.shafts.forEach((s, j) => {
    if (train.shafts.length < 3) return;
    const t = document.createElementNS(SVG_NS, 'text');
    t.setAttribute('x', String(s.x));
    t.setAttribute('y', String(-s.y));
    t.setAttribute('transform', 'scale(1,-1)');
    t.setAttribute('font-size', String(sw * 22));
    t.setAttribute('text-anchor', 'middle');
    t.setAttribute('dominant-baseline', 'central');
    t.setAttribute('class', 'shaft-label');
    t.textContent = String(j + 1);
    root.appendChild(t);
  });
  applyRotations();
}

function applyRotations() {
  if (!state) return;
  const r = shaftRotations(state.train, angle);
  gearGroups.forEach((g) => g.setAttribute('transform', `rotate(${(r[Number(g.dataset.shaft)] * 180) / Math.PI})`));
  preview3d?.setRotations(state.train.gears.map((g) => r[g.shaft]));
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

const prefix = (t: GearTrain) => `zahnrad_m${t.params.common.module}`.replace('.', '-');

/** Ein STL-Knopf je Welle; Räder auf derselben Welle werden als ein Teil (Doppelrad) gedruckt. */
function renderStlButtons(t: GearTrain) {
  const multi = t.stages.length > 1;
  const html = t.shafts
    .map((s, j) => {
      const z = s.gears.map((i) => t.gears[i].gear.params.teeth).join('+');
      const label = multi ? `STL Welle ${j + 1} (z${z})` : `STL Rad ${j + 1}`;
      const title = s.gears.length > 1 ? 'Doppelrad für den 3D-Druck: beide Räder als ein Teil' : 'Für 3D-Druck';
      return `<button data-export="stl" data-shaft="${j}" title="${title}">${label}</button>`;
    })
    .join('');
  if (stlButtons.innerHTML !== html) stlButtons.innerHTML = html;
}

document.querySelector('.exports')!.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-export]');
  if (!btn || btn.disabled || !state) return;
  const { train, thickness, kerf, sheetWidth, plates } = state;
  const gears = train.gears.map((g) => g.gear);
  const name = `${prefix(train)}_${gears.map((g) => `z${g.params.teeth}`).join('-')}`;
  const cut = { kerf, sheetWidth, plate: plates && train.stages.length > 0 ? trainPlate(train) : undefined };
  switch (btn.dataset.export) {
    case 'svg':
      return download(gearsToSvg(gears, cut), `${name}.svg`, 'image/svg+xml');
    case 'dxf':
      return download(gearsToDxf(gears, cut), `${name}.dxf`, 'application/dxf');
    case 'stl': {
      const shaft = train.shafts[Number(btn.dataset.shaft)];
      const parts = shaft.gears.map((i) => train.gears[i]);
      const z = parts.map((p) => `z${p.gear.params.teeth}`).join('-');
      return download(stackedGearsToStl(parts.map((p) => p.gear), parts.map((p) => p.layer), thickness), `${prefix(train)}_${z}.stl`, 'model/stl');
    }
  }
});

renderStages(1);
restoreForm();
form.addEventListener('input', update);
update();
requestAnimationFrame(frame);
