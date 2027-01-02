/**
 * The grass carpet's field in the layer, against the field as it was (`helpers/grassFieldOld.ts`):
 * on a seeded walk over the same ground, what the layer has sent to the GPU's buffers is, node for
 * node, what the old field sent, while a shift touches its rim alone, an upload the nodes that
 * changed, and a field nothing happens to rests. No GPU: the layer runs without a renderer, its
 * materials and its roots' pass stood in for.
 */
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import {
  tileKeyString,
  tileSampleDirection,
  TILE_BORDER,
  TILE_STRIDE,
  TILE_TEXELS,
} from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { BuildScheduler } from '../src/render/common/buildScheduler';
import type { MeshOptions } from '../src/render/common/terrain/tileMesh';
import { TOWN_GREEN } from '../src/render/world/city/cityLayer';
import {
  CARPET_ORDER,
  GRASS_TREATMENTS,
  GrassLayer,
  groundCauses,
} from '../src/render/world/ground/grassLayer';
import type { GrassMode } from '../src/render/world/ground/grassLayer';
import type { GrassField } from '../src/render/world/ground/grassField';
import { ROOT_INPUTS } from '../src/render/world/ground/groundRoots';
import type { PlanetLighting } from '../src/render/world/lighting/planetLighting';
import type { TerrainRenderer } from '../src/render/world/terrain/terrainRenderer';
import { Biome } from '../src/world/biomes';
import { NO_LAKE } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { OldGrassField } from './grassFieldOld';

/** A small planet, so a data tile's texels lie a few meters apart and the slope turns in a patch. */
const R = 50_000;

/** Hills of some tens of meters, a pond's bed below the sea in places. */
function data(k: TileKey): TileData {
  const n = TILE_STRIDE * TILE_STRIDE;
  const height = new Float32Array(n);
  const material = new Uint32Array(n);
  const d = new Vec3d();
  for (let sy = -TILE_BORDER; sy <= TILE_TEXELS + TILE_BORDER; sy++)
    for (let sx = -TILE_BORDER; sx <= TILE_TEXELS + TILE_BORDER; sx++) {
      tileSampleDirection(k, sx, sy, d);
      const i = (sy + TILE_BORDER) * TILE_STRIDE + sx + TILE_BORDER;
      height[i] = surface(d);
      material[i] = Biome.TemperateGrassland | (30 << 24);
    }
  return {
    key: k,
    height,
    material,
    lake: new Float32Array(n).fill(NO_LAKE),
    minHeight: -50,
    maxHeight: 400,
  };
}

let lift = 0;
/** The test's clock (ms): it moves on with every node computed, by this much. */
let clock = 0;
let nodeMs = 0.01;
/** The ground's height at a direction (m): the same for the tiles and for the layer's own asking. */
function surface(d: Readonly<Vec3d>): number {
  const x = d.x * R;
  const z = d.z * R;
  return (
    60 +
    50 * Math.sin(x / 23) * Math.cos(z / 31) +
    18 * Math.sin((x + z) / 7) +
    lift * Math.sin(x / 5)
  );
}

interface Ground {
  terrain: TerrainRenderer;
  /** Data tiles asked for and not there yet: they arrive after this many askings. */
  late: number;
  version: number;
  builds: BuildScheduler | null;
}

function ground(): Ground {
  const opts: MeshOptions = {
    radius: R,
    reliefScale: 0.157,
    mode: 'biome',
    detail: new Noise3(rng(1, 'test-detail')),
  };
  const tiles = new Map<string, { data: TileData; asked: number }>();
  const g: Ground = { late: 0, version: 0, builds: null, terrain: null as never };
  g.terrain = {
    land: { bloom: {} },
    get builds() {
      return g.builds;
    },
    exaggerationUniform: { value: 1 },
    currentWorld: {},
    get liftVersion() {
      return g.version;
    },
    meshOptions: () => opts,
    displaySurfaceAt: (d: Readonly<Vec3d>) => {
      // A node takes its time.
      clock += nodeMs;
      return Math.max(0, surface(d));
    },
    dataTile: (k: TileKey) => {
      const key = tileKeyString(k);
      let t = tiles.get(key);
      if (!t) tiles.set(key, (t = { data: data(k), asked: 0 }));
      return t.asked++ >= g.late ? t.data : undefined;
    },
    requestDataTile: () => {},
  } as unknown as TerrainRenderer;
  return g;
}

/** The layer without a GPU: its materials and its pass stood in for, nothing drawn. */
function layer(g: Ground, mode: GrassMode): GrassLayer {
  const grass = new GrassLayer(g.terrain, {} as PlanetLighting);
  const inner = grass as unknown as { materials: unknown; kernel: unknown };
  inner.materials = { clump: new MeshBasicNodeMaterial(), shell: new MeshBasicNodeMaterial() };
  inner.kernel = {};
  grass.mode = mode;
  return grass;
}

interface Inner {
  field: GrassField;
  gpu: {
    inputs: Record<
      string,
      { array: Float32Array; updateRanges: unknown[]; clearUpdateRanges(): void }
    >;
  };
  testers: { town: unknown } | null;
  u: { n: { value: number }; bx: { value: number }; by: { value: number } };
  shells: {
    renderOrder: number;
    geometry: { uuid: string; index: { count: number } | null };
  } | null;
  clumps: { renderOrder: number } | null;
  wholeUnsent: boolean;
}
const inner = (g: GrassLayer) => g as unknown as Inner;

/**
 * What a renderer's pass does to the layer's inputs: it binds them, which sends what was waiting
 * and clears the ranges named, so the next upload goes as ranges and not whole.
 */
function pass(grass: GrassLayer): void {
  const g = inner(grass);
  g.wholeUnsent = false;
  for (const a of Object.values(g.gpu.inputs)) a.clearUpdateRanges();
}

/** What asking a town's tester costs (ms of the test's clock). */
let townMs = 0;
/**
 * A town's square and its green, planned or not. As the city layer's, the tester is made for a
 * patch: it knows the plan's parts within `reach` of `center` and none beyond.
 */
function town(at: Vec3d, on: () => boolean) {
  return (center: Readonly<Vec3d>, reach: number) =>
    on()
      ? (d: Readonly<Vec3d>) => {
          clock += townMs;
          if (d.distanceTo(center) * R > reach * 1.5 + 2) return 1;
          const m = d.distanceTo(at) * R;
          return m < 9 ? 0 : m < 16 ? TOWN_GREEN : 1;
        }
      : null;
}

/** A walk from a seed: the eye's ground directions, `step` m apart, turning as it goes. */
function walk(seed: number, steps: number, step: number): Vec3d[] {
  const r = rng(seed, 'grass-walk');
  const at = new Vec3d(0.31, 0.93, 0.2).normalize();
  let heading = r.nextFloat() * 2 * Math.PI;
  const out: Vec3d[] = [];
  for (let k = 0; k < steps; k++) {
    heading += (r.nextFloat() - 0.5) * 0.5;
    const east = new Vec3d(0, 1, 0).cross(at).normalize();
    const north = at.clone().cross(east);
    at.addScaled(east, (Math.cos(heading) * step) / R)
      .addScaled(north, (Math.sin(heading) * step) / R)
      .normalize();
    out.push(at.clone());
  }
  return out;
}

const HEIGHT = 1.7;
const eyeAt = (d: Vec3d) => d.clone().scale(R + Math.max(0, surface(d)) + HEIGHT);
/** The eye's ground point, as the layer finds it. */
const groundAt = (d: Vec3d) => {
  const eye = eyeAt(d);
  return eye
    .clone()
    .normalize()
    .scale(eye.length() - HEIGHT);
};

/** What differs between the two fields' GPU buffers, node for node; `exact` with the old anchor. */
function differences(grass: GrassLayer, old: OldGrassField, exact: boolean): string[] {
  const f = inner(grass).field;
  const o = old.field!;
  const out: string[] = [];
  if (f.n !== o.n || f.i0 !== o.i0 || f.j0 !== o.j0) return ['another patch'];
  const u = inner(grass).u;
  if (u.n.value !== f.n || u.bx.value !== f.baseX || u.by.value !== f.baseY)
    return ['the uniforms are another patch’s'];
  const shift = f.anchor.clone().sub(old.gpu.anchor!);
  if (exact && shift.length() !== 0) return ['another anchor'];
  for (let k = 0; k < f.n * f.n && out.length < 5; k++) {
    const s = f.slotOf(k);
    for (const name of ROOT_INPUTS) {
      const a = inner(grass).gpu.inputs[name]!.array;
      const b = old.gpu.inputs[name];
      for (let c = 0; c < 4; c++) {
        let now = a[s * 4 + c]!;
        const was = b[k * 4 + c]!;
        let same = Object.is(now, was);
        if (!exact && name === 'pos' && c < 3 && o.state[k] === 1) {
          // Relative to another anchor: the same place to a hundredth of a millimeter.
          now += [shift.x, shift.y, shift.z][c]!;
          same = Math.abs(now - was) < 1e-5 * 4;
        }
        // The steepness's change reads differences of positions.
        if (!exact && name === 'wrapped' && c === 3)
          same = Math.abs(now - was) <= 1e-3 * Math.max(Math.abs(was), 1e-3);
        if (!same) out.push(`${name}[${k}].${c}: ${now} for ${was}`);
      }
    }
  }
  return out;
}

/**
 * What differs between what the layer has sent to the GPU and a field laid afresh round the same
 * center on the ground as it is now, node for node: the truth, whatever the way there was.
 */
function offTruth(grass: GrassLayer, g: Ground): string[] {
  const f = inner(grass).field;
  const fresh = layer(g, grass.mode);
  fresh.townGrass = grass.townGrass;
  const d = f.center.clone().normalize();
  const builds = g.builds;
  g.builds = null;
  fresh.update(eyeAt(d), HEIGHT, { view: null, gameTime: 0, dt: 0 } as never);
  g.builds = builds;
  const t = inner(fresh).field;
  if (t.n !== f.n || t.i0 !== f.i0 || t.j0 !== f.j0) return ['another patch'];
  const u = inner(grass).u;
  if (u.n.value !== f.n || u.bx.value !== f.baseX || u.by.value !== f.baseY)
    return ['the uniforms are another patch’s'];
  const shift = f.anchor.clone().sub(t.anchor);
  const out: string[] = [];
  let off = 0;
  for (let k = 0; k < f.n * f.n; k++) {
    const s = f.slotOf(k);
    const st = t.slotOf(k);
    let same = f.state[s] === t.state[st];
    let what = `state ${f.state[s]} for ${t.state[st]}`;
    // Ground that has sunk under the water keeps the color and the landform it had above it, as
    // it always did (the node is left before they are asked); no grass grows there.
    const sunk = t.data.pos[st * 4 + 3]! <= 0.05 && t.data.up[st * 4 + 3] === 0;
    for (const name of ROOT_INPUTS) {
      const a = inner(grass).gpu.inputs[name]!.array;
      const b = t.data[name];
      if (sunk && (name === 'color' || name === 'landform')) continue;
      for (let c = 0; c < 4 && same; c++) {
        let now = a[s * 4 + c]!;
        const want = b[st * 4 + c]!;
        same = Object.is(now, want);
        if (name === 'pos' && c < 3 && t.state[st] === 1) {
          // Relative to another anchor: the same place to a few hundredths of a millimeter.
          now += [shift.x, shift.y, shift.z][c]!;
          same = Math.abs(now - want) < 1e-4;
        }
        // The steepness's change reads differences of positions.
        if (name === 'wrapped' && c === 3)
          same = Math.abs(now - want) <= 2e-3 * Math.max(Math.abs(want), 1e-3);
        if (!same) what = `${name}[${k}].${c}: ${now} for ${want}`;
      }
    }
    if (!same && off++ < 5) out.push(what);
  }
  if (off > 0) out.unshift(`${off} nodes differ`);
  return out;
}

describe('the grass carpet’s field in the layer', () => {
  beforeEach(() => {
    clock = 0;
    nodeMs = 0.01;
    townMs = 0;
    lift = 0;
    // A clock that every node moves on: 2 ms are some 200 nodes, in the old field and the new.
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
  });
  afterEach(() => vi.restoreAllMocks());

  /** Walks both fields along `path`, standing `rest` frames after every `leg` steps. */
  function together(
    mode: GrassMode,
    path: Vec3d[],
    reanchor: number | null,
    each: (grass: GrassLayer, old: OldGrassField, k: number, grounds: Ground[]) => void,
  ) {
    const g = ground();
    const gOld = ground();
    const grass = layer(g, mode);
    if (reanchor !== null) grass.reanchor = reanchor;
    const old = new OldGrassField(gOld.terrain);
    old.periodic = false;
    // The old field had its 2 ms and no more: here a frame's shared budget with room for them,
    // so both compute the same nodes in the same frames.
    const builds = new BuildScheduler(1e9);
    g.builds = builds;
    const t = GRASS_TREATMENTS[mode as Exclude<GrassMode, 'off'>];
    const reach = Math.max(t.clumps, t.shells) + 2;
    const frame = (d: Vec3d) => {
      builds.beginFrame();
      grass.update(eyeAt(d), HEIGHT, { view: null, gameTime: 0, dt: 0.02 } as never);
      // Every upload after the first goes as ranges, as it does under a renderer.
      pass(grass);
      old.update(groundAt(d), reach, R, 0.02);
    };
    const settle = (d: Vec3d) => {
      for (let q = 0; q < 400; q++) {
        frame(d);
        if (grass.stats.pending === 0 && old.stats.pending === 0 && q > 4) return;
      }
      throw new Error('the fields did not come to rest');
    };
    path.forEach((d, k) => {
      each(grass, old, k, [g, gOld]);
      frame(d);
      if (k % 9 === 8 || k === path.length - 1) {
        settle(d);
        expect(differences(grass, old, reanchor === 0), `step ${k}`).toEqual([]);
      }
    });
    return { grass, old, g, gOld, frame, settle };
  }

  it('sends the GPU what the old field sent, bit for bit, when it rebases at every shift', () => {
    // 80 steps of 1.3 m with the widest patch: some 25 shifts, along rows, columns and both.
    const path = walk(7, 80, 1.3);
    const { grass, old, g } = together('mix', path, 0, () => {});
    expect(grass.stats.shifts).toBe(old.stats.shifts);
    expect(grass.stats.shifts).toBeGreaterThan(20);
    // And both are the ground as it is.
    expect(offTruth(grass, g)).toEqual([]);
  }, 120_000);

  it('sends the same ground with its positions on an anchor that stays, to 0.04 mm', () => {
    const path = walk(11, 120, 1.7);
    const { grass, old } = together('g1', path, null, () => {});
    expect(grass.stats.shifts).toBe(old.stats.shifts);
    // Rebased now and then, not at every shift.
    const f = inner(grass).field;
    expect(f.anchor.distanceTo(f.center)).toBeLessThan(32 + 4);
  }, 120_000);

  /**
   * Walks the layer along `path` at `rate` nodes a frame, `each` before every step; at every
   * `stand`th step and at the end it stands until the field rests and is held to the truth.
   */
  function alone(
    mode: GrassMode,
    path: Vec3d[],
    rate: number,
    each: (grass: GrassLayer, k: number, g: Ground) => void,
    stand = 9,
  ) {
    const g = ground();
    const grass = layer(g, mode);
    nodeMs = 2.08 / rate;
    const frame = (d: Vec3d) => {
      // A frame's other work.
      clock += 5;
      grass.update(eyeAt(d), HEIGHT, { view: null, gameTime: 0, dt: 1 / 30 } as never);
      pass(grass);
    };
    const settle = (d: Vec3d) => {
      // At a stand: the data tiles that were late, the town's tester, and then nothing.
      let quiet = 0;
      for (let q = 0; q < 4000 && quiet < 40; q++) {
        const uploads = grass.stats.uploads;
        frame(d);
        quiet = grass.stats.pending === 0 && grass.stats.uploads === uploads ? quiet + 1 : 0;
      }
      expect(quiet, 'the field rests').toBe(40);
    };
    path.forEach((d, k) => {
      each(grass, k, g);
      frame(d);
      if (k % stand === stand - 1 || k === path.length - 1) {
        settle(d);
        expect(offTruth(grass, g), `step ${k}`).toEqual([]);
      }
    });
    return { grass, g, frame, settle };
  }

  it('follows a town planned, data tiles that come late and ground that changes', () => {
    const path = walk(3, 60, 1.1);
    const at = path[30]!.clone();
    let planned = false;
    const run = alone('g1', path, 200, (grass, k, g) => {
      grass.townGrass ??= town(at, () => planned);
      if (k === 0) g.late = 3;
      if (k === 20) {
        planned = true;
        grass.refresh();
      }
      if (k === 40) {
        // The ground lifts (a settlement's ground joins the edits, which `refresh` tells of).
        lift = 3;
        g.version++;
        grass.refresh();
      }
    });
    // The square is bare and its green is marked.
    const f = inner(run.grass).field;
    let bare = 0;
    let green = 0;
    for (let s = 0; s < f.n * f.n; s++) {
      if (f.data.up[s * 4 + 3] === 0) bare++;
      if (f.data.slope[s * 4 + 3] === 1) green++;
    }
    expect(bare).toBeGreaterThan(100);
    expect(green).toBeGreaterThan(100);
  }, 120_000);

  it('finishes a cause’s look at the patch through the shifts of a walk', () => {
    // The widest patch at 32 nodes a frame, as on the machine the carpet was measured on: the
    // whole patch takes some 490 frames, and a runner shifts it every 22 or so. The ground
    // lifts under the run (the fine relief's stamps, a settlement's ground: the lift's
    // version), and the eye comes to a stand five shifts later.
    for (const cause of ['lift', 'refresh'] as const) {
      lift = 0;
      clock = 0;
      const path = walk(17, 130, 0.18);
      let shifts = 0;
      let waiting = 0;
      alone(
        'mix',
        path,
        32,
        (grass, k, g) => {
          if (k === 10) {
            lift = 2;
            // `refresh` alone: a site cleared, whose ground the terrain has taken already.
            if (cause === 'lift') g.version++;
            else grass.refresh();
            shifts = grass.stats.shifts;
          }
          if (k === path.length - 1) {
            shifts = grass.stats.shifts - shifts;
            waiting = grass.stats.pending;
          }
        },
        path.length,
      );
      expect(shifts).toBeGreaterThanOrEqual(4);
      // Most of the patch was still to be looked at when the walk ended.
      expect(waiting).toBeGreaterThan(8000);
    }
  }, 240_000);

  it('grows the grass again where a town’s plan has gone with no word of it', () => {
    const path = walk(5, 1, 1);
    const at = path[0]!.clone();
    let planned = true;
    const g = ground();
    const grass = layer(g, 'g1');
    grass.townGrass = town(at, () => planned);
    const frame = () => {
      grass.update(eyeAt(at), HEIGHT, { view: null, gameTime: 0, dt: 1 / 30 } as never);
      pass(grass);
    };
    const rest = () => {
      for (let q = 0; q < 2000 && (q < 40 || grass.stats.pending > 0); q++) frame();
      expect(grass.stats.pending).toBe(0);
    };
    const bare = () => {
      const f = inner(grass).field;
      let count = 0;
      for (let s = 0; s < f.n * f.n; s++) if (f.data.up[s * 4 + 3] === 0) count++;
      return count;
    };
    rest();
    const square = bare();
    expect(square).toBeGreaterThan(200);
    expect(offTruth(grass, g)).toEqual([]);
    // The settlements are switched off: the tester is gone, and nobody calls `refresh`.
    planned = false;
    rest();
    expect(bare()).toBeLessThan(square - 200);
    expect(offTruth(grass, g)).toEqual([]);
    // And on again, the same way.
    planned = true;
    rest();
    expect(bare()).toBe(square);
    expect(offTruth(grass, g)).toEqual([]);
    // At rest the look costs no node and no upload.
    const uploads = grass.stats.uploads;
    for (let q = 0; q < 200; q++) {
      frame();
      expect(grass.stats.pending).toBe(0);
    }
    expect(grass.stats.uploads).toBe(uploads);
  }, 120_000);

  it('computes a node whose data tile comes a second after the eye has come to a stand', () => {
    const path = walk(5, 8, 1);
    const d = path[7]!;
    const g = ground();
    const grass = layer(g, 'g1');
    const frame = (at: Vec3d) => {
      grass.update(eyeAt(at), HEIGHT, { view: null, gameTime: 0, dt: 1 / 30 } as never);
      pass(grass);
    };
    frame(path[0]!);
    // The data tiles are gone (dropped from the cache) when the patch shifts: its new rim waits.
    g.late = Infinity;
    for (const at of path) frame(at);
    for (let q = 0; q < 30; q++) frame(d);
    const f = inner(grass).field;
    expect(grass.stats.shifts).toBeGreaterThan(1);
    expect(inner(grass).field).toBe(f);
    // Some nodes wait for their tile, and none is in the queue: the field asks every half second.
    const waiting = f.state.filter((v) => v === 2).length;
    expect(waiting).toBeGreaterThan(50);
    expect(waiting).toBeLessThan(f.n * f.n - 50);
    expect(grass.stats.pending).toBe(0);
    g.late = 0;
    let most = 0;
    for (let q = 0; q < 16; q++) {
      frame(d);
      most = Math.max(most, grass.stats.pending);
    }
    // They are asked again, they alone.
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(waiting);
    for (let q = 0; q < 2000 && grass.stats.pending > 0; q++) frame(d);
    expect(f.state.every((v) => v === 1)).toBe(true);
    expect(offTruth(grass, g)).toEqual([]);
  }, 120_000);

  it('walks into a town planned before its ground was in the patch, with no word of it', () => {
    // The plan is there from the start, 90 m ahead: the testers are taken anew at every shift.
    const path = walk(21, 90, 1.2);
    const at = path[80]!.clone();
    const run = alone('g1', path, 200, (grass) => {
      grass.townGrass ??= town(at, () => true);
    });
    expect(inner(run.grass).testers!.town).not.toBeNull();
    const f = inner(run.grass).field;
    let green = 0;
    for (let s = 0; s < f.n * f.n; s++) if (f.data.slope[s * 4 + 3] === 1) green++;
    expect(green).toBeGreaterThan(100);
  }, 120_000);

  it('mows the patch from its first row again after a shift', () => {
    // A town planned round the eye: the mowing crosses half the patch in a frame, and the patch
    // shifts before the next. When the mowing is through, no grass stands on the square, though
    // the nodes' own turn to be computed again is far off.
    const from = walk(23, 1, 1)[0]!;
    const east = new Vec3d(0, 1, 0).cross(from).normalize();
    const north = from.clone().cross(east);
    for (const [dx, dy] of [
      [4.5, 0],
      [0, 4.5],
      [-4.5, -4.5],
    ] as const) {
      clock = 0;
      townMs = 0;
      const to = from
        .clone()
        .addScaled(east, dx / R)
        .addScaled(north, dy / R)
        .normalize();
      let planned = false;
      const g = ground();
      const grass = layer(g, 'mix');
      grass.townGrass = town(from, () => planned);
      nodeMs = 0.065;
      const frame = (p: Vec3d) => {
        clock += 5;
        grass.update(eyeAt(p), HEIGHT, { view: null, gameTime: 0, dt: 1 / 30 } as never);
        pass(grass);
      };
      const d = new Vec3d();
      const standing = () => {
        const f = inner(grass).field;
        const { up } = f.data;
        let count = 0;
        for (let s = 0; s < f.n * f.n; s++) {
          d.set(up[s * 4]!, up[s * 4 + 1]!, up[s * 4 + 2]!);
          if (f.state[s] === 1 && up[s * 4 + 3]! > 0 && d.distanceTo(from) * R < 9) count++;
        }
        return count;
      };
      frame(from);
      frame(from);
      const f = inner(grass).field;
      const nodes = f.n * f.n;
      expect(standing()).toBeGreaterThan(200);
      planned = true;
      grass.refresh();
      // Some 2 ms for half the patch's nodes.
      townMs = 2 / (nodes / 2);
      frame(from);
      expect(f.mown).toBeGreaterThan(nodes * 0.3);
      expect(f.mown).toBeLessThan(nodes * 0.7);
      expect(standing()).toBeGreaterThan(0);
      frame(to);
      expect(grass.stats.shifts).toBe(2);
      for (let q = 0; q < 6 && f.mown < nodes; q++) frame(to);
      expect(f.mown).toBe(nodes);
      expect(grass.stats.pending).toBeGreaterThan(nodes * 0.5);
      expect(standing(), `${dx}, ${dy}`).toBe(0);
    }
  }, 240_000);

  it('rests: nothing pending and no upload while nothing changes', () => {
    const g = ground();
    const grass = layer(g, 'mix');
    const d = walk(5, 1, 1)[0]!;
    const frame = () =>
      grass.update(eyeAt(d), HEIGHT, { view: null, gameTime: 0, dt: 1 / 30 } as never);
    frame();
    for (let q = 0; q < 10; q++) frame();
    expect(grass.stats.pending).toBe(0);
    const uploads = grass.stats.uploads;
    // Two minutes at a stand: the old field began the whole patch again twenty times.
    let busy = 0;
    for (let q = 0; q < 3600; q++) {
      frame();
      if (grass.stats.pending > 0) busy++;
    }
    expect(busy).toBe(0);
    expect(grass.stats.uploads).toBe(uploads);
    expect(inner(grass).field.pending).toBe(0);
  }, 120_000);

  it('looks at the whole patch again on a cause, and uploads only what that changed', () => {
    const g = ground();
    const grass = layer(g, 'mix');
    const d = walk(5, 1, 1)[0]!;
    const frame = () =>
      grass.update(eyeAt(d), HEIGHT, { view: null, gameTime: 0, dt: 1 / 30 } as never);
    const rest = () => {
      for (let q = 0; q < 2000 && (q < 2 || grass.stats.pending > 0); q++) frame();
      expect(grass.stats.pending).toBe(0);
    };
    rest();
    // A pass has bound the inputs (the layer has no renderer here).
    inner(grass).wholeUnsent = false;
    const n = inner(grass).field.n;
    // The ground's version moves and the ground does not: every node again, nothing to send.
    let uploads = grass.stats.uploads;
    g.version++;
    frame();
    expect(grass.stats.pending).toBeGreaterThan(n * n - 2000);
    rest();
    expect(grass.stats.uploads).toBe(uploads);
    // `refresh` (a town planned near the eye) without a town: the same.
    grass.refresh();
    frame();
    expect(grass.stats.pending).toBeGreaterThan(n * n - 2000);
    rest();
    expect(grass.stats.uploads).toBe(uploads);
    // A town on the patch: its square's nodes and its green's go, and no others.
    uploads = grass.stats.uploads;
    let cells = 0;
    grass.townGrass = town(d, () => true);
    grass.refresh();
    for (let q = 0; q < 2000 && (q < 2 || grass.stats.pending > 0); q++) {
      const before = grass.stats.uploads;
      frame();
      if (grass.stats.uploads > before) cells += grass.stats.uploadCells;
    }
    expect(grass.stats.uploads).toBeGreaterThan(uploads);
    // Some 800 nodes lie within 16 m; six inputs each, mown and then computed, and the gaps
    // that go with a range. The old field sent 6 n² nodes at each of its uploads.
    expect(cells).toBeGreaterThan(800);
    expect(cells).toBeLessThan(6 * n * n * 0.5);
    expect(cells / (grass.stats.uploads - uploads)).toBeLessThan(6 * n * n * 0.25);
  }, 120_000);

  it('shifts by its rim: the nodes that stay are not written, and the shells’ mesh stays', () => {
    const g = ground();
    const grass = layer(g, 'mix');
    const path = walk(9, 60, 1.5);
    const frame = (d: Vec3d) =>
      grass.update(eyeAt(d), HEIGHT, { view: null, gameTime: 0, dt: 1 / 30 } as never);
    frame(path[0]!);
    inner(grass).wholeUnsent = false;
    const n = inner(grass).field.n;
    let mesh = inner(grass).shells!.geometry.uuid;
    // Where the blade lattices' wrap lies in the patch, if it does (this walk begins beside one).
    const wrapAt = (f: GrassField) =>
      [f.i0, f.j0].map((first) => Math.min(f.n, 4095 - (((first % 4096) + 4096) % 4096))).join();
    let wrap = wrapAt(inner(grass).field);
    let kept = 0;
    let remade = 0;
    const data = inner(grass).field.data;
    let shifts = grass.stats.shifts;
    let plain = 0;
    let rebased = 0;
    const sizes: string[] = [];
    for (const d of path) {
      const f = inner(grass).field;
      const [i0, j0] = [f.i0, f.j0];
      const anchor = f.anchor;
      const work = { ...f.work };
      frame(d);
      if (grass.stats.shifts === shifts) continue;
      shifts = grass.stats.shifts;
      // The same field and the same arrays: nothing was copied.
      expect(inner(grass).field).toBe(f);
      expect(inner(grass).field.data).toBe(data);
      // The shells' mesh too, but where the blade lattices' wrap has moved in the patch.
      const uuid = inner(grass).shells!.geometry.uuid;
      if (wrapAt(f) === wrap) {
        kept++;
        expect(uuid).toBe(mesh);
      } else {
        remade++;
        expect(uuid).not.toBe(mesh);
        const quads = inner(grass).shells!.geometry.index!.count / 6;
        const lines = wrapAt(f)
          .split(',')
          .map((v) => (Number(v) < n - 1 ? 1 : 0));
        expect(quads).toBe((n - 1 - lines[0]!) * (n - 1 - lines[1]!));
      }
      mesh = uuid;
      wrap = wrapAt(f);
      // The rim: the rows and columns the patch moved by. Its nodes are emptied, and no other.
      const [di, dj] = [Math.abs(f.i0 - i0), Math.abs(f.j0 - j0)];
      const rim = n * n - (n - di) * (n - dj);
      const emptied = f.work.emptied - work.emptied;
      const steep = f.work.steep - work.steep;
      expect(emptied).toBeLessThanOrEqual(rim);
      expect(emptied).toBeGreaterThan(0);
      const st = grass.stats;
      expect(st.uploadCells).toBeLessThanOrEqual(6 * n * n);
      expect(st.uploadRanges).toBeLessThanOrEqual(6 * 16);
      if (f.anchor === anchor) {
        plain++;
        // The steepness's change: the nodes round the rim's and the frame's computed ones, and
        // along the old and the new edge; the old field computed all n² at every upload.
        expect(steep).toBeLessThan(n * n * 0.45);
      } else {
        // A rebase, every 32 m: every node's position, and the steepness's change with it.
        rebased++;
        expect(steep).toBeLessThanOrEqual(n * n + 9 * 208);
      }
      sizes.push(
        `${di},${dj}: rim ${rim}, emptied ${emptied}, steepness ${steep}, sent ${st.uploadCells} ` +
          `nodes, ${st.uploadBytes} B, ${st.uploadRanges} ranges` +
          (f.anchor === anchor ? '' : ' (rebased)'),
      );
    }
    if (process.env.TIMES) console.log(sizes.join('\n'));
    expect(plain).toBeGreaterThan(15);
    expect(rebased).toBeGreaterThan(0);
    expect(rebased).toBeLessThan(plain / 4);
    expect(kept).toBeGreaterThan(0);
    expect(remade).toBeGreaterThan(0);
    expect(inner(grass).shells!.renderOrder).toBe(CARPET_ORDER);
    expect(inner(grass).clumps!.renderOrder).toBe(CARPET_ORDER);
  }, 120_000);

  /** A layer that builds before the grass, in items of 1 ms, for as long as it is let. */
  function busy(builds: BuildScheduler, name: string): number {
    const lease = builds.open(name);
    const from = clock;
    while (lease.next()) clock += 1;
    lease.close();
    return clock - from;
  }

  it('looks again within the frame’s shared build budget, and fills a hole whatever was spent', () => {
    const g = ground();
    const grass = layer(g, 'mix');
    const path = walk(13, 12, 1.5);
    const builds = new BuildScheduler(8, () => clock);
    g.builds = builds;
    // 2 ms are 32 nodes here.
    nodeMs = 0.065;
    let spend = false;
    let trees = 0;
    const frame = (d: Vec3d) => {
      builds.beginFrame();
      clock += 5;
      trees = spend ? busy(builds, 'trees') : 0;
      const pending = grass.stats.pending;
      grass.update(eyeAt(d), HEIGHT, { view: null, gameTime: 0, dt: 1 / 30 } as never);
      pass(grass);
      return pending - grass.stats.pending;
    };
    const of = () => builds.stats().find((s) => s.layer === 'grass')!.stats;
    frame(path[0]!);
    // The layer's weight in the reserve: what it can use against one other layer.
    expect(builds.weights.get('grass')).toBeCloseTo(2 / 6, 12);
    // A cause at a stand: every node is looked at again. With room, 2 ms of them a frame.
    g.version++;
    frame(path[0]!);
    // What an item costs is learned from the nodes, not from the field computed whole.
    expect(of().estimate).toBeLessThan(2);
    expect(frame(path[0]!)).toBe(32);
    // Another layer has spent the frame: one item at most (the frame's guarantee), and the
    // layer is turned away.
    spend = true;
    expect(frame(path[0]!)).toBeLessThanOrEqual(16);
    expect(of().denied).toBe(true);
    // Its share is held back for it in the next frame, and no more than it can use: the other
    // layer keeps 6 of the 8 ms, and the two together stay within the budget.
    const done = frame(path[0]!);
    expect(done).toBeGreaterThan(16);
    expect(trees).toBeGreaterThanOrEqual(6);
    expect(builds.spentMs).toBeLessThan(8 + 1.1);
    // Over many such frames it goes on, and the other layer is not starved.
    let nodes = 0;
    let others = 0;
    for (let q = 0; q < 60; q++) {
      nodes += frame(path[0]!);
      others += trees;
      expect(builds.spentMs).toBeLessThan(8 + 1.1);
    }
    expect(nodes / 60).toBeGreaterThan(12);
    expect(others / 60).toBeGreaterThanOrEqual(6);
    // A hole in the carpet: the rim of a shift is computed on the layer's own 2 ms in a spent
    // frame too, as it was before the layer had a lease.
    spend = false;
    for (let q = 0; q < 2000 && grass.stats.pending > 0; q++) frame(path[0]!);
    expect(grass.stats.pending).toBe(0);
    spend = true;
    const shifts = grass.stats.shifts;
    let k = 1;
    while (grass.stats.shifts === shifts) frame(path[k++]!);
    const f = inner(grass).field;
    expect(f.nextOwed).toBe(true);
    for (let q = 0; q < 6 && f.nextOwed && f.pending >= 32; q++) {
      expect(trees).toBeGreaterThanOrEqual(6);
      expect(frame(path[k - 1]!)).toBe(32);
    }
  }, 120_000);

  it('keeps the carpet’s rim up with a run while the other layers fill every frame', () => {
    // 5.5 m/s at 30 frames a second, 32 nodes in 2 ms: a shift's rim is some 600 nodes every
    // 22 frames, which the field just keeps up with. With another layer taking all it is given,
    // the computed ground reaches as far from the eye as with no other layer at all.
    const run = (spend: boolean) => {
      clock = 0;
      const g = ground();
      const grass = layer(g, 'mix');
      const builds = new BuildScheduler(8, () => clock);
      g.builds = builds;
      nodeMs = 0.065;
      const at = new Vec3d(0.31, 0.93, 0.2).normalize();
      const east = new Vec3d(0, 1, 0).cross(at).normalize();
      const north = at.clone().cross(east);
      let least = Infinity;
      let over = 0;
      let sum = 0;
      const pending: number[] = [];
      for (let q = 0; q < 300; q++) {
        at.addScaled(east, (0.8 * 5.5) / 30 / R)
          .addScaled(north, (0.6 * 5.5) / 30 / R)
          .normalize();
        builds.beginFrame();
        clock += 5;
        const from = clock;
        if (spend) busy(builds, 'trees');
        grass.update(eyeAt(at), HEIGHT, { view: null, gameTime: 0, dt: 1 / 30 } as never);
        pass(grass);
        const built = clock - from;
        pending.push(grass.stats.pending);
        if (q < 100) continue;
        const f = inner(grass).field;
        const c = f.n >> 1;
        for (let k = 0; k < f.n * f.n; k++)
          if (f.state[f.slotOf(k)] !== 1)
            least = Math.min(least, Math.hypot((k % f.n) - c, Math.floor(k / f.n) - c));
        over = Math.max(over, built - 8);
        sum += built;
      }
      return { least: Math.min(least, 62), over, mean: sum / 200, pending };
    };
    const free = run(false);
    const full = run(true);
    expect(free.least).toBeGreaterThan(50);
    expect(full.least).toBe(free.least);
    // Frame for frame the same nodes: the rim is computed as if the frame were empty.
    expect(full.pending).toEqual(free.pending);
    expect(free.pending.filter((p) => p > 0).length).toBeGreaterThan(200);
    // What comes on top of a full frame is the field's own 2 ms at most (32 nodes), as before,
    // and on the average less: turned away, the layer has its share held back in the next frame.
    expect(full.over).toBeLessThanOrEqual(2.08 + 1e-6);
    // 8.4 ms, where the field's 2 ms on top of every full frame were 10.1.
    expect(full.mean).toBeLessThan(8 + 0.6);
  }, 240_000);
});

describe('what the carpet’s nodes come from', () => {
  it('names every part a change of which computes the patch again', () => {
    const edits = { version: 0, stack: { operatorCount: 4 } };
    const terrain = { liftVersion: 1, exaggerationUniform: { value: 1 }, currentWorld: {} };
    const opts = { reliefScale: 0.2, detail: {}, fineRelief: {}, edits, zoneShift: null };
    const infra = {};
    const same = (a: unknown[], b: unknown[]) => a.every((v, k) => Object.is(v, b[k]));
    const base = groundCauses(terrain, opts, infra);
    expect(same(base, groundCauses(terrain, { ...opts }, infra))).toBe(true);
    const changes: [string, unknown[]][] = [
      ['the lift', groundCauses({ ...terrain, liftVersion: 2 }, opts, infra)],
      ['the world', groundCauses({ ...terrain, currentWorld: {} }, opts, infra)],
      [
        'the exaggeration',
        groundCauses({ ...terrain, exaggerationUniform: { value: 2 } }, opts, infra),
      ],
      ['the relief', groundCauses(terrain, { ...opts, reliefScale: 0.3 }, infra)],
      ['the fine relief off', groundCauses(terrain, { ...opts, fineRelief: null }, infra)],
      ['the detail', groundCauses(terrain, { ...opts, detail: {} }, infra)],
      ['an adoption', groundCauses(terrain, { ...opts, edits: { ...edits, version: 1 } }, infra)],
      [
        'an operator',
        groundCauses(terrain, { ...opts, edits: { ...edits, stack: { operatorCount: 5 } } }, infra),
      ],
      ['the zones', groundCauses(terrain, { ...opts, zoneShift: {} }, infra)],
      ['the beds', groundCauses(terrain, { ...opts, bedSlopes: {} } as never, infra)],
      ['the furlongs', groundCauses(terrain, { ...opts, finestLift: () => 0 } as never, infra)],
      ['the infrastructure', groundCauses(terrain, opts, {})],
    ];
    for (const [what, now] of changes) expect(same(base, now), what).toBe(false);
  });
});
