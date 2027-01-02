/**
 * The ground along a walk as plain data, for the measure of the ground that shivers (WP-2.228a,
 * tools/stillGround.preview.ts): the level-6 data tiles round it with the edits and the rivers that
 * reach them, and what the selection reads of every other tile the cut looks at. Made once with a
 * GPU (`stillWorld`) and kept beside the tools' worlds; read back in plain Node (`StillGround`).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import { Noise3 } from '../src/core/noise';
import { hashString64, rng } from '../src/core/rng';
import {
  parentTile,
  parseTileKey,
  tileForDirection,
  tileKey,
  tileKeyString,
  TILE_BORDER,
  TILE_STRIDE,
  TILE_TEXELS,
} from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { LodCut } from '../src/render/common/terrain/lodCut';
import { DEFAULT_LOD, vertexSpacing } from '../src/render/common/terrain/quadtree';
import type { LodView } from '../src/render/common/terrain/quadtree';
import { dataTileFor, facetSampler } from '../src/render/common/terrain/tileMesh';
import type { FacetSampler, MeshOptions } from '../src/render/common/terrain/tileMesh';
import type { EditOperator } from '../src/world/edits/stack';
import { SETTLEMENT_LOD, TerrainEdits } from '../src/world/edits/terrainEdits';
import { FINE_STAMPS } from '../src/world/fineStamps';
import type { FineRelief } from '../src/world/fineRelief';
import type { TileData } from '../src/world/gpu/tileSynth';
import { dataTileError } from '../src/world/gpu/tilePages';
import { alignmentCorridors } from '../src/world/networks/alignments';
import { SettlementFrame } from '../src/world/settlements/frame';
import { growSettlement } from '../src/world/settlements/grown';
import { groundContext, groundOperators } from '../src/world/settlements/grown/groundOps';
import { plainGround, walkRelief, waterSource } from '../src/world/walk/ground';
import type { PlainGround, WalkWorldData } from '../src/world/walk/ground';
import { testGpu } from '../tests/gpu/device';
import { readSite, sitePack, siteWorld } from './grownSites';
import { previewGivenDigest } from './previewWorld';
import { GENERATOR_VERSION } from '../src/world/worldStore';

/** What the selection reads of a tile: its data's error and the range of its heights (m). */
export type TileFacts = [error: number, lo: number, hi: number];

export interface StillWorld {
  world: WalkWorldData;
  reliefScale: number;
  /** The planet's highest ground (m). */
  highest: number;
  ground: PlainGround;
  /** Every tile of levels 0 to 6 the cuts asked about, by `tileKeyString`. */
  facts: [string, TileFacts][];
  /** The level-6 tiles under adopted settlements' steps: `TerrainEdits.terraceError` by tile. */
  steps: [string, number][];
  /** The roads' centerlines near the tiles: unit directions, three numbers a point. */
  roads: Float64Array[];
}

/** A walk to keep the ground of: poses a few meters apart. */
export interface StillPlace {
  name: string;
  /** Settlements whose ground stands. */
  settlements: number[];
  /** Ground directions the eye passes over. */
  way: Vec3d[];
  /** How far round the way the ground's own data is kept (m). */
  reach: number;
}

const DIR = join(tmpdir(), 'wanderglobe-tools-worlds');

/** A view standing over ground `h` m high at `d`, looking along `forward`. */
export function stillView(
  d: Readonly<Vec3d>,
  h: number,
  forward: Readonly<Vec3d>,
  radius: number,
  highest: number,
  lines = 1440,
): LodView {
  return {
    eye: d.clone().scale(radius + h),
    forward,
    up: d.clone(),
    fovY: (50 * Math.PI) / 180,
    aspect: 16 / 9,
    viewportHeight: lines,
    radius,
    exaggeration: 1,
    maxHeight: highest,
  };
}

const keyHash = (p: StillPlace, alignments: string | undefined): string =>
  hashString64(
    JSON.stringify([
      p.settlements,
      p.way.map((d) => [d.x.toFixed(9), d.y.toFixed(9), d.z.toFixed(9)]),
      p.reach,
      alignments ?? null,
      previewGivenDigest ?? null,
      GENERATOR_VERSION,
      2,
    ]),
  ).toString(16);

/** The ground of some places: from the disk, or made with a GPU and kept. */
export async function stillWorlds(
  seed: string,
  places: readonly StillPlace[],
  alignments: string | undefined,
): Promise<StillWorld[]> {
  const files = places.map((p) =>
    join(DIR, `still-${seed}-${p.name}-${keyHash(p, alignments)}.v8`),
  );
  if (files.some((f) => !existsSync(f))) await make(seed, places, files, alignments);
  return files.map((f) => deserialize(readFileSync(f)) as StillWorld);
}

async function make(
  seed: string,
  places: readonly StillPlace[],
  files: readonly string[],
  alignments: string | undefined,
): Promise<void> {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter, and the ground is not kept yet');
  const t0 = performance.now();
  const lap = (s: string) =>
    console.log(`[${((performance.now() - t0) / 1000).toFixed(0)} s] ${s}`);
  const w = await siteWorld(gpu, { seed, alignments });
  lap(`world with ${w.edits.count} edits`);
  const R = w.params.radius;
  const { points, population } = w.built.graph.settlements;
  let highest = 0;
  for (const h of w.global.height) highest = Math.max(highest, h);
  const maps = w.built.world.maps;
  const world: WalkWorldData = {
    seed: w.params.seed,
    radius: R,
    relief: {
      geology: w.synth.geology,
      windEast: maps.windEast,
      windNorth: maps.windNorth,
      n: w.built.world.info.resolution,
      tunnels: [],
    },
    settlements: { points, population },
  };
  for (const s of new Set(places.flatMap((p) => p.settlements))) {
    const site = await readSite(w, s, true);
    const plan = growSettlement(site.input, site.patch, site.seed, sitePack(site.input));
    const frame = new SettlementFrame(plan.center, R);
    const { x0, y0, nx, ny, cell } = site.patch;
    const reach = Math.hypot(Math.max(-x0, x0 + nx * cell), Math.max(-y0, y0 + ny * cell));
    const ops: EditOperator[] = groundOperators(plan, frame, {
      ref: s,
      radius: R,
      context: groundContext(w.edits, frame, reach),
      patch: site.patch,
    });
    w.edits.adoptSettlement(`still:${s}`, ops);
    lap(`settlement ${s} ${plan.name}: ${ops.length} operators`);
  }
  const facts = new Map<string, TileFacts>();
  const fact = (d: TileData): TileFacts => [
    dataTileError(d),
    Math.max(0, d.minHeight),
    Math.max(0, d.maxHeight),
  ];
  const corridors = w.alignments
    ? alignmentCorridors(w.alignments, w.params.seed, w.global.geology ?? null)
    : [];
  for (let k = 0; k < places.length; k++) {
    const p = places[k]!;
    // The level-6 tiles round the way, whole.
    const keys = new Map<string, TileKey>();
    for (const d of p.way) {
      const e = new Vec3d(0, 1, 0).cross(d).normalize();
      const n = d.clone().cross(e);
      for (let a = -2; a <= 2; a++)
        for (let b = -2; b <= 2; b++) {
          const q = d
            .clone()
            .addScaled(e, (a * p.reach) / 2 / R)
            .addScaled(n, (b * p.reach) / 2 / R)
            .normalize();
          const t = tileForDirection(q, 6);
          keys.set(tileKeyString(t), t);
        }
    }
    const tiles: TileData[] = [];
    const list = [...keys.values()];
    for (let i = 0; i < list.length; i += 8)
      tiles.push(...(await w.synth.generate(list.slice(i, i + 8))));
    for (const t of tiles) facts.set(tileKeyString(t.key), fact(t));
    lap(`${p.name}: ${tiles.length} tiles whole`);
    // What the cut asks of the others, all the way round at stops along the way.
    const asked = new Set<string>();
    const stops = p.way.filter((_, i) => i % Math.max(1, Math.ceil(p.way.length / 8)) === 0);
    for (const d of stops) {
      const here = tiles.find(
        (t) => tileKeyString(t.key) === tileKeyString(tileForDirection(d, 6)),
      )!;
      const view = stillView(
        d,
        here.maxHeight,
        new Vec3d(0, 1, 0).cross(d).normalize(),
        R,
        highest,
      );
      for (let round = 0; round < 12; round++) {
        const lacking = new Map<string, TileKey>();
        const of = (t: TileKey): TileFacts | null => {
          let up = t;
          while (up.level > 6) up = parentTile(up)!;
          const key = tileKeyString(up);
          const f = facts.get(key);
          asked.add(key);
          if (!f) lacking.set(key, up);
          return f ?? null;
        };
        new LodCut().update(
          view,
          { ...DEFAULT_LOD, sseThreshold: 1.5 },
          () => true,
          0,
          (t) => {
            const f = of(t);
            return f && [f[1], f[2]];
          },
          (t) => (t.level <= 6 ? (of(t)?.[0] ?? null) : null),
        );
        if (lacking.size === 0) break;
        const want = [...lacking.values()];
        for (let i = 0; i < want.length; i += 8)
          for (const t of await w.synth.generate(want.slice(i, i + 8), false))
            facts.set(tileKeyString(t.key), fact(t));
      }
    }
    lap(`${p.name}: ${asked.size} tiles asked`);
    const steps: [string, number][] = [];
    for (const key of asked) {
      const { face, level, x, y } = parseTileKey(key);
      if (level < 6) continue;
      for (let l = 6; l <= SETTLEMENT_LOD.level; l++)
        for (let b = 0; b < 1 << (l - 6); b++)
          for (let a = 0; a < 1 << (l - 6); a++) {
            const t = tileKey(face, l, (x << (l - 6)) + a, (y << (l - 6)) + b);
            const e = w.edits.terraceError(t);
            if (e > 0) steps.push([tileKeyString(t), e]);
          }
    }
    const near = (c: Readonly<Vec3d>) => keys.has(tileKeyString(tileForDirection(c, 6)));
    const roads: Float64Array[] = [];
    for (const c of corridors) {
      const q = new Vec3d();
      let some = false;
      for (let i = 0; i < c.points.length && !some; i += 3)
        some = near(q.set(c.points[i]!, c.points[i + 1]!, c.points[i + 2]!));
      if (some) roads.push(c.points);
    }
    const out: StillWorld = {
      world,
      reliefScale: w.params.reliefScale,
      highest,
      ground: plainGround({ radius: R, edits: w.edits, rivers: w.index }, tiles),
      facts: [...asked].map((key) => [key, facts.get(key)!]),
      steps,
      roads,
    };
    mkdirSync(DIR, { recursive: true });
    writeFileSync(files[k]!, serialize(out));
    lap(`${p.name}: kept in ${files[k]}`);
  }
}

/** The ground of a `StillWorld` as the cut and the eye read it, in plain Node. */
export class StillGround {
  readonly radius: number;
  readonly edits: TerrainEdits;
  /** Without any edit but the rivers'. */
  private readonly bare: TerrainEdits;
  private readonly tiles = new Map<string, TileData>();
  private readonly facts: Map<string, TileFacts>;
  private readonly steps: Map<string, number>;
  private readonly opts: MeshOptions;
  private readonly plain: MeshOptions;
  private readonly facets = [
    new Map<string, FacetSampler>(),
    new Map<string, FacetSampler>(),
  ] as const;
  private readonly ranges = new Map<string, readonly [number, number] | null>();
  private readonly relief: FineRelief | null;

  constructor(readonly w: StillWorld) {
    const R = (this.radius = w.world.radius);
    const channels = w.ground.water ? waterSource(w.ground.water, R) : null;
    this.edits = new TerrainEdits({ radius: R, channels, baked: w.ground.edits ?? undefined });
    this.bare = new TerrainEdits({ radius: R, channels });
    for (const t of w.ground.tiles) this.tiles.set(tileKeyString(t.key), t);
    this.facts = new Map(w.facts);
    this.steps = new Map(w.steps);
    this.relief = walkRelief(w.world);
    this.opts = {
      radius: R,
      reliefScale: w.reliefScale,
      mode: 'height',
      detail: new Noise3(rng(w.world.seed, 'render-detail')),
      fineRelief: this.relief,
      edits: this.edits,
    } as MeshOptions;
    this.plain = { ...this.opts, edits: this.bare } as MeshOptions;
  }

  /** The level-6 tile under `t`, whole, or undefined. */
  data(t: TileKey): TileData | undefined {
    return this.tiles.get(tileKeyString(dataTileFor(t)));
  }

  /** The surface level `level` draws at `d` (m); without the roads and pads where `plain`. */
  drawn(d: Readonly<Vec3d>, level: number, plain = false): number {
    const t = tileForDirection(d, level);
    return this.drawnOn(t, d, plain);
  }

  /** The same, as tile `t`, which holds `d`, draws it. */
  drawnOn(t: TileKey, d: Readonly<Vec3d>, plain = false): number {
    const key = tileKeyString(t);
    const kept = this.facets[plain ? 1 : 0];
    let f = kept.get(key);
    if (!f) {
      const data = this.data(t);
      if (!data) throw new Error(`no data under ${key}`);
      kept.set(key, (f = facetSampler(t, data, plain ? this.plain : this.opts)));
    }
    return f(d);
  }

  /** The range of a tile's heights (m), as its slot's summary tells the cut. */
  readonly heightRange = (t: TileKey): readonly [number, number] | null => {
    const key = tileKeyString(t);
    let r = this.ranges.get(key);
    if (r !== undefined) return r;
    let up = t;
    while (up.level > 6) up = parentTile(up)!;
    const f = this.facts.get(tileKeyString(up));
    r = f ? [f[1], f[2]] : null;
    const data = t.level > 6 ? this.tiles.get(tileKeyString(up)) : undefined;
    if (data) {
      const size = TILE_TEXELS >> (t.level - 6);
      const x = t.x * size - up.x * TILE_TEXELS + TILE_BORDER;
      const y = t.y * size - up.y * TILE_TEXELS + TILE_BORDER;
      let lo = Infinity;
      let hi = 0;
      for (let j = y; j <= y + size; j++)
        for (let i = x; i <= x + size; i++) {
          const h = Math.max(0, data.height[j * TILE_STRIDE + i]!);
          lo = Math.min(lo, h);
          hi = Math.max(hi, h);
        }
      r = [lo, hi];
    }
    this.ranges.set(key, r);
    return r;
  };

  private readonly errors = new Map<string, number | null>();

  /** What the renderer answers for a tile's error today (`TerrainRenderer.nodeError`). */
  readonly nodeError = (t: TileKey): number | null => {
    const key = tileKeyString(t);
    let e = this.errors.get(key);
    if (e !== undefined) return e;
    const own = this.facts.get(key)?.[0] ?? null;
    let steps = 0;
    if (t.level >= 6) {
      const up = Math.max(0, t.level - SETTLEMENT_LOD.level);
      steps =
        this.steps.get(tileKeyString(tileKey(t.face, t.level - up, t.x >> up, t.y >> up))) ?? 0;
    }
    const data = t.level >= FINE_STAMPS.minLevel ? this.data(t) : undefined;
    const stamps = data
      ? (this.relief?.stampError(data, t, vertexSpacing(t.level, this.radius)) ?? 0)
      : 0;
    const most = Math.max(steps, stamps);
    e = most > 0 ? Math.max(own ?? 0, most) : own;
    this.errors.set(key, e);
    return e;
  };

  /** Whether an edit reaches tile `t`. */
  edited(t: TileKey): boolean {
    return t.level >= 6 && this.edits.stack.piecesForTile(t).length > 0;
  }
}
