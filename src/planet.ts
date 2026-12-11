/**
 * Planetengetriebe: Sonnenrad in der Mitte, mehrere Planetenräder auf einem Träger (Steg)
 * und ein Hohlrad außen. Zahnform und Eingriffsprüfung kommen aus gear.ts und ring.ts.
 */
import { buildGear, pairInfo, validateGear, type GearShape, type PairInfo } from './gear';
import { buildRing, ringPairInfo, validateRing, type RingGear, type RingPairInfo } from './ring';
import { circlePoints, type Profile } from './profile';
import type { CommonParams } from './train';

/** Welches Teil festgehalten wird. Daraus folgen Antrieb und Abtrieb. */
export type PlanetFixed = 'ring' | 'carrier' | 'sun';

export const MAX_PLANETS = 12;

export interface PlanetParams {
  common: CommonParams;
  /**
   * Profilverschiebung x der Sonne. Planeten und Hohlrad bekommen −x, damit alle Achsabstände
   * gleich bleiben (V-Null-Getriebe): kleine Sonnen ohne Unterschnitt.
   */
  sun: { teeth: number; bore: number; shift?: number };
  planet: { teeth: number; bore: number; count: number };
  /** Wandstärke des Hohlrads außerhalb des Zahnfußes */
  ringRim: number;
  /** Bohrung in der Mitte des Trägers (Abtriebswelle) */
  carrierBore: number;
  fixed: PlanetFixed;
}

export interface PlanetGearbox {
  params: PlanetParams;
  sun: GearShape;
  planet: GearShape;
  ring: RingGear;
  ringTeeth: number;
  /** Abstand Sonnenmitte – Planetenmitte */
  centerDistance: number;
  /** Lage der Planeten (Winkel in Ruhelage) */
  planetAngles: number[];
  /** true, wenn die Planeten gleichmäßig verteilt sind */
  evenlySpaced: boolean;
  /** Übersetzung Antrieb : Abtrieb (negativ = Abtrieb dreht entgegen) */
  ratio: number;
  input: 'sun' | 'ring' | 'carrier';
  output: 'sun' | 'ring' | 'carrier';
  sunPlanet: PairInfo;
  planetRing: RingPairInfo;
  /** Trägerplatte Abtriebsseite (Bohrung für die Abtriebswelle) und Antriebsseite (Durchgang für die Sonnenwelle) */
  carrierOut: Profile;
  carrierIn: Profile;
  carrierRadius: number;
  /** kleinster Abstand zwischen den Köpfen benachbarter Planeten in mm (negativ = sie überschneiden sich) */
  planetGap: number;
  warnings: string[];
}

const fmt = (n: number) => String(+n.toFixed(2)).replace('.', ',');
export const PART_NAMES = { sun: 'Sonnenrad', ring: 'Hohlrad', carrier: 'Planetenträger' } as const;

export const ringTeethOf = (p: PlanetParams) => p.sun.teeth + 2 * p.planet.teeth;

export function validatePlanet(p: PlanetParams): string[] {
  const e: string[] = [];
  e.push(...validateGear({ ...p.common, ...p.sun }).map((x) => `Sonnenrad: ${x}`));
  e.push(...validateGear({ ...p.common, teeth: p.planet.teeth, bore: p.planet.bore, shift: -(p.sun.shift ?? 0) }).map((x) => `Planeten: ${x}`));
  if (!Number.isInteger(p.planet.count) || p.planet.count < 2 || p.planet.count > MAX_PLANETS)
    e.push(`Anzahl der Planeten muss eine ganze Zahl zwischen 2 und ${MAX_PLANETS} sein.`);
  if (e.length) return e;
  e.push(...validateRing({ ...p.common, teeth: ringTeethOf(p), rim: p.ringRim }));
  if (!(p.carrierBore >= 0)) e.push('Bohrung des Trägers darf nicht negativ sein.');
  return e;
}

/** Zusammenbaubedingung: Planeten lassen sich genau dann gleichmäßig verteilen, wenn (z_Sonne + z_Hohlrad) / Anzahl ganzzahlig ist. */
export const evenlyAssemblable = (sunTeeth: number, planetTeeth: number, count: number) =>
  (2 * sunTeeth + 2 * planetTeeth) % count === 0;

/**
 * Winkel der Planeten. Gleichmäßig, wenn möglich; sonst je Planet der nächstgelegene Winkel,
 * an dem er gleichzeitig mit Sonne und Hohlrad kämmt (Vielfache von 2π / (z_Sonne + z_Hohlrad)).
 */
export function planetAngles(sunTeeth: number, ringTeeth: number, count: number): number[] {
  const s = sunTeeth + ringTeeth;
  return Array.from({ length: count }, (_, k) => (2 * Math.PI * Math.round((k * s) / count)) / s);
}

/** Wie viele Planeten passen höchstens nebeneinander (mit `gap` mm Luft zwischen den Köpfen)? */
export function maxPlanets(centerDistance: number, planetTipRadius: number, gap: number): number {
  const h = (planetTipRadius + gap / 2) / centerDistance;
  if (h >= 1) return 1;
  return Math.floor(Math.PI / Math.asin(h) + 1e-9);
}

/** Andere Zähnezahlen der Sonne in der Nähe, mit denen sich die Planeten gleichmäßig verteilen lassen. */
export function suggestSunTeeth(p: PlanetParams): number[] {
  const out: number[] = [];
  for (let d = 1; d <= p.planet.count && out.length < 2; d++)
    for (const z of [p.sun.teeth - d, p.sun.teeth + d])
      if (z >= 6 && evenlyAssemblable(z, p.planet.teeth, p.planet.count) && !out.includes(z)) out.push(z);
  return out.sort((a, b) => a - b);
}

export function carrierPlate(radius: number, planetR: number, angles: number[], planetBore: number, centerHole: number): Profile {
  const holes = angles.filter(() => planetBore > 0).map((a) => ({ cx: planetR * Math.cos(a), cy: planetR * Math.sin(a), r: planetBore / 2 }));
  if (centerHole > 0) holes.push({ cx: 0, cy: 0, r: centerHole / 2 });
  return { kind: 'profile', outline: circlePoints(radius), outerCircle: radius, inner: [], holes };
}

export function buildPlanet(p: PlanetParams): PlanetGearbox {
  const errors = validatePlanet(p);
  if (errors.length) throw new Error(errors.join(' '));
  const zs = p.sun.teeth, zp = p.planet.teeth, n = p.planet.count;
  const zr = ringTeethOf(p);
  const sun = buildGear({ ...p.common, ...p.sun });
  const xs = p.sun.shift ?? 0;
  const planet = buildGear({ ...p.common, teeth: zp, bore: p.planet.bore, shift: -xs });
  const ring = buildRing({ ...p.common, teeth: zr, rim: p.ringRim, shift: -xs });
  const a = sun.dims.pitchRadius + planet.dims.pitchRadius;
  const angles = planetAngles(zs, zr, n);
  const evenlySpaced = evenlyAssemblable(zs, zp, n);

  // Übersetzungen nach Willis: (ω_S − ω_T) / (ω_H − ω_T) = −z_H / z_S
  let ratio: number, input: PlanetGearbox['input'], output: PlanetGearbox['output'];
  if (p.fixed === 'ring') [ratio, input, output] = [1 + zr / zs, 'sun', 'carrier'];
  else if (p.fixed === 'carrier') [ratio, input, output] = [-zr / zs, 'sun', 'ring'];
  else [ratio, input, output] = [1 + zs / zr, 'ring', 'carrier'];

  const m = p.common.module;
  const sunPlanet = pairInfo(sun, planet);
  const planetRing = ringPairInfo(planet, ring);

  // Träger: Lochkreis = Achsabstand; Rand um die Planetenachsen herum
  const carrierRadius = a + Math.max(p.planet.bore / 2 + Math.max(3, 1.5 * m), 0.5 * planet.dims.rootRadius);
  const carrierOut = carrierPlate(carrierRadius, a, angles, p.planet.bore, p.carrierBore);
  // Antriebsseite: Sonnenwelle muss frei durchlaufen (1 mm Luft), bei „Sonne fest“ sitzt dort die feste Welle
  const sunPass = p.sun.bore > 0 ? p.sun.bore + 1 : 0;
  const carrierIn = carrierPlate(carrierRadius, a, angles, p.planet.bore, sunPass);

  // Abstand benachbarter Planeten
  let minStep = Infinity;
  for (let k = 0; k < n; k++) {
    const next = k + 1 < n ? angles[k + 1] : angles[0] + 2 * Math.PI;
    minStep = Math.min(minStep, next - angles[k]);
  }
  const planetGap = 2 * a * Math.sin(minStep / 2) - 2 * planet.dims.tipRadius;

  const warnings: string[] = [];
  const minGap = Math.max(0.5, 0.25 * m);
  if (planetGap < minGap) {
    const most = maxPlanets(a, planet.dims.tipRadius, minGap);
    warnings.push(
      planetGap < 0
        ? `Die Planeten überschneiden sich (um ${fmt(-planetGap)} mm). Bei diesen Zähnezahlen passen höchstens ${most} Planeten. Weniger Planeten wählen oder die Sonne größer machen.`
        : `Die Planeten sind nur ${fmt(planetGap)} mm voneinander entfernt und könnten sich berühren. Bei diesen Zähnezahlen passen höchstens ${most} Planeten mit genug Abstand.`,
    );
  }
  if (!evenlySpaced) {
    const sug = suggestSunTeeth(p);
    warnings.push(
      `Mit ${n} Planeten lassen sich diese Zähnezahlen nicht gleichmäßig verteilen, weil (Sonne + Hohlrad) = ${zs + zr} nicht durch ${n} teilbar ist. ` +
        `Die Planeten wurden deshalb leicht versetzt angeordnet, damit alle Zähne greifen. Das läuft, ist aber etwas unwuchtig.` +
        (sug.length ? ` Für gleichmäßige Verteilung z. B. ${sug.map((z) => `${z}`).join(' oder ')} Zähne an der Sonne wählen.` : ''),
    );
  }
  for (const w of sunPlanet.warnings) {
    if (w.startsWith('Rad 1')) warnings.push('Sonnenrad' + w.slice(5));
    else if (w.startsWith('Rad 2')) warnings.push('Planeten' + w.slice(5));
    else warnings.push('Sonne/Planet: ' + w);
  }
  for (const w of planetRing.warnings) {
    if (w.startsWith('Ritzel:')) {
      // Unterschnitt der Planeten wurde schon bei Sonne/Planet gemeldet
      if (!sunPlanet.warnings.some((x) => x.startsWith('Rad 2'))) warnings.push('Planeten' + w.slice(6));
    } else warnings.push('Planet/Hohlrad: ' + w.replace(/Ritzel/g, 'Planet'));
  }
  if (p.planet.bore > 0 && p.planet.bore / 2 + 1 > carrierRadius - a) warnings.push('Die Planetenachsen liegen sehr nah am Rand des Trägers.');
  if (p.carrierBore / 2 + 1 > a - p.planet.bore / 2) warnings.push('Die Bohrung in der Mitte des Trägers reicht bis an die Planetenachsen. Kleinere Bohrung wählen.');
  if (sunPass / 2 + 1 > a - p.planet.bore / 2) warnings.push('Der Durchgang für die Sonnenwelle im Träger reicht bis an die Planetenachsen. Kleinere Bohrung der Sonne wählen.');

  return {
    params: p, sun, planet, ring, ringTeeth: zr, centerDistance: a, planetAngles: angles, evenlySpaced,
    ratio, input, output, sunPlanet, planetRing, carrierOut, carrierIn, carrierRadius, planetGap, warnings,
  };
}

export interface PlanetPose {
  sun: number;
  ring: number;
  carrier: number;
  /** Eigendrehung jedes Planeten (absolut) */
  planets: number[];
}

/**
 * Drehwinkel aller Teile, wenn der Antrieb um `inputAngle` gedreht ist (das feste Teil steht still).
 * Zahn 0 jedes Außenrads und Lücke 0 des Hohlrads liegen im eigenen System bei 0°.
 */
export function planetPose(g: PlanetGearbox, inputAngle: number): PlanetPose {
  const zs = g.sun.params.teeth, zp = g.planet.params.teeth, zr = g.ringTeeth;
  const C = (Math.PI * (zp + 1)) / zr;
  // Freie Größen: Trägerwinkel c und Sonnenwinkel relativ zum Träger s.
  let c: number, s: number;
  if (g.params.fixed === 'ring') {
    c = (inputAngle * zs) / (zr + zs);
    s = inputAngle - c;
  } else if (g.params.fixed === 'carrier') {
    c = 0;
    s = inputAngle;
  } else {
    c = (inputAngle * zr) / (zr + zs);
    s = -c;
  }
  const planets = g.planetAngles.map((phi) => c + phi + Math.PI + Math.PI / zp - ((s - phi) * zs) / zp);
  return { sun: c + s, carrier: c, ring: c + C - (s * zs) / zr, planets };
}
