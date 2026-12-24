/**
 * Stage: geology (P-040, WP-2.69). A short script of eras that gives each world a reason for its
 * rock: a caricature of plate tectonics on the coarse grid, built to give the rock a cause, not to
 * simulate it. It writes the geological record (`record.ts`) that the rock function
 * (`rockAt.ts`) reads.
 *
 *   1. Basement: gneiss or granite under all continental crust.
 *   2. Old orogenies: metamorphic belts across old mountains (gneiss at the axis, schist, slate
 *      outward; limestone become marble, sandstone quartzite), granite plutons along the axis, a
 *      serpentine sliver on a third of them.
 *   3. Basins and seas: layered sequences from one sea-level curve the world's basins share:
 *      shale in deep water, limestone in shallow warm water, dolomite and evaporite where a sea
 *      dried, sandstone on coasts and dry land, conglomerate at range fronts.
 *   4. Volcanism: flood basalt in rifts and on some plateaus, tuff and basalt in arcs, basalt at
 *      hotspots; necks as small hard intrusions.
 *   5. Young orogeny: a metamorphic core with plutons; on its flanks a fold belt that tilts the
 *      layers, steep near the range and flattening outward into the foreland basins.
 *   6. Uplift and stripping: the uplift warps each column with the land, a stripping depth per
 *      domain removes its top, so an old range shows its core and a young basin keeps its
 *      youngest beds.
 *   7. Covers: till, loess, ash fall, alluvium and dune sand, with a thickness.
 *
 * Domains are connected regions of one setting, cut into cells of a few tens of kilometers by a
 * seeded Poisson disc and grown over the grid; each takes a column of its body (a connected
 * region of one setting) and its own datum and structure, so a basin's beds continue from domain
 * to domain, offset at their edges as at faults.
 *
 * Reads the finished provinces (after the karst platforms, soft sediment and glaciated lowland are
 * carved), the heights and the climate; draws only from `rng(seed, "geology")`, a fork per era.
 */
import * as exact from '../../core/exact';
import type { CubeGrid } from '../../core/cubeGrid';
import { MinHeap } from '../../core/heap';
import { Noise3 } from '../../core/noise';
import type { Rng, WorldSeed } from '../../core/rng';
import { KM, DEG } from '../../core/units';
import { Vec3d } from '../../core/vec3d';
import { distanceFromSources, neighborAngles8 } from '../fields';
import type { CharacterMap } from '../provinces';
import { Province, provinceTuningFor } from '../provinces';
import { BASEMENT, Era, GeoSetting, INTRUSION_SLOTS, IntrusionKind } from './record';
import type { GeologyRecord } from './record';
import { RockKind } from './rocks';

export interface GeologyInput {
  grid: CubeGrid;
  radius: number;
  seed: WorldSeed;
  /** Finished provinces. */
  province: Uint8Array;
  /** Provinces before the ice ages: what glaciated lowland was (shield or basin). */
  preGlacial: Uint8Array;
  continentalness: Float32Array;
  /** Coarse physical height (m). */
  height: Float32Array;
  /** Annual mean temperature (°C) and relative moisture (0..1). */
  temperature: Float32Array;
  moisture: Float32Array;
  characters?: CharacterMap;
}

/** Tuning, chosen for look. Lengths in meters. */
export const GEOLOGY_TUNING = {
  /**
   * The eroded surface over the coarse height, per pre-glacial province: the global pass lifts
   * the land's relief by its landform gain, so the rock is laid out for the surface the erosion
   * will leave. Medians of the eroded mean over the coarse height per coarse cell, seed 1983,
   * generator 12 (D-396).
   */
  surfaceGain: [1, 6, 7, 7.3, 8.8, 7.4, 8.1, 13.9, 7.5, 11.7, 8.1, 6.8, 7.3] as readonly number[],
  /** Domain spacing per setting (m). */
  spacing: [400, 50, 30, 25, 22, 70, 70, 60, 22, 30, 30, 30].map((k) => k * KM) as number[],
  /** Basin domains near a young range: this spacing at the range, the setting's beyond `forelandReach`. */
  forelandSpacing: 25 * KM,
  forelandReach: 180 * KM,
  /** Share of the regional surface the beds follow (the uplift warps them), per setting. */
  structural: [1, 0.6, 0.5, 0.4, 0.6, 0.85, 0.9, 0.9, 0.5, 0.6, 0.5, 0.6] as readonly number[],
  /** Smoothing passes of the structural surface on the coarse grid. */
  structureBlur: 4,
  /** A young range's core: deeper into the province than this share of its half-width. */
  coreDepth: 0.45,
  /** Plutons: one per this much area of their settings' cores (m²), semi-major axis range (m). */
  plutonArea: 3500 * KM * KM,
  plutonRadius: [5 * KM, 20 * KM] as [number, number],
  /** Chance an old orogen carries a serpentine sliver; its length and half-width (m). */
  sliverChance: 1 / 3,
  sliverLength: [20 * KM, 150 * KM] as [number, number],
  sliverHalfWidth: [0.5 * KM, 2.5 * KM] as [number, number],
  /** Covers: the lithology byte shows a cover from this thickness (m). */
  byteCover: 8,
};

const T = GEOLOGY_TUNING;
/** Regions of one setting smaller than this many coarse cells join their neighbors. */
const MIN_BODY = 4;

/** A unit while columns are built, top first once finished. */
interface Unit {
  rock: RockKind;
  thickness: number;
  bed: number;
  hardness: number;
  tint: number;
  era: Era;
}

/** Bed spacing ranges per rock (m). */
const BED: Partial<Record<RockKind, [number, number]>> = {
  [RockKind.Granite]: [10, 30],
  [RockKind.Gneiss]: [5, 20],
  [RockKind.Schist]: [2, 6],
  [RockKind.Slate]: [1, 3],
  [RockKind.Quartzite]: [2, 8],
  [RockKind.Marble]: [3, 12],
  [RockKind.Sandstone]: [2, 15],
  [RockKind.Shale]: [1, 4],
  [RockKind.Limestone]: [1, 6],
  [RockKind.Dolomite]: [3, 12],
  [RockKind.Evaporite]: [1, 3],
  [RockKind.Basalt]: [15, 60],
  [RockKind.Tuff]: [5, 30],
  [RockKind.Serpentine]: [5, 15],
  [RockKind.Conglomerate]: [3, 10],
};

/** Thickness ranges of sedimentary units (m). */
const THICK: Partial<Record<RockKind, [number, number]>> = {
  [RockKind.Shale]: [60, 400],
  [RockKind.Limestone]: [40, 350],
  [RockKind.Dolomite]: [40, 250],
  [RockKind.Sandstone]: [20, 300],
  [RockKind.Evaporite]: [20, 150],
  [RockKind.Conglomerate]: [30, 250],
};

function unit(r: Rng, rock: RockKind, thickness: number, era: Era, tint = r.int(4)): Unit {
  const b = BED[rock] ?? [5, 20];
  return { rock, thickness, bed: r.range(b[0], b[1]), hardness: r.range(0.7, 1.3), tint, era };
}

/** Consecutive units of one rock merged (oldest first in, oldest first out). */
function merge(units: Unit[]): Unit[] {
  const out: Unit[] = [];
  for (const u of units) {
    const last = out[out.length - 1];
    if (last && last.rock === u.rock && last.era === u.era) last.thickness += u.thickness;
    else out.push({ ...u });
  }
  return out;
}

interface Environment {
  /** Shallower (+) or deeper (−) than the world's curve. */
  bias: number;
  warm: boolean;
  dry: boolean;
  /** 0..1: how much of the shallow sea builds carbonate (a platform 1). */
  carbonate: number;
  /** A range nearby sheds conglomerate. */
  nearOrogen: boolean;
}

/**
 * Era 3: a basin's sequence from the world's sea-level curve, oldest first. Each cycle of rise
 * and fall lays a hard bed over a soft one: the raw material of caprocks and cuestas.
 */
function sequence(seaLevel: Float32Array, env: Environment, r: Rng): Unit[] {
  const units: Unit[] = [];
  for (let k = 0; k < seaLevel.length; k++) {
    const level = seaLevel[k]! + env.bias + r.range(-0.25, 0.25);
    let rock: RockKind;
    if (level < -0.35) rock = RockKind.Shale;
    else if (level < 0.15) {
      // Shallow sea: carbonate where the water was warm or the platform built it.
      const carbonate = env.carbonate + (env.warm ? 0.3 : 0);
      rock =
        r.nextFloat() < carbonate
          ? env.carbonate > 0.5 && r.nextFloat() < 0.3
            ? RockKind.Dolomite
            : RockKind.Limestone
          : level < -0.1
            ? RockKind.Shale
            : RockKind.Sandstone;
    } else if (level < 0.45)
      rock =
        env.dry && r.nextFloat() < 0.3
          ? RockKind.Evaporite
          : env.carbonate > 0.5 && env.warm && r.nextFloat() < 0.5
            ? RockKind.Dolomite
            : RockKind.Sandstone;
    else rock = env.nearOrogen && r.nextFloat() < 0.4 ? RockKind.Conglomerate : RockKind.Sandstone;
    const th = THICK[rock] ?? [40, 200];
    // Red beds on dry land: sandstone tints 1 and 3; buff and pale (0, 2) elsewhere.
    const tint =
      rock === RockKind.Sandstone || rock === RockKind.Conglomerate
        ? (env.dry ? 1 : 0) + 2 * r.int(2)
        : r.int(4);
    units.push(unit(r, rock, r.range(th[0], th[1]), Era.Basins, tint));
  }
  return merge(units).slice(-11);
}

/**
 * Era 2 and 5: a sequence stacked `sheets` times, as thrust sheets repeat the beds of a fold belt,
 * so the folded pile stays kilometers thick (oldest first).
 */
function thrustStack(seq: Unit[], sheets: number): Unit[] {
  const out: Unit[] = [];
  for (let k = 0; k < sheets; k++) out.push(...seq.map((u) => ({ ...u })));
  return merge(out);
}

/** Era 2 and 5: a sequence metamorphosed at grade 1 (low), 2 (middle) or 3 (high), oldest first. */
function metamorphose(seq: Unit[], grade: number, era: Era): Unit[] {
  const map = (k: RockKind): RockKind => {
    switch (k) {
      case RockKind.Shale:
      case RockKind.Evaporite:
        return grade === 1 ? RockKind.Slate : grade === 2 ? RockKind.Schist : RockKind.Gneiss;
      case RockKind.Sandstone:
        return RockKind.Quartzite;
      case RockKind.Conglomerate:
        return grade === 3 ? RockKind.Gneiss : RockKind.Quartzite;
      case RockKind.Limestone:
      case RockKind.Dolomite:
        return RockKind.Marble;
      default:
        return k;
    }
  };
  return merge(seq.map((u) => ({ ...u, rock: map(u.rock), era })));
}

/** Rotates unit `x` by `angle` toward unit tangent `t` (great circle). */
function along(x: Readonly<Vec3d>, t: Readonly<Vec3d>, angle: number, out: Vec3d): Vec3d {
  return out.copy(x).scale(exact.cos(angle)).addScaled(t, exact.sin(angle)).normalize();
}

/** A unit tangent at `x` from `v` (radial part removed); a fallback tangent if `v` is radial. */
function tangent(x: Readonly<Vec3d>, v: Vec3d): Vec3d {
  v.addScaled(x, -v.dot(x));
  if (v.length() < 1e-9) v.set(x.y - x.z, x.z - x.x, x.x - x.y).addScaled(x, 0);
  v.addScaled(x, -v.dot(x));
  return v.normalize();
}

/** The largest finite value of `f` over `cells` (at least `floor`). */
function maxOf(cells: readonly number[], f: (c: number) => number, floor: number): number {
  let m = floor;
  for (const c of cells) {
    const v = f(c);
    if (Number.isFinite(v) && v > m) m = v;
  }
  return m;
}

/** The setting of a cell from its province before the ice ages. */
function settingOf(pv: number, land: boolean, continental: boolean, core: boolean): GeoSetting {
  switch (pv) {
    case Province.YoungCollision:
      return core ? GeoSetting.YoungOrogenCore : GeoSetting.FoldBelt;
    case Province.HighPlateau:
      return GeoSetting.Plateau;
    case Province.OldMountains:
      return GeoSetting.OldOrogen;
    case Province.Shield:
      return GeoSetting.Shield;
    case Province.BasinAndRange:
      return GeoSetting.Extension;
    case Province.Rift:
      return GeoSetting.Rift;
    case Province.VolcanicArc:
      return land || continental ? GeoSetting.Arc : GeoSetting.Ocean;
    case Province.Hotspot:
      return land ? GeoSetting.Hotspot : GeoSetting.Ocean;
    case Province.KarstPlatform:
      return GeoSetting.Platform;
    case Province.SedimentaryBasin:
    case Province.SoftSediment:
      return GeoSetting.Basin;
    default:
      // Off the provinces: shelf seas on continental crust are basins, land on ocean crust volcanic.
      return continental ? GeoSetting.Basin : land ? GeoSetting.Hotspot : GeoSetting.Ocean;
  }
}

/** Era 6's estimate of the surface the erosion will leave, per coarse cell (m; D-396). */
export function surfaceEstimate(height: Float32Array, preGlacial: Uint8Array): Float32Array {
  const surface = new Float32Array(height.length);
  for (let c = 0; c < height.length; c++) {
    const h = height[c]!;
    surface[c] = h > 0 ? h * (T.surfaceGain[preGlacial[c]!] ?? 8) : h;
  }
  return surface;
}

/** Builds the geological record. */
export function buildGeology(input: GeologyInput, r: Rng): GeologyRecord {
  const { grid, radius: R } = input;
  const n = grid.cellCount;
  const PT = provinceTuningFor(R);
  const edges = neighborAngles8(grid);
  const x = new Vec3d();
  const y = new Vec3d();
  const v = new Vec3d();

  // Era 6's estimate of the surface the erosion will leave (D-396).
  const surface = surfaceEstimate(input.height, input.preGlacial);

  // Depth into the young and old ranges (distance from their edges) and distance from the young.
  const isYoung = new Uint8Array(n);
  const isOld = new Uint8Array(n);
  for (let c = 0; c < n; c++) {
    isYoung[c] = input.preGlacial[c] === Province.YoungCollision ? 1 : 0;
    isOld[c] = input.preGlacial[c] === Province.OldMountains ? 1 : 0;
  }
  const outside = (m: Uint8Array) => m.map((b) => 1 - b);
  const depthYoung = distanceFromSources(grid, outside(isYoung), (3 * PT.collisionWidth) / R);
  const depthOld = distanceFromSources(grid, outside(isOld), (3 * PT.collisionWidth) / R);
  const fromYoung = distanceFromSources(grid, isYoung, (T.forelandReach * 1.5) / R);
  const coreAngle = (T.coreDepth * PT.collisionWidth) / R;

  // Settings and bodies (connected regions of one setting).
  const setting = new Uint8Array(n);
  for (let c = 0; c < n; c++)
    setting[c] = settingOf(
      input.preGlacial[c]!,
      input.height[c]! > 0,
      input.continentalness[c]! > 0,
      isYoung[c] === 1 && depthYoung.angle[c]! > coreAngle,
    );
  // Fragments of a setting smaller than `MIN_BODY` cells take their neighbors' most common setting.
  for (let pass = 0; pass < 3; pass++) {
    const comp = new Int32Array(n).fill(-1);
    const stack = new Int32Array(n);
    let changed = 0;
    for (let s = 0; s < n; s++) {
      if (comp[s]! >= 0) continue;
      const cells: number[] = [];
      comp[s] = s;
      let sp = 0;
      stack[sp++] = s;
      while (sp > 0) {
        const c = stack[--sp]!;
        cells.push(c);
        for (let k = 0; k < 8; k++) {
          const nb = grid.neighbors8[c * 8 + k]!;
          if (nb < 0 || comp[nb]! >= 0 || setting[nb] !== setting[s]) continue;
          comp[nb] = s;
          stack[sp++] = nb;
        }
      }
      if (cells.length >= MIN_BODY) continue;
      const votes = new Map<number, number>();
      for (const c of cells)
        for (let k = 0; k < 8; k++) {
          const nb = grid.neighbors8[c * 8 + k]!;
          if (nb >= 0 && setting[nb] !== setting[s])
            votes.set(setting[nb]!, (votes.get(setting[nb]!) ?? 0) + 1);
        }
      let best = -1;
      let most = 0;
      for (const [st, cnt] of votes)
        if (cnt > most || (cnt === most && st < best)) {
          best = st;
          most = cnt;
        }
      if (best >= 0) {
        for (const c of cells) setting[c] = best;
        changed++;
      }
    }
    if (!changed) break;
  }
  const body = new Int32Array(n).fill(-1);
  const bodySetting: number[] = [];
  const bodyCells: number[][] = [];
  {
    const stack = new Int32Array(n);
    for (let s = 0; s < n; s++) {
      if (body[s]! >= 0) continue;
      const id = bodySetting.length;
      bodySetting.push(setting[s]!);
      const cells: number[] = [];
      body[s] = id;
      let sp = 0;
      stack[sp++] = s;
      while (sp > 0) {
        const c = stack[--sp]!;
        cells.push(c);
        for (let k = 0; k < 8; k++) {
          const nb = grid.neighbors8[c * 8 + k]!;
          if (nb < 0 || body[nb]! >= 0 || setting[nb] !== setting[s]) continue;
          body[nb] = id;
          stack[sp++] = nb;
        }
      }
      bodyCells.push(cells);
    }
  }
  const bodyCount = bodySetting.length;

  // Domains: a Poisson disc of seeds per body, grown over the body's cells.
  const domRng = r.fork('domains');
  const spacingAt = (c: number) => {
    const st = setting[c]!;
    const base = T.spacing[st]!;
    if (st !== GeoSetting.Basin && st !== GeoSetting.Platform) return base;
    const d = fromYoung.angle[c]! * R;
    return d >= T.forelandReach
      ? base
      : T.forelandSpacing + (base - T.forelandSpacing) * (d / T.forelandReach);
  };
  let seeds: number[];
  for (let scale = 1; ; scale *= 1.5) {
    seeds = [];
    const bySeeds: number[][] = [];
    const rr = domRng.fork(`scale-${scale.toFixed(2)}`);
    for (let b = 0; b < bodyCount; b++) {
      const cells = bodyCells[b]!.slice();
      // A seeded shuffle of the body's cells; the first is always a seed.
      for (let i = cells.length - 1; i > 0; i--) {
        const j = rr.int(i + 1);
        [cells[i], cells[j]] = [cells[j]!, cells[i]!];
      }
      const mine: number[] = [];
      for (const c of cells) {
        const sp = (scale * spacingAt(c)) / R;
        const cosSp = exact.cos(sp);
        grid.center(c, x);
        let ok = true;
        for (const s of mine) {
          grid.center(s, y);
          if (x.dot(y) > cosSp) {
            ok = false;
            break;
          }
        }
        if (ok) mine.push(c);
      }
      bySeeds.push(mine);
      seeds.push(...mine);
    }
    if (seeds.length <= 4000 || scale > 20) break;
  }
  const domain = new Uint16Array(n).fill(0xffff);
  {
    const angle = new Float64Array(n).fill(Infinity);
    const heap = new MinHeap(1024);
    seeds.forEach((s, k) => {
      angle[s] = 0;
      domain[s] = k;
      heap.push(0, s);
    });
    const done = new Uint8Array(n);
    while (heap.size > 0) {
      const c = heap.pop();
      if (done[c]) continue;
      done[c] = 1;
      for (let k = 0; k < 8; k++) {
        const nb = grid.neighbors8[c * 8 + k]!;
        if (nb < 0 || done[nb] || body[nb] !== body[c]) continue;
        const nd = angle[c]! + edges[c * 8 + k]!;
        if (nd < angle[nb]!) {
          angle[nb] = nd;
          domain[nb] = domain[c]!;
          heap.push(nd, nb);
        }
      }
    }
  }
  const D = seeds.length;
  const domCells: number[][] = Array.from({ length: D }, () => []);
  for (let c = 0; c < n; c++) domCells[domain[c]!]!.push(c);

  // Era 3's sea-level curve, which every basin of the world shares.
  const seaRng = r.fork('sea-level');
  const cycles = 6 + seaRng.int(6);
  const seaLevel = new Float32Array(cycles);
  let lv = seaRng.range(-0.6, 0.6);
  for (let k = 0; k < cycles; k++) {
    lv = Math.max(-1, Math.min(1, 0.55 * lv + seaRng.range(-0.75, 0.75)));
    seaLevel[k] = lv;
  }

  // Per body: its environment and its columns (variants by grade or kind).
  const columns: Unit[][] = [];
  const addColumn = (oldestFirst: Unit[]): number => {
    columns.push(oldestFirst.slice().reverse());
    return columns.length - 1;
  };
  /** Per body: column ids by variant. */
  const bodyColumns: number[][] = [];
  const meanOf = (cells: number[], f: (c: number) => number) =>
    cells.reduce((s, c) => s + f(c), 0) / Math.max(1, cells.length);
  const colRng = r.fork('columns');
  for (let b = 0; b < bodyCount; b++) {
    const st = bodySetting[b]!;
    const cells = bodyCells[b]!;
    const br = colRng.fork(`body-${b}`);
    const temp = meanOf(cells, (c) => input.temperature[c]!);
    const moist = meanOf(cells, (c) => input.moisture[c]!);
    const warm = temp > 12;
    const dry = moist < 0.3;
    const near = meanOf(cells, (c) => (fromYoung.angle[c]! * R < 120 * KM ? 1 : 0)) > 0.3;
    // Era 1: the basement.
    const basementRock = br.nextFloat() < 0.65 ? RockKind.Gneiss : RockKind.Granite;
    const basement = unit(br, basementRock, BASEMENT, Era.Basement);
    const env = (bias: number, carbonate: number, dryOverride = dry): Environment => ({
      bias,
      warm,
      dry: dryOverride,
      carbonate,
      nearOrogen: near,
    });
    const list: number[] = [];
    switch (st) {
      case GeoSetting.Ocean:
        list.push(addColumn([unit(br, RockKind.Basalt, BASEMENT, Era.Volcanism)]));
        break;
      case GeoSetting.Shield: {
        // Era 1 and 2: plain basement, a greenstone belt of schist, an old quartzite cover.
        list.push(addColumn([basement]));
        list.push(
          addColumn([basement, unit(br, RockKind.Schist, br.range(500, 1500), Era.OldOrogeny)]),
        );
        const coverRock = br.nextFloat() < 0.6 ? RockKind.Quartzite : RockKind.Sandstone;
        list.push(addColumn([basement, unit(br, coverRock, br.range(60, 300), Era.Basins)]));
        break;
      }
      case GeoSetting.OldOrogen: {
        // Era 2: a basin's sequence closed into a belt, by grade (low, middle, high).
        const seq = thrustStack(sequence(seaLevel, env(-0.15, warm ? 0.5 : 0.2), br), 2);
        for (const g of [1, 2, 3])
          list.push(addColumn([basement, ...metamorphose(seq, g, Era.OldOrogeny)]));
        break;
      }
      case GeoSetting.YoungOrogenCore: {
        const seq = thrustStack(sequence(seaLevel, env(-0.1, 0.5), br), 2);
        for (const g of [2, 3])
          list.push(addColumn([basement, ...metamorphose(seq, g, Era.YoungOrogeny)]));
        break;
      }
      case GeoSetting.FoldBelt:
        // The flanks keep the sea's sequence, limestone-rich, folded by era 5.
        list.push(
          addColumn([basement, ...thrustStack(sequence(seaLevel, env(0, 0.6), br), 2 + br.int(2))]),
        );
        break;
      case GeoSetting.Basin:
        // Dry basins end on land: red beds over the sea's.
        list.push(addColumn([basement, ...sequence(seaLevel, env(dry ? 0.25 : 0, 0.1), br)]));
        break;
      case GeoSetting.Platform: {
        const seq = sequence(seaLevel, env(0.2, 1), br);
        const top = seq[seq.length - 1];
        // The platform's last carbonate caps it.
        if (!top || (top.rock !== RockKind.Limestone && top.rock !== RockKind.Dolomite))
          seq.push(unit(br, RockKind.Limestone, br.range(200, 500), Era.Basins));
        else top.thickness = Math.max(top.thickness, br.range(200, 500));
        list.push(addColumn([basement, ...seq]));
        break;
      }
      case GeoSetting.Plateau: {
        // Red beds; on some plateaus a flood basalt over them (era 4).
        const seq = sequence(seaLevel, env(0.3, 0.2, true), br);
        if (br.nextFloat() < 0.4)
          seq.push(unit(br, RockKind.Basalt, br.range(300, 1200), Era.Volcanism));
        list.push(addColumn([basement, ...seq]));
        break;
      }
      case GeoSetting.Extension: {
        const seq = sequence(seaLevel, env(dry ? 0.3 : 0.15, 0.1), br);
        if (br.nextFloat() < 0.5)
          seq.push(unit(br, RockKind.Tuff, br.range(50, 300), Era.Volcanism));
        list.push(addColumn([basement, ...seq]));
        break;
      }
      case GeoSetting.Rift: {
        // Rift fill under a stack of flows.
        const fill: Unit[] = [];
        const k = 2 + br.int(3);
        for (let i = 0; i < k; i++) {
          const pick = [
            RockKind.Conglomerate,
            RockKind.Sandstone,
            RockKind.Shale,
            dry ? RockKind.Evaporite : RockKind.Shale,
          ][br.int(4)]!;
          const th = THICK[pick]!;
          fill.push(unit(br, pick, br.range(th[0], th[1]), Era.Basins));
        }
        const top: Unit[] = [unit(br, RockKind.Basalt, br.range(300, 1500), Era.Volcanism)];
        if (br.nextFloat() < 0.4)
          top.push(unit(br, RockKind.Tuff, br.range(40, 250), Era.Volcanism));
        list.push(addColumn([basement, ...merge(fill), ...top]));
        break;
      }
      case GeoSetting.Arc:
        list.push(
          addColumn([
            unit(br, RockKind.Granite, BASEMENT, Era.Basement),
            unit(br, RockKind.Tuff, br.range(100, 400), Era.Volcanism),
            unit(br, RockKind.Basalt, br.range(400, 1500), Era.Volcanism),
            unit(br, RockKind.Tuff, br.range(100, 600), Era.Volcanism),
          ]),
        );
        break;
      default:
        // Hotspots: a pile of thin flows, on the continent's basement or on ocean basalt.
        list.push(
          addColumn([
            meanOf(cells, (c) => (input.continentalness[c]! > 0 ? 1 : 0)) > 0.5
              ? basement
              : unit(br, RockKind.Basalt, BASEMENT, Era.Volcanism),
            {
              ...unit(br, RockKind.Basalt, br.range(1500, 3000), Era.Volcanism),
              bed: br.range(5, 30),
            },
          ]),
        );
    }
    bodyColumns.push(list);
  }

  // Era 6's structural surface: the share of the regional surface the beds follow.
  let structure = new Float32Array(n);
  for (let c = 0; c < n; c++) structure[c] = T.structural[setting[c]!]! * surface[c]!;
  {
    let tmp = new Float32Array(n);
    for (let p = 0; p < T.structureBlur; p++) {
      for (let c = 0; c < n; c++) {
        let s = 2 * structure[c]!;
        let w = 2;
        for (let k = 0; k < 8; k++) {
          const nb = grid.neighbors8[c * 8 + k]!;
          if (nb >= 0) {
            s += structure[nb]!;
            w++;
          }
        }
        tmp[c] = s / w;
      }
      [structure, tmp] = [tmp, structure];
    }
  }

  // Per domain: its column, its structure (eras 5 and 6) and its datum.
  const domainColumn = new Uint16Array(D);
  const domainSetting = new Uint8Array(D);
  const domainAnchor = new Float64Array(3 * D);
  const domainDatum = new Float32Array(D);
  const domainDip = new Float32Array(3 * D);
  const domainFoldAxis = new Float32Array(3 * D);
  const domainFoldAmp = new Float32Array(D);
  const domainFoldWave = new Float32Array(D);
  const domainFoldPhase = new Float32Array(D);
  const strRng = r.fork('structure');
  /** The gradient direction of a distance field at cell `c` (a tangent; zero length if flat). */
  const gradient = (angle: Float64Array, c: number, out: Vec3d) => {
    grid.center(c, x);
    out.set(0, 0, 0);
    for (let k = 0; k < 8; k++) {
      const nb = grid.neighbors8[c * 8 + k]!;
      if (nb < 0 || !Number.isFinite(angle[nb]!) || !Number.isFinite(angle[c]!)) continue;
      grid.center(nb, y);
      out.addScaled(y.sub(x), angle[nb]! - angle[c]!);
    }
    out.addScaled(x, -out.dot(x));
    return out;
  };
  const bodyCentroid = bodyCells.map((cells) => {
    const s = new Vec3d();
    for (const c of cells) s.add(grid.center(c, x));
    return s.length() > 0 ? s.normalize() : s;
  });
  for (let k = 0; k < D; k++) {
    const s = seeds[k]!;
    const b = body[s]!;
    const st = bodySetting[b]!;
    const cells = domCells[k]!;
    const dr = strRng.fork(`domain-${k}`);
    const a = grid.center(s, new Vec3d());
    domainAnchor.set([a.x, a.y, a.z], 3 * k);
    domainSetting[k] = st;
    const list = bodyColumns[b]!;
    let col = list[0]!;
    let strip: number;
    let dipAngle = 0;
    const dipDir = new Vec3d();
    let amp = 0;
    let wave = 5000;
    const axis = new Vec3d();
    // Strip as a share of the column above the basement.
    const sedThickness = (cid: number) =>
      columns[cid]!.filter((u) => u.thickness < BASEMENT).reduce((t, u) => t + u.thickness, 0);
    switch (st) {
      case GeoSetting.Shield: {
        const roll = dr.nextFloat();
        col = list[roll < 0.6 ? 0 : roll < 0.85 ? 1 : 2]!;
        const top = columns[col]![0]!;
        strip = top.thickness >= BASEMENT ? 0 : dr.range(0.2, 0.9) * top.thickness;
        if (col === list[1]) {
          amp = dr.range(300, 800);
          wave = dr.range(3000, 8000);
          tangent(a, axis.set(dr.range(-1, 1), dr.range(-1, 1), dr.range(-1, 1)));
        }
        break;
      }
      case GeoSetting.OldOrogen:
      case GeoSetting.YoungOrogenCore: {
        const depth = st === GeoSetting.OldOrogen ? depthOld : depthYoung;
        const maxDepth = maxOf(bodyCells[b]!, (c) => depth.angle[c]!, 1e-9);
        const g = meanOf(cells, (c) => Math.min(depth.angle[c]!, maxDepth)) / maxDepth;
        const grade =
          st === GeoSetting.OldOrogen ? (g > 0.6 ? 3 : g > 0.3 ? 2 : 1) : g > 0.6 ? 3 : 2;
        col = list[st === GeoSetting.OldOrogen ? grade - 1 : grade - 2]!;
        const sed = sedThickness(col);
        strip =
          sed *
          (grade === 1
            ? dr.range(0.1, 0.5)
            : grade === 2
              ? dr.range(0.3, 0.8)
              : dr.range(0.7, 1.2));
        amp = dr.range(400, 1200);
        wave = dr.range(3000, 9000);
        // Folds across the belt: their axis follows the belt's strike.
        gradient(depth.angle, s, axis);
        break;
      }
      case GeoSetting.FoldBelt:
        strip = sedThickness(col) * dr.range(0.1, 0.5);
        amp = dr.range(600, 1800);
        wave = dr.range(3000, 9000);
        gradient(fromYoung.angle, s, axis);
        break;
      case GeoSetting.Basin:
      case GeoSetting.Platform: {
        const top = columns[col]![0]!;
        strip =
          st === GeoSetting.Platform
            ? top.thickness * dr.range(0.05, 0.6)
            : sedThickness(col) * dr.range(0, 0.25);
        const d = fromYoung.angle[s]! * R;
        if (d < T.forelandReach) {
          // The foreland: beds dip toward the range and fold near it.
          const f = d / T.forelandReach;
          dipAngle = (3 - 2.7 * f) * DEG;
          gradient(fromYoung.angle, s, dipDir).scale(-1);
          amp = Math.max(0, 500 * (1 - d / (0.65 * T.forelandReach))) * dr.range(0.6, 1.2);
          wave = dr.range(4000, 10000);
          gradient(fromYoung.angle, s, axis);
        } else {
          // The basin's bowl: beds dip gently toward its middle, older beds crop out at its rims.
          dipAngle = dr.range(0.15, 0.8) * DEG;
          dipDir.copy(bodyCentroid[b]!).sub(a);
        }
        break;
      }
      case GeoSetting.Plateau: {
        const top = columns[col]![0]!;
        strip =
          top.rock === RockKind.Basalt
            ? top.thickness * dr.range(0, 1.3)
            : sedThickness(col) * dr.range(0.1, 0.5);
        dipAngle = dr.range(0, 0.25) * DEG;
        tangent(a, dipDir.set(dr.range(-1, 1), dr.range(-1, 1), dr.range(-1, 1)));
        break;
      }
      case GeoSetting.Extension: {
        // Tilted fault blocks, most tilted one way, some the other.
        strip = sedThickness(col) * dr.range(0, 0.7);
        dipAngle = dr.range(4, 15) * DEG;
        const br = strRng.fork(`extension-${b}`);
        tangent(a, dipDir.set(br.range(-1, 1), br.range(-1, 1), br.range(-1, 1)));
        if (dr.nextFloat() < 0.35) dipDir.scale(-1);
        break;
      }
      case GeoSetting.Rift: {
        const top = columns[col]![0]!;
        strip = top.thickness * dr.range(0, 0.8);
        dipAngle = dr.range(1, 5) * DEG;
        tangent(a, dipDir.set(dr.range(-1, 1), dr.range(-1, 1), dr.range(-1, 1)));
        break;
      }
      case GeoSetting.Arc:
        strip = sedThickness(col) * dr.range(0, 0.3);
        break;
      default:
        strip = 0;
    }
    if (dipAngle > 0) tangent(a, dipDir).scale(exact.tan(dipAngle));
    else dipDir.set(0, 0, 0);
    if (amp > 0) {
      if (axis.length() < 1e-9) axis.set(dr.range(-1, 1), dr.range(-1, 1), dr.range(-1, 1));
      tangent(a, axis);
    }
    domainColumn[k] = col;
    domainDip.set([dipDir.x, dipDir.y, dipDir.z], 3 * k);
    domainFoldAxis.set([axis.x, axis.y, axis.z], 3 * k);
    domainFoldAmp[k] = amp;
    domainFoldWave[k] = wave;
    domainFoldPhase[k] = dr.range(0, 2 * Math.PI);
    // Era 6: the column's top stands `strip` over the domain's mean surface, warped with it.
    domainDatum[k] =
      meanOf(cells, (c) => surface[c]!) - meanOf(cells, (c) => structure[c]!) + strip;
  }

  // Intrusions: plutons in the cores of old and young ranges, arcs and shields; serpentine slivers
  // along old sutures; necks in volcanic provinces.
  const intrusions: {
    kind: IntrusionKind;
    rock: RockKind;
    a: Vec3d;
    b: Vec3d;
    radius: number;
    minor: number;
    roof: number;
  }[] = [];
  const intRng = r.fork('intrusions');
  for (let b = 0; b < bodyCount; b++) {
    const st = bodySetting[b]!;
    const cells = bodyCells[b]!;
    const br = intRng.fork(`body-${b}`);
    const area = cells.reduce((s, c) => s + grid.areas[c]! * R * R, 0);
    // Plutons.
    if (
      st === GeoSetting.OldOrogen ||
      st === GeoSetting.YoungOrogenCore ||
      st === GeoSetting.Arc ||
      st === GeoSetting.Shield ||
      st === GeoSetting.Extension
    ) {
      const depth = st === GeoSetting.OldOrogen ? depthOld : depthYoung;
      const axial = st === GeoSetting.OldOrogen || st === GeoSetting.YoungOrogenCore;
      const maxDepth = axial ? maxOf(cells, (c) => depth.angle[c]!, 1e-9) : 1;
      const candidates = axial ? cells.filter((c) => depth.angle[c]! > 0.45 * maxDepth) : cells;
      const per = st === GeoSetting.Shield || st === GeoSetting.Extension ? 2.5 : 1;
      let count = Math.floor(area / (T.plutonArea * per) + br.nextFloat());
      const placed: Vec3d[] = [];
      for (let tries = 0; count > 0 && tries < 40 && candidates.length; tries++) {
        const c = candidates[br.int(candidates.length)]!;
        const p = grid.center(c, new Vec3d());
        const major = br.range(T.plutonRadius[0], T.plutonRadius[1]);
        if (placed.some((q) => q.dot(p) > exact.cos((1.6 * major) / R))) continue;
        const minor = major * br.range(0.45, 1);
        const ax = new Vec3d();
        // Elongate along the strike: across the gradient of the depth into the belt.
        if (axial) {
          gradient(depth.angle, c, ax);
          ax.cross(p);
        } else ax.set(br.range(-1, 1), br.range(-1, 1), br.range(-1, 1));
        tangent(p, ax);
        // The roof: exposed in old ranges and shields, mostly buried under arcs.
        const roofOver =
          st === GeoSetting.Arc
            ? br.range(-1500, 300)
            : st === GeoSetting.YoungOrogenCore
              ? br.range(-600, 1500)
              : br.range(-300, 1500);
        intrusions.push({
          kind: IntrusionKind.Pluton,
          rock: RockKind.Granite,
          a: p,
          b: ax,
          radius: major,
          minor,
          roof: surface[c]! + roofOver,
        });
        placed.push(p);
        count--;
      }
    }
    // A serpentine sliver along an old suture: a wandering line along the belt's axis.
    if (st === GeoSetting.OldOrogen && cells.length >= 12 && br.nextFloat() < T.sliverChance) {
      let best = cells[0]!;
      for (const c of cells) if (depthOld.angle[c]! > depthOld.angle[best]!) best = c;
      const p = grid.center(best, new Vec3d());
      const dir = new Vec3d();
      gradient(depthOld.angle, best, dir);
      dir.cross(p);
      tangent(p, dir);
      const len = br.range(T.sliverLength[0], T.sliverLength[1]);
      const half = br.range(T.sliverHalfWidth[0], T.sliverHalfWidth[1]);
      const pieces = 4;
      for (const sign of [1, -1]) {
        let from = p.clone();
        const h = dir.clone().scale(sign);
        for (let i = 0; i < pieces / 2; i++) {
          const to = along(from, h, len / pieces / R, new Vec3d());
          if (body[grid.cellOfDirection(to)] !== b) break;
          intrusions.push({
            kind: IntrusionKind.Sliver,
            rock: RockKind.Serpentine,
            a: from,
            b: to,
            radius: half,
            minor: half,
            roof: Infinity,
          });
          // Turn a little at each joint; keep the heading tangent at the new point.
          const side = to.clone().cross(h);
          h.addScaled(side, br.range(-0.25, 0.25));
          tangent(to, h);
          from = to;
        }
      }
    }
    // Necks in volcanic provinces.
    if (st === GeoSetting.Rift || st === GeoSetting.Arc || st === GeoSetting.Hotspot) {
      const count = Math.min(24, Math.floor(area / (1500 * KM * KM) + br.nextFloat()));
      for (let i = 0; i < count; i++) {
        const c = cells[br.int(cells.length)]!;
        if (input.height[c]! <= 0) continue;
        const p = grid.center(c, new Vec3d());
        tangent(p, v.set(br.range(-1, 1), br.range(-1, 1), br.range(-1, 1)));
        // Somewhere within the cell, not at its center.
        along(p, v, br.range(0, 0.5) * edges[c * 8]!, p);
        intrusions.push({
          kind: IntrusionKind.Neck,
          rock: RockKind.Basalt,
          a: p,
          b: p.clone(),
          radius: br.range(150, 600),
          minor: 0,
          roof: Infinity,
        });
      }
    }
  }
  // Each intrusion listed on the coarse cells it reaches (two slots a cell, larger ones first).
  const order = intrusions
    .map((_, i) => i)
    .sort((p, q) => intrusions[q]!.radius - intrusions[p]!.radius);
  const cellIntrusion = new Uint16Array(n * INTRUSION_SLOTS);
  // A coarse cell's diagonal (rad), generously.
  const cellAngle = (1.6 * Math.PI) / (2 * grid.n);
  for (const i of order) {
    const it = intrusions[i]!;
    const reach = it.radius / R + cellAngle;
    const visit = (p: Vec3d, ext: number) => {
      const c0 = grid.cellOfDirection(p);
      const stack = [c0];
      const seen = new Set<number>([c0]);
      while (stack.length) {
        const c = stack.pop()!;
        for (let s = 0; s < INTRUSION_SLOTS; s++) {
          const slot = c * INTRUSION_SLOTS + s;
          if (cellIntrusion[slot] === i + 1) break;
          if (cellIntrusion[slot] === 0) {
            cellIntrusion[slot] = i + 1;
            break;
          }
        }
        for (let k = 0; k < 8; k++) {
          const nb = grid.neighbors8[c * 8 + k]!;
          if (nb < 0 || seen.has(nb)) continue;
          grid.center(nb, x);
          if (x.dot(p) < exact.cos(ext)) continue;
          seen.add(nb);
          stack.push(nb);
        }
      }
    };
    if (it.kind === IntrusionKind.Sliver) {
      // Along the segment in steps of half a cell.
      const len = exact.acos(Math.min(1, it.a.dot(it.b)));
      const steps = Math.max(1, Math.ceil(len / (cellAngle * 0.5)));
      const t = it.b.clone().sub(it.a);
      for (let k = 0; k <= steps; k++)
        visit(
          it.a
            .clone()
            .addScaled(t, k / steps)
            .normalize(),
          reach,
        );
    } else visit(it.a, reach);
  }
  const I = intrusions.length;

  // Era 7: covers, from the finished provinces and the climate.
  const cover = new Uint8Array(n);
  const coverDepth = new Float32Array(n);
  const cn = new Noise3(r.fork('covers'));
  for (let c = 0; c < n; c++) {
    const h = input.height[c]!;
    if (h <= 0) continue;
    grid.center(c, x);
    const f = R / (40 * KM);
    const nz = cn.fbm(x.x * f, x.y * f, x.z * f, 3);
    const pv = input.province[c]!;
    const st = setting[c]!;
    let kind: RockKind = RockKind.None;
    let depth = 0;
    if (pv === Province.GlaciatedLowland) {
      kind = RockKind.Till;
      // Thin till over a scoured shield, thick over soft ground.
      depth = input.preGlacial[c] === Province.Shield ? Math.max(0, 8 + 18 * nz) : 32 + 28 * nz;
    } else if (pv === Province.SoftSediment) {
      kind = RockKind.Loess;
      depth = 45 + 35 * nz;
    } else if (pv === Province.VolcanicArc) {
      kind = RockKind.AshFall;
      depth = Math.max(0, 16 + 14 * nz);
    } else if (
      input.temperature[c]! > 15 &&
      input.moisture[c]! < 0.1 &&
      h < 300 &&
      (st === GeoSetting.Basin ||
        st === GeoSetting.Extension ||
        st === GeoSetting.Platform ||
        st === GeoSetting.Shield)
    ) {
      kind = RockKind.DuneSand;
      depth = Math.max(0, 30 + 30 * nz);
    } else if (
      h < 15 &&
      (st === GeoSetting.Basin ||
        st === GeoSetting.Platform ||
        st === GeoSetting.Extension ||
        st === GeoSetting.Rift)
    ) {
      kind = RockKind.Alluvium;
      depth = Math.max(0, 20 + 18 * nz);
    }
    if (depth > 0) {
      cover[c] = kind;
      coverDepth[c] = depth;
    }
  }

  // Flatten columns and intrusions into the record.
  let unitCount = 0;
  for (const col of columns) unitCount += col.length;
  const columnStart = new Uint16Array(columns.length);
  const columnLength = new Uint8Array(columns.length);
  const unitRock = new Uint8Array(unitCount);
  const unitThickness = new Float32Array(unitCount);
  const unitBed = new Float32Array(unitCount);
  const unitHardness = new Float32Array(unitCount);
  const unitTint = new Uint8Array(unitCount);
  const unitEra = new Uint8Array(unitCount);
  let u = 0;
  columns.forEach((col, k) => {
    columnStart[k] = u;
    columnLength[k] = col.length;
    col.forEach((un, q) => {
      unitRock[u] = un.rock;
      // The last unit is the basement: it reaches down without end.
      unitThickness[u] = q === col.length - 1 ? BASEMENT : un.thickness;
      unitBed[u] = un.bed;
      unitHardness[u] = un.hardness;
      unitTint[u] = un.tint;
      unitEra[u] = un.era;
      u++;
    });
  });
  const intrusionKind = new Uint8Array(I);
  const intrusionRock = new Uint8Array(I);
  const intrusionA = new Float64Array(3 * I);
  const intrusionB = new Float64Array(3 * I);
  const intrusionRadius = new Float32Array(I);
  const intrusionMinor = new Float32Array(I);
  const intrusionRoof = new Float32Array(I);
  intrusions.forEach((it, i) => {
    intrusionKind[i] = it.kind;
    intrusionRock[i] = it.rock;
    intrusionA.set([it.a.x, it.a.y, it.a.z], 3 * i);
    intrusionB.set([it.b.x, it.b.y, it.b.z], 3 * i);
    intrusionRadius[i] = it.radius;
    intrusionMinor[i] = it.minor;
    intrusionRoof[i] = Number.isFinite(it.roof) ? it.roof : 3e38;
  });

  return {
    seed: input.seed,
    radius: R,
    n: grid.n,
    domain,
    domainCount: D,
    domainColumn,
    domainSetting,
    domainAnchor,
    domainDatum,
    domainDip,
    domainFoldAxis,
    domainFoldAmp,
    domainFoldWave,
    domainFoldPhase,
    columnCount: columns.length,
    columnStart,
    columnLength,
    unitCount,
    unitRock,
    unitThickness,
    unitBed,
    unitHardness,
    unitTint,
    unitEra,
    intrusionCount: I,
    intrusionKind,
    intrusionRock,
    intrusionA,
    intrusionB,
    intrusionRadius,
    intrusionMinor,
    intrusionRoof,
    cellIntrusion,
    cover,
    coverDepth,
    structure,
    seaLevel,
  };
}
