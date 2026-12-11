import './style.css';
import { MAX_SHIFT, minShift, suggestShift, validateGear } from './gear';
import { buildTrain, MAX_STAGES, validateTrain, type StageParams, type TrainParams } from './train';
import { validateRack } from './rack';
import { validateRing } from './ring';
import { itemHelix, mm, planetScene, rackScene, ringScene, trainScene, type HelixSettings, type Scene, type ToothStyle } from './scene';
import { validatePlanet, ringTeethOf, type PlanetFixed, type PlanetParams } from './planet';
import { toProfile } from './profile';
import type { BoreKind, FeatureSettings } from './hub';
import { gearsToSvg } from './export/svg';
import { gearsToDxf } from './export/dxf';
import { stackedGearsToStl } from './export/stl';
import { GEAR_COLORS } from './colors';
import type { Preview3D } from './preview3d';

type Mode = 'gears' | 'rack' | 'ring' | 'planet';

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
  scene: Scene;
  thickness: number;
  kerf: number;
  sheetWidth: number;
  plates: boolean;
  helix: HelixSettings;
}
let state: State | null = null;
let view: '2d' | '3d' = '2d';
let preview3d: Preview3D | null = null;
const showPlatesEl = document.querySelector<HTMLInputElement>('#showPlates')!;
const platesToggle = document.querySelector<HTMLLabelElement>('#platesToggle')!;
let hasPlates = false;
/** Schalter „Platten zeigen“ nur in der 3D-Ansicht und nur, wenn es Platten gibt */
function updatePlatesToggle() {
  platesToggle.hidden = !(hasPlates && view === '3d');
}
showPlatesEl.addEventListener('change', () => preview3d?.setPlatesVisible(showPlatesEl.checked));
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
      <label title="Profilverschiebung x des Ritzels (0 = Normalverzahnung)">Ritzel Profilversch. x <input name="s${k}_pinionShift" type="number" step="0.05" min="-0.8" max="1.2" value="0" /></label>
      <label title="Profilverschiebung x des Rads (0 = Normalverzahnung)">Rad Profilversch. x <input name="s${k}_gearShift" type="number" step="0.05" min="-0.8" max="1.2" value="0" /></label>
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
  if (pair) stages.push({ pinionTeeth: num('teeth1'), gearTeeth: num('teeth2'), bore: num('bore2'), angleDeg: 0, gearShift: num('shift2') });
  for (let k = 2; k <= stageCount; k++)
    stages.push({
      pinionTeeth: num(`s${k}_pinion`), gearTeeth: num(`s${k}_gear`), bore: num(`s${k}_bore`), angleDeg: num(`s${k}_angle`),
      pinionShift: num(`s${k}_pinionShift`), gearShift: num(`s${k}_gearShift`),
    });
  const params: TrainParams = {
    common: { module: num('module'), pressureAngleDeg: num('pressureAngleDeg'), backlash: num('backlash'), clearance: num('clearance') },
    input: { teeth: num('teeth1'), bore: num('bore1'), shift: num('shift1') },
    stages,
  };
  const style = (['straight', 'helical', 'herringbone'].includes(String(fd.get('toothStyle'))) ? fd.get('toothStyle') : 'straight') as ToothStyle;
  const mode = (['gears', 'rack', 'ring', 'planet'].includes(String(fd.get('mode'))) ? fd.get('mode') : 'gears') as Mode;
  return {
    mode,
    params,
    pair,
    rack: { teeth: num('rackTeeth'), back: num('rackBack') },
    ring: { teeth: num('ringTeeth'), rim: num('ringRim') },
    planet: {
      common: params.common,
      sun: { teeth: num('teeth1'), bore: num('bore1'), shift: num('shift1') },
      planet: { teeth: num('planetTeeth'), bore: num('planetBore'), count: num('planetCount') },
      ringRim: num('planetRim'),
      carrierBore: num('carrierBore'),
      fixed: (['ring', 'carrier', 'sun'].includes(String(fd.get('planetFixed'))) ? fd.get('planetFixed') : 'ring') as PlanetFixed,
    } satisfies PlanetParams,
    carrier: fd.get('carrier') === 'on',
    thickness: num('thickness'),
    kerf: num('kerf'), sheetWidth: num('sheetWidth'),
    plates: fd.get('plates') === 'on',
    helix: { style, angleDeg: num('helixAngle') } satisfies HelixSettings,
    features: {
      boreKind: (['round', 'd', 'key'].includes(String(fd.get('boreKind'))) ? fd.get('boreKind') : 'round') as BoreKind,
      flatDepth: num('flatDepth'),
      hub: fd.get('hubOn') === 'on' ? { diameter: num('hubDiameter'), height: num('hubHeight'), screw: num('hubScrew') } : { diameter: 0, height: 0, screw: 0 },
      scope: fd.get('featureScope') === 'all' ? 'all' : 'input',
      spokes: { count: num('spokes'), web: num('spokeWeb') },
    } satisfies FeatureSettings,
  };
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

function update() {
  const f = readForm();
  saveForm();
  document.querySelectorAll<HTMLElement>('[data-modes]').forEach((el) => (el.hidden = !el.dataset.modes!.split(' ').includes(f.mode)));
  document.querySelector('#pinionLegend')!.textContent =
    f.mode === 'gears' ? 'Rad 1 (Antrieb)' : f.mode === 'planet' ? 'Sonnenrad (Mitte)' : 'Ritzel (Antrieb)';
  const zr = ringTeethOf(f.planet);
  document.querySelector('#planetRingTeeth')!.textContent = Number.isFinite(zr) ? String(zr) : '–';
  document.querySelectorAll<HTMLElement>('[data-helix]').forEach((el) => (el.hidden = f.helix.style === 'straight'));
  document.querySelectorAll<HTMLElement>('[data-bore]').forEach((el) => (el.hidden = el.dataset.bore !== f.features.boreKind));
  document.querySelectorAll<HTMLElement>('[data-hub]').forEach((el) => (el.hidden = !(f.features.hub.diameter > 0)));
  document.querySelectorAll<HTMLElement>('[data-spokes]').forEach((el) => (el.hidden = !(f.features.spokes.count > 0)));
  document.querySelector('#shift1Label')!.firstChild!.textContent =
    f.mode === 'ring' ? 'Profilverschiebung x (auch Hohlrad) ' : f.mode === 'planet' ? 'Profilverschiebung x (Planeten/Hohlrad: −x) ' : 'Profilverschiebung x ';
  form.querySelectorAll<HTMLInputElement>('[name=teeth2],[name=bore2],[name=shift2]').forEach((el) => (el.disabled = !f.pair));
  stagesEl.hidden = !f.pair || f.mode !== 'gears';

  const pinionErrors = () => validateGear({ ...f.params.common, ...f.params.input }).map((e) => `Ritzel: ${e}`);
  const errors = [
    ...(f.mode === 'gears'
      ? f.pair
        ? validateTrain(f.params)
        : validateGear({ ...f.params.common, ...f.params.input }).map((e) => `Rad 1: ${e}`)
      : f.mode === 'rack'
        ? [...pinionErrors(), ...validateRack({ ...f.params.common, ...f.rack })]
        : f.mode === 'planet'
          ? validatePlanet(f.planet)
          : [
            ...pinionErrors(),
            ...validateRing({ ...f.params.common, ...f.ring }),
            ...(f.ring.teeth > f.params.input.teeth ? [] : ['Das Hohlrad braucht mehr Zähne als das Ritzel.']),
          ]),
    ...(f.thickness > 0 ? [] : ['Dicke muss größer als 0 sein.']),
    ...(f.helix.style === 'straight' || (f.helix.angleDeg > 0 && f.helix.angleDeg <= 45) ? [] : ['Schrägungswinkel muss zwischen 1° und 45° liegen.']),
    ...(f.kerf >= 0 && f.kerf <= 1 ? [] : ['Schnittbreite muss zwischen 0 und 1 mm liegen.']),
    ...(f.sheetWidth > 0 ? [] : ['Materialbreite muss größer als 0 sein.']),
  ];
  if (errors.length) return showErrors(errors);

  const pinion = { teeth: f.params.input.teeth, bore: f.params.input.bore, shift: f.params.input.shift };
  let rackLength = 0;
  let planetDiameter = 0;
  let scene: Scene;
  if (f.mode === 'rack') {
    const rs = rackScene({ common: f.params.common, pinion, rack: f.rack }, f.features);
    rackLength = rs.rack.xMax - rs.rack.xMin;
    scene = rs;
  } else if (f.mode === 'planet') {
    const ps = planetScene(f.planet, f.carrier, f.features);
    planetDiameter = 2 * ps.gearbox.ring.outerRadius;
    scene = ps;
  }
  else if (f.mode === 'ring') scene = ringScene({ common: f.params.common, pinion, ring: f.ring }, f.features);
  else scene = trainScene(buildTrain(f.params), f.plates, f.features, f.thickness);
  showErrors(scene.errors);
  if (scene.errors.length) return;
  const warnings = [...scene.warnings];
  {
    if (planetDiameter > f.sheetWidth)
      warnings.push(`Lasercut: Das Hohlrad (Ø ${dec(planetDiameter, 0)} mm) ist breiter als das Material (${dec(f.sheetWidth, 0)} mm).`);
    if (rackLength > f.sheetWidth)
      warnings.push(`Lasercut: Die Zahnstange ist länger als die Materialbreite (${dec(f.sheetWidth, 0)} mm). Weniger Zähne wählen oder in mehreren Stücken schneiden.`);
  }
  const helical = f.helix.style !== 'straight';
  if (helical) {
    const m = f.params.common.module;
    const beta = (f.helix.angleDeg * Math.PI) / 180;
    // Sprungüberdeckung je schräger Hälfte: b · tan β / (π · m)
    const width = f.helix.style === 'herringbone' ? f.thickness / 2 : f.thickness;
    scene.info.push(
      ['', f.helix.style === 'herringbone' ? 'Pfeilverzahnung (3D)' : 'Schrägverzahnung (3D)'],
      ['Schrägungswinkel β', `${dec(f.helix.angleDeg, 0)}°`],
      ['Normalmodul', mm(m * Math.cos(beta))],
      ['Sprungüberdeckung', dec((width * Math.tan(beta)) / (Math.PI * m))],
    );
    if (f.helix.style === 'helical') warnings.push('Schrägverzahnung drückt die Räder seitlich (axial). Räder auf der Welle gegen Verrutschen sichern, z. B. mit Stellring oder Bund.');
    if (f.helix.style === 'herringbone' && f.mode === 'planet')
      warnings.push('Pfeilverzahnung im Planetengetriebe: Die Planeten lassen sich nicht axial ins Hohlrad schieben. Entweder alles zusammen in einem Druck („print-in-place“) oder das Hohlrad waagerecht in zwei Hälften teilen.');
    if (f.helix.style === 'herringbone' && f.mode === 'rack')
      warnings.push('Pfeilverzahnung an der Zahnstange: Das Ritzel muss von oben eingesetzt werden, seitlich einschieben geht nicht.');
  }
  renderInfo(scene.info);
  warningsEl.innerHTML = warnings.map((w) => `<li>${escape(w)}</li>`).join('');
  renderStlButtons(scene);
  hasPlates = scene.items.some((it) => it.plate);
  updatePlatesToggle();

  if (!state || state.scene.layoutKey !== scene.layoutKey) needsCameraReset = true;
  state = { scene, thickness: f.thickness, kerf: f.kerf, sheetWidth: f.sheetWidth, plates: f.plates, helix: f.helix };
  draw2d();
  if (preview3d) {
    preview3d.setGears(
      scene.items.map((it) => ({ gear: it.shape, x: it.x, y: it.y, layer: it.layer, hidden: it.hidden, plate: it.plate, color: it.color, helix: itemHelix(it, f.helix) })),
      f.thickness, needsCameraReset, scene.bounds, scene.shafts3d,
    );
    preview3d.setPlatesVisible(showPlatesEl.checked);
    needsCameraReset = false;
    applyPoses();
  }
}

const dec = (n: number, d = 2) => n.toFixed(d).replace('.', ',');

function showErrors(errors: string[]) {
  errorsEl.hidden = errors.length === 0;
  errorsEl.innerHTML = errors.map(escape).join('<br>');
  document.querySelectorAll<HTMLButtonElement>('[data-export]').forEach((b) => (b.disabled = errors.length > 0));
}

function renderInfo(rows: string[][]) {
  const cols = rows[0].length;
  info.innerHTML = rows
    .map((r, i) => {
      const cells = r.slice(1);
      const head = i === 0 || r[0] === '';
      const span = cells.length === 1 && cols > 2 ? ` colspan="${cols - 1}"` : '';
      return `<tr${head ? ' class="head"' : ''}><th>${escape(r[0])}</th>${cells.map((c) => `<td${span}>${escape(c)}</td>`).join('')}</tr>`;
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
  const { scene } = state;
  const { minX, maxX, minY, maxY } = scene.bounds;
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
  const items = scene.items.map((it, i) => ({ ...it, i }));
  const path = (pts: [number, number][]) => 'M' + pts.map(([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`).join('L') + 'Z';
  // untere Ebenen zuerst zeichnen
  for (const it of [...items].sort((a, b) => a.layer - b.layer || a.i - b.i)) {
    if (it.hidden) continue;
    const p = toProfile(it.shape);
    const color = it.color ?? GEAR_COLORS[it.i % GEAR_COLORS.length];
    const outer = document.createElementNS(SVG_NS, 'g');
    outer.dataset.x = String(it.x);
    outer.dataset.y = String(it.y);
    outer.setAttribute('transform', `translate(${it.x},${it.y})`);
    const rot = document.createElementNS(SVG_NS, 'g');
    const el = document.createElementNS(SVG_NS, 'path');
    let d = path(p.outline);
    for (const c of p.inner) d += path(c);
    for (const h of p.holes) d += `M${h.cx + h.r},${h.cy}A${h.r},${h.r} 0 1 0 ${h.cx - h.r},${h.cy}A${h.r},${h.r} 0 1 0 ${h.cx + h.r},${h.cy}Z`;
    el.setAttribute('d', d);
    el.setAttribute('fill', color + '33');
    el.setAttribute('fill-rule', 'evenodd');
    el.setAttribute('stroke', color);
    el.setAttribute('stroke-width', String(sw * 1.5));
    rot.appendChild(el);
    if (it.mark) {
      // Markierung zum Erkennen der Drehung
      const inner = p.inner.length ? Math.min(...p.inner[0].map(([x, y]) => Math.hypot(x, y))) : 0;
      const outerR = p.outerCircle ?? 0;
      const mark = document.createElementNS(SVG_NS, 'line');
      if (inner > 0) {
        mark.setAttribute('x1', String(inner + (outerR - inner) * 0.6));
        mark.setAttribute('x2', String(outerR * 0.97));
      } else {
        const g = 'kind' in it.shape ? undefined : it.shape;
        mark.setAttribute('x1', String(g?.features?.boreExtent ?? p.holes[0]?.r ?? 0));
        mark.setAttribute('x2', String(g?.features?.innerRing ?? (g ? g.dims.rootRadius * 0.8 : 0)));
      }
      mark.setAttribute('stroke', color);
      mark.setAttribute('stroke-width', String(sw * 2));
      rot.appendChild(mark);
    }
    outer.appendChild(rot);
    if (it.pitch) {
      const pl = 'circle' in it.pitch ? document.createElementNS(SVG_NS, 'circle') : document.createElementNS(SVG_NS, 'line');
      if ('circle' in it.pitch) pl.setAttribute('r', String(it.pitch.circle));
      else {
        pl.setAttribute('x1', String(it.pitch.line[0]));
        pl.setAttribute('x2', String(it.pitch.line[1]));
      }
      pl.setAttribute('fill', 'none');
      pl.setAttribute('stroke', '#6b7280');
      pl.setAttribute('stroke-width', String(sw));
      pl.setAttribute('stroke-dasharray', `${sw * 8} ${sw * 4}`);
      // Teilkreis bewegt sich mit, dreht aber nicht
      outer.appendChild(pl);
    }
    root.appendChild(outer);
    gearGroups[it.i] = outer;
  }
  // Wellennummern
  for (const l of scene.shaftLabels) {
    const t = document.createElementNS(SVG_NS, 'text');
    t.setAttribute('x', String(l.x));
    t.setAttribute('y', String(-l.y));
    t.setAttribute('transform', 'scale(1,-1)');
    t.setAttribute('font-size', String(sw * 22));
    t.setAttribute('text-anchor', 'middle');
    t.setAttribute('dominant-baseline', 'central');
    t.setAttribute('class', 'shaft-label');
    t.textContent = l.text;
    root.appendChild(t);
  }
  applyPoses();
}

function applyPoses() {
  if (!state) return;
  const poses = state.scene.pose(angle);
  gearGroups.forEach((g, i) => {
    const p = poses[i];
    g.setAttribute('transform', `translate(${Number(g.dataset.x) + p.dx},${Number(g.dataset.y) + p.dy})`);
    (g.firstElementChild as SVGGElement).setAttribute('transform', `rotate(${(p.rot * 180) / Math.PI})`);
  });
  preview3d?.setPoses(poses);
}

// ---------- Ansicht & Animation ----------
document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((btn) =>
  btn.addEventListener('click', async () => {
    view = btn.dataset.view as '2d' | '3d';
    document.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('active', b === btn));
    view2d.hidden = view !== '2d';
    view3d.hidden = view !== '3d';
    updatePlatesToggle();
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
    applyPoses();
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

/** Ein STL-Knopf je Teil; Räder auf derselben Welle werden als ein Teil (Doppelrad) gedruckt. */
function renderStlButtons(scene: Scene) {
  const html = scene.stl.map((p, j) => `<button data-export="stl" data-part="${j}" title="${escape(p.title)}">${escape(p.label)}</button>`).join('');
  if (stlButtons.innerHTML !== html) stlButtons.innerHTML = html;
}

document.querySelector('.exports')!.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-export]');
  if (!btn || btn.disabled || !state) return;
  const { scene, thickness, kerf, sheetWidth, helix } = state;
  const cut = { kerf, sheetWidth, plate: scene.cut.plate };
  switch (btn.dataset.export) {
    case 'svg':
      return download(gearsToSvg(scene.cut.shapes, cut), `${scene.name}.svg`, 'image/svg+xml');
    case 'dxf':
      return download(gearsToDxf(scene.cut.shapes, cut), `${scene.name}.dxf`, 'application/dxf');
    case 'stl': {
      const part = scene.stl[Number(btn.dataset.part)];
      const items = part.items.map((i) => scene.items[i]);
      const file = helix.style === 'straight' ? part.file : part.file.replace(/\.stl$/, helix.style === 'herringbone' ? '_pfeil.stl' : `_schraeg${Math.round(helix.angleDeg)}.stl`);
      return download(stackedGearsToStl(items.map((it) => it.shape), items.map((it) => it.layer), thickness, items.map((it) => itemHelix(it, helix))), file, 'model/stl');
    }
  }
});

// ---------- Profilverschiebung vorschlagen ----------
document.querySelector('#suggestShift')!.addEventListener('click', () => {
  const f = readForm();
  const alpha = f.params.common.pressureAngleDeg;
  const set = (name: string, x: number) => {
    const el = form.elements.namedItem(name) as HTMLInputElement | null;
    if (el) el.value = String(+x.toFixed(2));
  };
  const z1 = f.params.input.teeth;
  if (f.mode === 'planet') {
    // Sonne +x, Planeten −x: nur so viel, dass die Planeten selbst keinen Unterschnitt bekommen
    const room = Math.max(0, Math.floor(-minShift(f.planet.planet.teeth, alpha) * 20 + 1e-9) / 20);
    set('shift1', Math.min(suggestShift(z1, alpha), room));
  } else {
    set('shift1', Math.min(MAX_SHIFT, suggestShift(z1, alpha)));
    if (f.mode === 'gears') {
      set('shift2', suggestShift(num('teeth2'), alpha));
      for (let k = 2; k <= Number(stageCountEl.value); k++) {
        set(`s${k}_pinionShift`, suggestShift(num(`s${k}_pinion`), alpha));
        set(`s${k}_gearShift`, suggestShift(num(`s${k}_gear`), alpha));
      }
    }
  }
  update();
});
const num = (name: string) => Number((form.elements.namedItem(name) as HTMLInputElement | null)?.value);

renderStages(1);
restoreForm();
form.addEventListener('input', update);
update();
requestAnimationFrame(frame);
