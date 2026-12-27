/**
 * The coasts' profile per seed (WP-2.70 follow-up): height and slope of the land within 2 km of
 * the sea, binned by the rock and the province at the shore, on the global grid's coastal cells
 * and on level-6 tiles round a sample of them. Run once per generator (in a worktree for an
 * older one) with LABEL, then with BEFORE naming the older label to write the table.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/coastProfile.preview.ts
 *
 * Env: SEEDS (1983,4,6,9,14), OUT (tools/out/wp270f), LABEL (g<GENERATOR_VERSION>), BEFORE (a
 * label whose OUT/coast-<label>.json exists: writes OUT/coast-<before>-<label>.md), TILES (100 level-6 tiles per
 * seed round randomly drawn coastal cells), GRES (the app's default), TUNE (a JSON of the tile
 * kernel's tuning overrides).
 *
 * On the tiles, sea is ground at or under 0 m outside a lake; a land sample's distance to the
 * sea comes from a chamfer transform over the tile, kept only where it is shorter than the
 * distance to the tile's edge (sea beyond the edge is not seen); a sample in a sea cell is binned
 * by the highest land cell beside it. Per shore (land samples within
 * 70 m of the sea) and per ring 100 to 200 m inland:
 * - cliff: the shore sample's slope is at least 0.7 m/m (35°);
 * - tall: the ring stands 25 m or more above the sea; low bank: 5 m or less;
 * - the kernel's cliff gate: the global grid's slope there times 1,500 m (the `relief` the
 *   kernel's coastal profile reads) is 50 m or more, where its headlands are cut into cliffs.
 * The global grid: the coastal cells (land with a sea cell beside it) and their height, the
 * first ground the kernel interpolates from.
 *
 * Margins (D-415): each shore is also binned by its plate margin on the tectonic grid, by the
 * nearest boundary in units of that boundary type's uplift width (`UPLIFT_PROFILES`, scaled by
 * the planet): convergent (collision, cordillera, trench or island arc within 1.5 widths), else
 * divergent or transform (ridge, rift or transform within 1.5 widths), else passive; and by the
 * boundary uplift of its global cell (reference m).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { directionToCubeFace } from '../src/core/coords';
import type { CubeFaceUv } from '../src/core/coords';
import { CubeGrid } from '../src/core/cubeGrid';
import {
  tileForDirection,
  tileKeyString,
  tileSampleDirection,
  tileSampleIndex,
  TILE_TEXELS,
} from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { landformScale } from '../src/core/units';
import { BoundaryType } from '../src/world/boundaries';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { UPLIFT_PROFILES } from '../src/world/elevation';
import { distanceFromSources } from '../src/world/fields';
import { globalMapSampler } from '../src/world/edits/samplers';
import {
  NO_LAKE,
  sampleSpacing,
  TILE_SYNTH_TUNING,
  TileSynthesizer,
} from '../src/world/gpu/tileSynth';
import { ROCK_NAMES, rockOf } from '../src/world/lithology';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { PROVINCE_NAMES } from '../src/world/provinces';
import { RiverIndex } from '../src/world/riverIndex';
import { GENERATOR_VERSION } from '../src/world/worldStore';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';

const env = process.env;
const OUT = env.OUT ?? join(import.meta.dirname, 'out', 'wp270f');
const LABEL = env.LABEL ?? `g${GENERATOR_VERSION}`;
const SEEDS = (env.SEEDS ?? '1983,4,6,9,14').split(',');
const TILES = Number(env.TILES ?? 100);
/** Distance bands (m) for the heights. */
const BANDS = [150, 500, 1000, 2000];

interface Bin {
  /** Shore samples, and those steep as a cliff. */
  shore: number;
  cliff: number;
  /** Shore samples where the kernel's cliff gate is open. */
  gate: number;
  /** Ring samples (100–200 m inland), tall and low. */
  ring: number;
  tall: number;
  low: number;
  /** Heights per distance band, rounded to 1 m, as counts (for medians). */
  heights: Record<number, Record<number, number>>;
  /** The global grid: coastal cells and their heights (m, rounded). */
  cells: number;
  cellHeights: Record<number, number>;
}
const bin = (): Bin => ({
  shore: 0,
  cliff: 0,
  gate: 0,
  ring: 0,
  tall: 0,
  low: 0,
  heights: Object.fromEntries(BANDS.map((b) => [b, {}])),
  cells: 0,
  cellHeights: {},
});
const count = (h: Record<number, number>, v: number) => {
  const k = Math.round(v);
  h[k] = (h[k] ?? 0) + 1;
};
const quantile = (h: Record<number, number>, q: number) => {
  const ks = Object.keys(h)
    .map(Number)
    .sort((a, b) => a - b);
  const total = ks.reduce((t, k) => t + h[k]!, 0);
  if (!total) return NaN;
  let acc = 0;
  for (const k of ks) {
    acc += h[k]!;
    if (acc >= q * total) return k;
  }
  return ks.at(-1)!;
};
const merge = (a: Bin, b: Bin) => {
  for (const k of ['shore', 'cliff', 'gate', 'ring', 'tall', 'low', 'cells'] as const) a[k] += b[k];
  for (const band of BANDS)
    for (const [k, v] of Object.entries(b.heights[band]!))
      a.heights[band]![Number(k)] = (a.heights[band]![Number(k)] ?? 0) + v;
  for (const [k, v] of Object.entries(b.cellHeights))
    a.cellHeights[Number(k)] = (a.cellHeights[Number(k)] ?? 0) + v;
};

interface SeedResult {
  seed: string;
  generator: number;
  all: Bin;
  rock: Record<string, Bin>;
  province: Record<string, Bin>;
  /** By plate margin and by boundary uplift (D-415); absent in older runs. */
  margin?: Record<string, Bin>;
  uplift?: Record<string, Bin>;
}

/** Margin classes and uplift bins (D-415). */
const MARGINS = ['convergent', 'divergent or transform', 'passive'];
const CONVERGENT: number[] = [
  BoundaryType.Collision,
  BoundaryType.Cordillera,
  BoundaryType.Trench,
  BoundaryType.IslandArc,
];
const UPLIFT_BINS: [string, number][] = [
  ['uplift < 0 m', 0],
  ['uplift 0–250 m', 250],
  ['uplift 250–1000 m', 1000],
  ['uplift ≥ 1000 m', Infinity],
];

it('profiles the coasts', { timeout: 7_200_000 }, async () => {
  mkdirSync(OUT, { recursive: true });
  const before = env.BEFORE;
  if (!before) {
    const gpu = await testGpu();
    if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
    const results: SeedResult[] = [];
    for (const seedText of SEEDS) {
      const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: seedText });
      const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
      const gres = Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
      const { global, world } = await previewWorld(
        gpu,
        params,
        COARSE_RESOLUTION,
        gres,
        built.graph,
      );
      const n = global.n;
      const R = params.radius;
      const f = global.finish;
      const lake = f.drainage.lakeDepth;
      const lith = f.lithology!;
      const prov = f.province!;
      const grid = new CubeGrid(n);
      const res: SeedResult = {
        seed: seedText,
        generator: GENERATOR_VERSION,
        all: bin(),
        rock: {},
        province: {},
        margin: {},
        uplift: {},
      };
      // The plate margin per tectonic cell (D-415): the nearest boundary of each type, in widths.
      const tn = world.info.resolution;
      const tgrid = new CubeGrid(tn);
      const tb = world.maps.boundary;
      const conv = new Float64Array(tgrid.cellCount).fill(Infinity);
      const other = new Float64Array(tgrid.cellCount).fill(Infinity);
      for (const prof of UPLIFT_PROFILES) {
        const src = new Uint8Array(tgrid.cellCount);
        for (let c = 0; c < tgrid.cellCount; c++) if (tb[c] === prof.type) src[c] = 1;
        if (!src.includes(1)) continue;
        const width = prof.width * landformScale(R);
        const field = distanceFromSources(tgrid, src, (3 * width) / R);
        const into = CONVERGENT.includes(prof.type) ? conv : other;
        for (let c = 0; c < tgrid.cellCount; c++)
          into[c] = Math.min(into[c]!, (field.angle[c]! * R) / width);
      }
      const tuv: CubeFaceUv = { face: 0, u: 0, v: 0 };
      const td = new Vec3d();
      const marginOf = (c: number) => {
        td.set(grid.centers[c * 3]!, grid.centers[c * 3 + 1]!, grid.centers[c * 3 + 2]!);
        directionToCubeFace(td, tuv);
        const t =
          (tuv.face * tn + Math.min(tn - 1, Math.floor(tuv.v * tn))) * tn +
          Math.min(tn - 1, Math.floor(tuv.u * tn));
        return conv[t]! <= 1.5 ? MARGINS[0]! : other[t]! <= 1.5 ? MARGINS[1]! : MARGINS[2]!;
      };
      const upliftOf = (c: number) => UPLIFT_BINS.find(([, top]) => global.uplift[c]! < top)![0];
      // A shore sample in a sea cell takes the rock and province of the highest land beside it.
      const landOf = (c: number) => {
        if (global.height[c]! > 0) return c;
        let best = c;
        for (let k = 0; k < 8; k++) {
          const nb = grid.neighbors8[c * 8 + k]!;
          if (nb >= 0 && global.height[nb]! > Math.max(0, global.height[best]!)) best = nb;
        }
        return best;
      };
      const binsAt = (c0: number) => {
        const c = landOf(c0);
        return [
          res.all,
          (res.rock[ROCK_NAMES[rockOf(lith[c]!)]!] ??= bin()),
          (res.province[PROVINCE_NAMES[prov[c]!]!] ??= bin()),
          (res.margin![marginOf(c)] ??= bin()),
          (res.uplift![upliftOf(c)] ??= bin()),
        ];
      };
      const sea = (c: number) => global.height[c]! <= 0 && !(lake[c]! > 0);
      const coastal: number[] = [];
      for (let c = 0; c < grid.cellCount; c++) {
        if (global.height[c]! <= 0 || lake[c]! > 0) continue;
        let bySea = false;
        for (let k = 0; k < 4; k++) if (sea(grid.neighbors4[c * 4 + k]!)) bySea = true;
        if (!bySea) continue;
        coastal.push(c);
        for (const b of binsAt(c)) {
          b.cells++;
          count(b.cellHeights, global.height[c]!);
        }
      }

      // Level-6 tiles round coastal cells drawn at random.
      let state = 0x51ed27f3;
      const next = () => {
        state = (Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0;
        return state / 2 ** 32;
      };
      const keys = new Map<string, TileKey>();
      const d = new Vec3d();
      for (let tries = 0; keys.size < TILES && tries < TILES * 50; tries++) {
        const c = coastal[Math.floor(next() * coastal.length)]!;
        d.set(grid.centers[c * 3]!, grid.centers[c * 3 + 1]!, grid.centers[c * 3 + 2]!);
        const k = tileForDirection(d, 6);
        keys.set(tileKeyString(k), k);
      }
      const synth = new TileSynthesizer(global.grid, {
        seed: params.seed,
        reliefScale: params.reliefScale,
        radius: R,
        biome: f.biome,
        lakeDepth: lake,
        height: global.height,
        forest: f.forest,
        treeline: f.treeline,
        valleyFloor: f.display.valleyFloor,
        lithology: f.lithology,
        geology: global.geology,
        province: f.province,
        basinCell: f.drainage.basinCell,
        basinLevel: f.drainage.basinLevel,
        // TUNE: a JSON of TILE_SYNTH_TUNING overrides, to try the kernel's coast (WP-2.81).
        tuning: env.TUNE ? (JSON.parse(env.TUNE) as Partial<typeof TILE_SYNTH_TUNING>) : undefined,
        index: new RiverIndex(f.rivers, {
          height: global.height,
          radius: R,
          lakeDepth: lake,
          channels: f.channels,
        }),
      });
      const heightAt = globalMapSampler(global.height, n);
      const cellAngle = Math.PI / 4 / n;
      const e1 = new Vec3d();
      const e2 = new Vec3d();
      const q = new Vec3d();
      /** The kernel's coastal slope: central differences half a cell each way. */
      const gslope = (p: Readonly<Vec3d>) => {
        e1.set(0, 1, 0).cross(p).normalize();
        e2.copy(p).cross(e1);
        const dh = (e: Vec3d) =>
          heightAt(q.copy(p).addScaled(e, cellAngle).normalize()) -
          heightAt(q.copy(p).addScaled(e, -cellAngle).normalize());
        return Math.hypot(dh(e1), dh(e2)) / (2 * cellAngle * R);
      };
      const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
      const cellOf = (p: Readonly<Vec3d>) => {
        directionToCubeFace(p, uv);
        const j = Math.min(n - 1, Math.floor(uv.v * n));
        const i = Math.min(n - 1, Math.floor(uv.u * n));
        return (uv.face * n + j) * n + i;
      };
      const N = TILE_TEXELS;
      const dist = new Float32Array(N * N);
      const list = [...keys.values()];
      for (let k0 = 0; k0 < list.length; k0 += 8) {
        for (const t of await synth.generate(list.slice(k0, k0 + 8))) {
          const sp = sampleSpacing(t.key.level, R);
          const H = (x: number, y: number) => t.height[tileSampleIndex(x, y)]!;
          const isSea = (x: number, y: number) => {
            const s = tileSampleIndex(x, y);
            return t.height[s]! <= 0 && !(t.lake[s]! > NO_LAKE * 0.5 && t.height[s]! < t.lake[s]!);
          };
          // Chamfer distance (samples) to the sea.
          for (let y = 0; y < N; y++)
            for (let x = 0; x < N; x++) dist[y * N + x] = isSea(x, y) ? 0 : 1e9;
          const relax = (x: number, y: number, dx: number, dy: number, w: number) => {
            const xx = x + dx;
            const yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= N || yy >= N) return;
            const v = dist[yy * N + xx]! + w;
            if (v < dist[y * N + x]!) dist[y * N + x] = v;
          };
          for (let y = 0; y < N; y++)
            for (let x = 0; x < N; x++) {
              relax(x, y, -1, 0, 1);
              relax(x, y, 0, -1, 1);
              relax(x, y, -1, -1, Math.SQRT2);
              relax(x, y, 1, -1, Math.SQRT2);
            }
          for (let y = N - 1; y >= 0; y--)
            for (let x = N - 1; x >= 0; x--) {
              relax(x, y, 1, 0, 1);
              relax(x, y, 0, 1, 1);
              relax(x, y, 1, 1, Math.SQRT2);
              relax(x, y, -1, 1, Math.SQRT2);
            }
          for (let y = 1; y < N - 1; y++)
            for (let x = 1; x < N - 1; x++) {
              const ds = dist[y * N + x]!;
              if (ds <= 0) continue;
              const m = ds * sp;
              if (m > 2000) continue;
              const edge = Math.min(x, y, N - 1 - x, N - 1 - y) * sp;
              if (m > edge) continue;
              const h = H(x, y);
              if (!(h > 0)) continue;
              tileSampleDirection(t.key, x, y, d);
              const bins = binsAt(cellOf(d));
              const slope =
                Math.hypot(H(x + 1, y) - H(x - 1, y), H(x, y + 1) - H(x, y - 1)) / (2 * sp);
              const band = BANDS.find((b) => m <= b)!;
              for (const b of bins) count(b.heights[band]!, h);
              if (m <= 70) {
                const gate = gslope(d) * 1500 >= 50;
                for (const b of bins) {
                  b.shore++;
                  if (slope >= 0.7) b.cliff++;
                  if (gate) b.gate++;
                }
              } else if (m >= 100 && m <= 200) {
                for (const b of bins) {
                  b.ring++;
                  if (h >= 25) b.tall++;
                  if (h <= 5) b.low++;
                }
              }
            }
        }
      }
      synth.dispose();
      const a = res.all;
      console.log(
        `seed ${seedText}: ${coastal.length} coastal cells, median ${quantile(a.cellHeights, 0.5)} m; tiles ${keys.size}: cliff ${((100 * a.cliff) / a.shore).toFixed(1)}%, tall ${((100 * a.tall) / a.ring).toFixed(1)}%, low ${((100 * a.low) / a.ring).toFixed(1)}%`,
      );
      results.push(res);
    }
    writeFileSync(join(OUT, `coast-${LABEL}.json`), JSON.stringify(results));
    return;
  }

  // The table.
  const A = JSON.parse(readFileSync(join(OUT, `coast-${before}.json`), 'utf8')) as SeedResult[];
  const B = existsSync(join(OUT, `coast-${LABEL}.json`))
    ? (JSON.parse(readFileSync(join(OUT, `coast-${LABEL}.json`), 'utf8')) as SeedResult[])
    : [];
  const pc = (x: number, of: number) => (of ? `${((100 * x) / of).toFixed(0)}%` : '–');
  const row = (name: string, b: Bin) =>
    `| ${name} | ${b.cells} | ${quantile(b.cellHeights, 0.5)} m | ${quantile(b.cellHeights, 0.9)} m | ${b.shore} | ${pc(b.cliff, b.shore)} | ${pc(b.gate, b.shore)} | ${pc(b.tall, b.ring)} | ${pc(b.low, b.ring)} | ${BANDS.map((band) => `${quantile(b.heights[band]!, 0.5)}`).join(' / ')} m |`;
  const head = [
    '| | coastal cells | cell median | cell p90 | shore samples | cliff | cliff gate open | tall at 150 m | low bank at 150 m | median at ≤150 / 500 / 1000 / 2000 m |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  const lines = [
    `# Coast profiles, ${before} and ${LABEL}`,
    '',
    'Coastal cells: global-grid land cells beside a sea cell, and their height (the ground the kernel interpolates from at the shore). On level-6 tiles round coastal cells: cliff, the shore (≤ 70 m from the sea) at 0.7 m/m or steeper; cliff gate open, the global slope × 1,500 m ≥ 50 m there (the kernel cuts headlands into cliffs); tall, the ground 100–200 m inland at 25 m or more; low bank, at 5 m or less.',
    '',
    '## Per seed',
    '',
    ...head,
  ];
  for (const r of B) {
    const ra = A.find((x) => x.seed === r.seed);
    if (ra) lines.push(row(`${r.seed} ${before}`, ra.all));
    lines.push(row(`${r.seed} ${LABEL}`, r.all));
  }
  const pool = (rs: SeedResult[], by: 'rock' | 'province') => {
    const out: Record<string, Bin> = {};
    for (const r of rs) for (const [k, b] of Object.entries(r[by])) merge((out[k] ??= bin()), b);
    return out;
  };
  for (const by of ['rock', 'province'] as const) {
    lines.push(
      '',
      `## Per ${by}, all seeds, ${LABEL} (${before} in brackets: tall, low)`,
      '',
      ...head,
    );
    const pb = pool(B, by);
    const pa = pool(A, by);
    for (const [k, b] of Object.entries(pb).sort((x, y) => y[1].shore - x[1].shore)) {
      const a = pa[k];
      lines.push(row(`${k}${a ? ` (${pc(a.tall, a.ring)}, ${pc(a.low, a.ring)})` : ''}`, b));
    }
  }
  // Hard and soft rock (D-409, WP-2.81): erodibility under about 0.6 against the weak rocks.
  const HARDNESS: Record<string, string[]> = {
    hard: ['granite and gneiss', 'basalt', 'limestone'],
    medium: ['schist'],
    soft: ['sandstone', 'shale', 'volcanic ash', 'loess', 'glacial till'],
  };
  lines.push('', `## Hard and soft rock, per seed (${before} → ${LABEL}: tall, low)`, '');
  lines.push(
    '| seed | hard tall | hard low | soft tall | soft low | hard ÷ soft tall |',
    '| --- | --- | --- | --- | --- | --- |',
  );
  const group = (r: SeedResult | undefined, g: string) => {
    const b = bin();
    for (const k of HARDNESS[g]!) if (r?.rock[k]) merge(b, r.rock[k]);
    return b;
  };
  const ratio = (h: Bin, so: Bin) =>
    h.ring && so.ring && so.tall ? (h.tall / h.ring / (so.tall / so.ring)).toFixed(1) : '–';
  const pair = (a: Bin, b: Bin, k: 'tall' | 'low') => `${pc(a[k], a.ring)} → ${pc(b[k], b.ring)}`;
  const all = [...B.map((r) => r.seed), 'all'];
  for (const seed of all) {
    const pickA = seed === 'all' ? A : A.filter((r) => r.seed === seed);
    const pickB = seed === 'all' ? B : B.filter((r) => r.seed === seed);
    const sum = (rs: SeedResult[], g: string) => {
      const b = bin();
      for (const r of rs) merge(b, group(r, g));
      return b;
    };
    const [ha, sa, hb, sb] = [
      sum(pickA, 'hard'),
      sum(pickA, 'soft'),
      sum(pickB, 'hard'),
      sum(pickB, 'soft'),
    ];
    lines.push(
      `| ${seed} | ${pair(ha, hb, 'tall')} | ${pair(ha, hb, 'low')} | ${pair(sa, sb, 'tall')} | ${pair(sa, sb, 'low')} | ${ratio(ha, sa)} → ${ratio(hb, sb)} |`,
    );
  }
  // Plate margins and boundary uplift (D-415), where the run has them.
  for (const by of ['margin', 'uplift'] as const) {
    if (!B.some((r) => r[by])) continue;
    const keysOf = by === 'margin' ? MARGINS : UPLIFT_BINS.map(([k]) => k);
    lines.push(
      '',
      `## By ${by === 'margin' ? 'plate margin' : 'boundary uplift'}, ${LABEL}`,
      '',
      '| seed | class | coastal cells | share of coastal cells | cell median | cell p90 | ring samples | tall at 150 m | low bank at 150 m |',
      '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    );
    for (const seed of all) {
      const pick = seed === 'all' ? B : B.filter((r) => r.seed === seed);
      const total = pick.reduce((t, r) => t + r.all.cells, 0);
      for (const k of keysOf) {
        const b = bin();
        for (const r of pick) if (r[by]?.[k]) merge(b, r[by][k]);
        lines.push(
          `| ${seed} | ${k} | ${b.cells} | ${pc(b.cells, total)} | ${quantile(b.cellHeights, 0.5)} m | ${quantile(b.cellHeights, 0.9)} m | ${b.ring} | ${pc(b.tall, b.ring)} | ${pc(b.low, b.ring)} |`,
        );
      }
    }
  }
  writeFileSync(join(OUT, `coast-${before}-${LABEL}.md`), lines.join('\n') + '\n');
  console.log(lines.join('\n'));
});
