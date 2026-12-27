/**
 * The fine relief's measurement (WP-2.145): how rough the drawn ground is per kind of ground
 * without the band and with it, how steep its 3 m facets are, and what the band costs the detail
 * kernel; and the views that show each kind (`VIEWS=finerelief` of the render preview).
 *
 *   npx vitest run --config vitest.tools.config.ts tools/fineRelief.preview.ts
 *
 * **Roughness**: at windows of 192 m (a level-12 tile's 65² vertices, 3 m apart, before the
 * edits) over data tiles drawn evenly from the land biomes and the steepest ground, each
 * window's kind the band's heaviest at its center (`FINE_KINDS`): the RMS of the ground less its
 * low pass at 50 m (a Gaussian that halves a 50 m wave), and the slopes of the facets.
 *
 * Env: SEED (1983), TILES (data tiles per biome; 3), WINDOWS (per data tile; 40), PER_KIND (the
 * most windows of a kind; 60), COST=1 times the kernel instead (REPS builds per tile and setting,
 * 7; DISPATCH=9 runs each dispatch nine times, to see the kernel past a build's fixed share), WALK=1
 * also walks the reference body over every window, VIEWS_OUT=1 writes the views and their places
 * shaded from above, OUT (tools/out/wp2145).
 *
 * Output: OUT/roughness-<seed>.json and .md, OUT/views-<seed>.json, OUT/cost-<seed>-<DISPATCH>.md.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { daysPerYear, VERNAL_EQUINOX_DAY } from '../src/core/calendar';
import { cubeFaceUvToDirection, directionToCubeFace } from '../src/core/coords';
import { CubeGrid } from '../src/core/cubeGrid';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import { tileForDirection, tileKey, tileKeyString, TILE_TEXELS } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { Biome, BIOME_NAMES, LAND_BIOMES } from '../src/world/biomes';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { FINE_KINDS, fineReliefOf } from '../src/world/fineRelief';
import type { FineKind, FineRelief } from '../src/world/fineRelief';
import { TilePagePool, TileSamplePool } from '../src/world/gpu/tilePages';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { KinematicBody } from '../src/world/body/kinematicBody';
import { REFERENCE_TUNING, referenceSpec } from '../src/reference/controller';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { SLOT_BYTES } from '../src/render/common/terrain/cutGrid';
import { TileDetailKernel } from '../src/render/common/terrain/detailKernel';
import type { DetailOptions } from '../src/render/common/terrain/detailKernel';
import { renderDetailOctaves, surfaceSampler } from '../src/render/common/terrain/tileMesh';
import type { MeshOptions } from '../src/render/common/terrain/tileMesh';
import { testGpu } from '../tests/gpu/device';
import { encodePng } from './png';
import { previewWorld } from './previewWorld';

const env = process.env;
const SEGS = 64;
const EDGE = SEGS + 1;
const SPACING = 3;
/** The low pass's sigma (m): a wave of 50 m keeps half its height. */
const SIGMA = (50 * Math.sqrt(Math.log(2) / 2)) / Math.PI;

/** The data sample at the middle of a level-12 tile, by its and the data tile's coordinate. */
const row0 = (fine: number, coarse: number) => (fine - coarse * 64) * 4 + 2;

const quantile = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))]! : NaN;
};

/** The RMS of `h` (EDGE², SPACING m) less its low pass, over the window's inside. */
function roughness(h: Float64Array): number {
  const r = Math.ceil((3 * SIGMA) / SPACING);
  const w = Array.from({ length: 2 * r + 1 }, (_, i) =>
    Math.exp(-0.5 * (((i - r) * SPACING) / SIGMA) ** 2),
  );
  const sum = w.reduce((a, b) => a + b, 0);
  const row = new Float64Array(EDGE * EDGE);
  for (let j = 0; j < EDGE; j++)
    for (let i = r; i < EDGE - r; i++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += w[k + r]! * h[j * EDGE + i + k]!;
      row[j * EDGE + i] = s / sum;
    }
  let e = 0;
  let n = 0;
  for (let j = r; j < EDGE - r; j++)
    for (let i = r; i < EDGE - r; i++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += w[k + r]! * row[(j + k) * EDGE + i]!;
      e += (h[j * EDGE + i]! - s / sum) ** 2;
      n++;
    }
  return Math.sqrt(e / n);
}

/** The slopes (tangents) of the window's facets along both grid directions. */
function slopes(h: Float64Array, out: number[]): void {
  for (let j = 0; j < SEGS; j += 2)
    for (let i = 0; i < SEGS; i += 2) {
      const a = h[j * EDGE + i]!;
      out.push(Math.hypot(h[j * EDGE + i + 1]! - a, h[(j + 1) * EDGE + i]! - a) / SPACING);
    }
}

/** The shaded plans: a window of `cells` quads of SPACING m a side, `px` pixels. */
const SHADE = { cells: 80, px: 240 };

/** A window round `at` lit by a sun 9° up with its shadows, north up, 0..255. */
function shade(ground: (p: Vec3d) => number, at: Readonly<Vec3d>, R: number): Uint8Array {
  const north = new Vec3d(0, 1, 0).addScaled(at as Vec3d, -at.y).normalize();
  const east = north.clone().cross(at as Vec3d);
  const n = SHADE.cells + 1;
  const h = new Float64Array(n * n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++)
      h[j * n + i] = ground(
        (at as Vec3d)
          .clone()
          .addScaled(east, ((i - n / 2) * SPACING) / R)
          .addScaled(north, ((n / 2 - j) * SPACING) / R)
          .normalize(),
      );
  const read = (x: number, y: number) => {
    const i = Math.min(n - 2, Math.max(0, Math.floor(x)));
    const j = Math.min(n - 2, Math.max(0, Math.floor(y)));
    const [a, b] = [Math.min(1, Math.max(0, x - i)), Math.min(1, Math.max(0, y - j))];
    return (
      (h[j * n + i]! * (1 - a) + h[j * n + i + 1]! * a) * (1 - b) +
      (h[(j + 1) * n + i]! * (1 - a) + h[(j + 1) * n + i + 1]! * a) * b
    );
  };
  const tan = Math.tan((9 * Math.PI) / 180);
  // From the west, or from the east where the ground falls that way; exposed by its mean light.
  const side = h[(n >> 1) * n]! > h[(n >> 1) * n + n - 1]! ? -1 : 1;
  const out = new Uint8Array(SHADE.px * SHADE.px);
  const light = new Float64Array(out.length);
  const k = SHADE.cells / SHADE.px;
  let sum = 0;
  for (let q = 0; q < SHADE.px; q++)
    for (let c = 0; c < SHADE.px; c++) {
      const [x, y] = [c * k, q * k];
      const gx = (read(x + 0.5, y) - read(x - 0.5, y)) / SPACING;
      const gy = (read(x, y + 0.5) - read(x, y - 0.5)) / SPACING;
      let sun = Math.max(0, (side * gx + tan) / Math.hypot(1, gx, gy));
      const h0 = read(x, y);
      for (let m = 1; m < 40 && x - side * m > 0 && x - side * m < SHADE.cells; m++)
        if (read(x - side * m, y) > h0 + m * SPACING * tan + 0.05) sun = 0;
      light[q * SHADE.px + c] = sun;
      sum += sun;
    }
  const mean = Math.max(0.05, sum / light.length);
  for (let i = 0; i < out.length; i++) out[i] = Math.min(255, 40 + (95 * light[i]!) / mean);
  return out;
}

/**
 * A walk of the reference body (its climb 50° over 0.6 m) straight ahead for 80 m from `c` at a
 * heading: whether a slope stopped it, the steepest climb along it, and its falls.
 */
function walked(
  t: TileKey,
  ground: (x: number, y: number, d: Vec3d) => number,
  c: Readonly<Vec3d>,
  heading: number,
  R: number,
): { blocked: boolean; steepest: number; fell: number } {
  const f = 2 ** 12;
  const height = (p: Readonly<Vec3d>) => {
    const uv = directionToCubeFace(p as Vec3d);
    return Math.max(
      0,
      ground((uv.u * f - t.x) * TILE_TEXELS, (uv.v * f - t.y) * TILE_TEXELS, p as Vec3d),
    );
  };
  const body = new KinematicBody(R, { height }, referenceSpec(REFERENCE_TUNING));
  body.place(c);
  const move = new Vec3d();
  let steepest = 0;
  let fell = 0;
  let last = body.height;
  for (let k = 0; k < 320; k++) {
    const north = new Vec3d(0, 1, 0).addScaled(body.spot, -body.spot.y).normalize();
    const east = north.clone().cross(body.spot);
    move
      .set(0, 0, 0)
      .addScaled(north, 0.25 * Math.cos(heading))
      .addScaled(east, 0.25 * Math.sin(heading));
    const step = body.step(move, 0.1);
    if (step.blocked) return { blocked: true, steepest, fell };
    if (step.landed) fell++;
    steepest = Math.max(steepest, Math.abs(body.height - last) / 0.25);
    last = body.height;
  }
  return { blocked: false, steepest, fell };
}

interface Row {
  windows: number;
  before: number[];
  after: number[];
  slopeBefore: number[];
  slopeAfter: number[];
  band: number[];
  /** The band (m) at the points where the kind is all but alone. */
  own: number[];
  /** WALK=1's counts: walks, those stopped, and those over ordinary ground. */
  walks: number;
  blockedBefore: number;
  blockedAfter: number;
  ordinary: number;
  stopped: number;
  falls: number;
}

it('measures the fine relief', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const out = env.OUT ?? join(import.meta.dirname, 'out', 'wp2145');
  mkdirSync(out, { recursive: true });
  const seed = env.SEED ?? '1983';
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const R = params.radius;
  const { world, global } = await previewWorld(
    gpu,
    params,
    COARSE_RESOLUTION,
    DEFAULT_GLOBAL_RESOLUTION,
    built.graph,
  );
  const n = global.n;
  const biome = global.finish.biome;
  const synth = new TileSynthesizer(global.grid, {
    seed: params.seed,
    reliefScale: params.reliefScale,
    radius: R,
    biome,
    lakeDepth: global.finish.drainage.lakeDepth,
    height: global.height,
    forest: global.finish.forest,
    treeline: global.finish.treeline,
    windEast: world.maps.windEast,
    windNorth: world.maps.windNorth,
    lithology: global.finish.lithology!,
    geology: global.geology,
    province: global.finish.province!,
    basinCell: global.finish.drainage.basinCell,
    basinLevel: global.finish.drainage.basinLevel,
    index: new RiverIndex(global.finish.rivers, {
      height: global.height,
      radius: R,
      lakeDepth: global.finish.drainage.lakeDepth,
      channels: global.finish.channels,
    }),
    settlements: tileSettlements(built.graph.settlements),
  });
  const fine = fineReliefOf({
    seed: params.seed,
    radius: R,
    geology: global.geology,
    maps: world.maps,
    mapsN: world.info.resolution,
    settlements: built.graph.settlements,
  });
  const plain: MeshOptions = {
    radius: R,
    reliefScale: params.reliefScale,
    mode: 'biome',
    detail: new Noise3(rng(params.seed, 'render-detail')),
  };
  const banded: MeshOptions = { ...plain, fineRelief: fine };

  // The data tiles: TILES per land biome, and as many again on each biome's steepest ground.
  const grid = new CubeGrid(n);
  const pick = rng(params.seed, 'fine-relief-preview');
  const perBiome = Number(env.TILES ?? 3);
  const cells = new Map<number, number[]>();
  for (let c = 0; c < biome.length; c++)
    if (global.height[c]! > 5) {
      const l = cells.get(biome[c]!);
      if (l) l.push(c);
      else cells.set(biome[c]!, [c]);
    }
  const keys = new Map<string, TileKey>();
  const steepAt = (c: number) => {
    const h = global.height;
    const i = c % n;
    const j = Math.floor(c / n) % n;
    if (i === 0 || j === 0 || i === n - 1 || j === n - 1) return 0;
    return Math.hypot(h[c + 1]! - h[c - 1]!, h[c + n]! - h[c - n]!);
  };
  const d = new Vec3d();
  for (const b of LAND_BIOMES) {
    const l = cells.get(b) ?? [];
    const chosen: number[] = [];
    for (let k = 0; k < perBiome && l.length > 0; k++) chosen.push(l[pick.int(l.length)]!);
    let steep: number[] = [];
    for (let k = 0; k < 400 && l.length > 0; k++) steep.push(l[pick.int(l.length)]!);
    steep = steep.sort((a, c) => steepAt(c) - steepAt(a)).slice(0, perBiome);
    for (const c of [...chosen, ...steep]) {
      grid.center(c, d);
      const k = tileForDirection(d, 6);
      keys.set(tileKeyString(k), k);
    }
  }
  const tiles: TileData[] = [];
  const list = [...keys.values()];
  for (let k = 0; k < list.length; k += 8)
    for (const r of await synth.synthesize(
      list.slice(k, k + 8).map((key) => ({ key, page: null, cpu: true })),
      null,
    ))
      tiles.push(r.data!);
  console.log(`seed ${seed}: ${tiles.length} data tiles`);
  if (env.COST === '1') {
    await cost(gpu, synth, tiles, fine, plain, global.geology, out, seed);
    return;
  }

  const rows = new Map<FineKind, Row>();
  const most = Number(env.PER_KIND ?? 60);
  interface Found {
    kind: FineKind;
    score: number;
    dir: Vec3d;
    biome: number;
    data: TileData;
  }
  const found: Found[] = [];
  const rowOf = (kind: FineKind): Row => {
    let row = rows.get(kind);
    if (!row)
      rows.set(
        kind,
        (row = {
          windows: 0,
          before: [],
          after: [],
          slopeBefore: [],
          slopeAfter: [],
          band: [],
          own: [],
          walks: 0,
          blockedBefore: 0,
          blockedAfter: 0,
          ordinary: 0,
          stopped: 0,
          falls: 0,
        }),
      );
    return row;
  };
  const hb = new Float64Array(EDGE * EDGE);
  const ha = new Float64Array(EDGE * EDGE);
  for (const data of tiles) {
    const m = 1 << 6;
    for (let w = 0; w < Number(env.WINDOWS ?? 40); w++) {
      const t = tileKey(
        data.key.face,
        12,
        data.key.x * m + pick.int(m),
        data.key.y * m + pick.int(m),
      );
      const at = (i: number, j: number) =>
        cubeFaceUvToDirection(t.face, (t.x + i / SEGS) / 4096, (t.y + j / SEGS) / 4096, d);
      const s0 = surfaceSampler(t, 12, data, plain);
      const s1 = surfaceSampler(t, 12, data, banded);
      const step = TILE_TEXELS / SEGS;
      // The kind over the window: its weights at 5 × 5 points, the heaviest.
      const sum = new Float64Array(FINE_KINDS.length);
      const dry = s0(TILE_TEXELS / 2, TILE_TEXELS / 2, at(32, 32)) > 2;
      if (!dry) continue;
      for (let k = 0; k < 25; k++) {
        const i = 8 + 12 * (k % 5);
        const j = 8 + 12 * Math.floor(k / 5);
        const at1 = s1.fine!(i * step, j * step, at(i, j));
        const kinds = s1.kinds!;
        for (let q = 0; q < sum.length; q++) {
          sum[q]! += kinds[q]! / 25;
          // A kind's own ground; for the calm ground, next to nothing of any other.
          if (kinds[q]! > (FINE_KINDS[q] === 'calm' ? 0.95 : 0.8))
            rowOf(FINE_KINDS[q]!).own.push(Math.abs(at1.h));
        }
      }
      let best = 0;
      for (let q = 1; q < sum.length; q++) if (sum[q]! > sum[best]!) best = q;
      const kind = FINE_KINDS[best]!;
      const row = rowOf(kind);
      const c = at(32, 32).clone();
      const m0 = data.material[(row0(t.y, data.key.y) + 2) * 261 + row0(t.x, data.key.x) + 2]!;
      // To be seen: open ground, and rock on land rather than on the ice sheet.
      // Its ground ahead inside the data tile.
      const inside = [t.x - data.key.x * m, t.y - data.key.y * m].every((q) => q > 1 && q < 62);
      const open = inside && m0 >>> 24 < 90 && ((m0 & 255) !== Biome.IceSheet || kind === 'sand');
      if (open && (sum[best]! > 0.45 || kind === 'soil'))
        found.push({
          kind,
          score: sum[best]!,
          dir: c,
          biome: m0 & 255,
          data,
        });
      if (row.windows >= most) continue;
      row.windows++;
      let peak = 0;
      for (let j = 0; j < EDGE; j++)
        for (let i = 0; i < EDGE; i++) {
          at(i, j);
          hb[j * EDGE + i] = Math.max(0, s0(i * step, j * step, d));
          ha[j * EDGE + i] = Math.max(0, s1(i * step, j * step, d));
          peak = Math.max(peak, Math.abs(ha[j * EDGE + i]! - hb[j * EDGE + i]!));
        }
      row.before.push(roughness(hb));
      row.after.push(roughness(ha));
      row.band.push(peak);
      slopes(hb, row.slopeBefore);
      slopes(ha, row.slopeAfter);
      // Eight straight walks of 80 m from the window's center, on both grounds.
      if (env.WALK === '1')
        for (let k = 0; k < 8; k++) {
          const a = walked(t, s0, c, (k * Math.PI) / 4, R);
          const b = walked(t, s1, c, (k * Math.PI) / 4, R);
          row.walks++;
          // An ordinary slope: walked to its end without the band, and nowhere over 35° along it.
          if (!a.blocked && a.steepest < Math.tan((35 * Math.PI) / 180)) {
            row.ordinary++;
            if (b.blocked) row.stopped++;
          }
          if (a.blocked) row.blockedBefore++;
          if (b.blocked) row.blockedAfter++;
          if (b.fell > a.fell) row.falls++;
        }
    }
  }
  const rms = (xs: number[]) =>
    Math.sqrt(xs.reduce((s, x) => s + x * x, 0) / Math.max(1, xs.length));
  const deg = (t: number) => (Math.atan(t) * 180) / Math.PI;
  const share = (xs: number[], a: number) =>
    (100 * xs.filter((x) => deg(x) > a).length) / Math.max(1, xs.length);
  const lines = [
    `| Kind (seed ${seed}) | Windows | Roughness before (m) | after (m) | Largest move in a window (m, p95) | The kind's own ground: points, band RMS / p99 (m) | Slope p50 before / after (°) | p95 before / after (°) | over 45° before / after (%) |`,
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  const json: Record<string, unknown> = {};
  for (const kind of FINE_KINDS) {
    const r = rows.get(kind);
    if (!r) continue;
    const v = {
      windows: r.windows,
      before: rms(r.before),
      after: rms(r.after),
      move: quantile(r.band, 0.95),
      ownPoints: r.own.length,
      ownRms: rms(r.own),
      ownP99: quantile(r.own, 0.99),
      p50: [deg(quantile(r.slopeBefore, 0.5)), deg(quantile(r.slopeAfter, 0.5))],
      p95: [deg(quantile(r.slopeBefore, 0.95)), deg(quantile(r.slopeAfter, 0.95))],
      over45: [share(r.slopeBefore, 45), share(r.slopeAfter, 45)],
    };
    json[kind] = v;
    lines.push(
      `| ${kind} | ${v.windows} | ${v.before.toFixed(3)} | ${v.after.toFixed(3)} | ${v.move.toFixed(2)} | ${v.ownPoints}: ${v.ownRms.toFixed(3)} / ${v.ownP99.toFixed(3)} | ` +
        `${v.p50.map((x) => x.toFixed(1)).join(' / ')} | ${v.p95.map((x) => x.toFixed(1)).join(' / ')} | ${v.over45.map((x) => x.toFixed(1)).join(' / ')} |`,
    );
  }
  if (env.WALK === '1') {
    const walks = [
      `| Kind (seed ${seed}) | Walks | Stopped before / after | On ordinary slopes (≤ 35°) | of them stopped | With more falls |`,
      '| --- | --- | --- | --- | --- | --- |',
      ...FINE_KINDS.flatMap((kind) => {
        const w = rows.get(kind);
        return w
          ? `| ${kind} | ${w.walks} | ${w.blockedBefore} / ${w.blockedAfter} | ${w.ordinary} | ${w.stopped} | ${w.falls} |`
          : [];
      }),
    ];
    writeFileSync(join(out, `walks-${seed}.md`), walks.join('\n') + '\n');
    console.log(walks.join('\n'));
  }
  writeFileSync(join(out, `roughness-${seed}.md`), lines.join('\n') + '\n');
  writeFileSync(join(out, `roughness-${seed}.json`), JSON.stringify(json, null, 1));
  console.log(lines.join('\n'));

  const viewsFile = join(out, `views-${seed}.json`);
  if (env.VIEWS_OUT === '1' && !existsSync(viewsFile)) {
    const shots: unknown[] = [];
    const chosenOf = new Map<FineKind, Found[]>();
    /** The ground (m) at a direction near `x`, from its data tile (level edges beyond it clamp). */
    const groundAt = (x: Found, p: Vec3d, opts: MeshOptions) => {
      const t = tileForDirection(p, 12);
      const uv = directionToCubeFace(p);
      const at = (c: number, o: number) => (c * 4096 - o) * TILE_TEXELS;
      return Math.max(0, surfaceSampler(t, 12, x.data, opts)(at(uv.u, t.x), at(uv.v, t.y), p));
    };
    // The snow-free season of a hemisphere, in days from the epoch (valleyViews.preview.ts).
    const year = daysPerYear(params);
    const epochDay = (226 / 365) * year + (world.info.mainContinent[1] >= 0 ? 0 : year / 2);
    const summer = (north: boolean) =>
      Math.floor(
        (((VERNAL_EQUINOX_DAY + (north ? 0.35 : 0.85) * year - epochDay) % year) + year) % year,
      );
    /**
     * The heading whose ground opens like a gentle walk (along the contour on a slope), rather
     * north or south so a low sun lights it from the side, the side the slope faces; and one eye
     * for both frames: 2.2 m over the higher of the two grounds.
     */
    const poseOf = (x: Found) => {
      const north = new Vec3d(0, 1, 0).addScaled(x.dir, -x.dir.y).normalize();
      const east = north.clone().cross(x.dir);
      const eye = Math.max(groundAt(x, x.dir, plain), groundAt(x, x.dir, banded)) + 2.2;
      const rise = (heading: number, m: number) => {
        const p = x.dir
          .clone()
          .addScaled(north, (Math.cos(heading) * m) / R)
          .addScaled(east, (Math.sin(heading) * m) / R)
          .normalize();
        // By the ground without the band, so the band has no say in which places are shown.
        return Math.atan2(groundAt(x, p, plain) - eye, m);
      };
      let pose = { heading: 0, pitch: 0, miss: Infinity };
      for (let q = 0; q < 24; q++) {
        const heading = (q / 24) * 2 * Math.PI;
        let miss = 1.2 * Math.abs(Math.sin(heading));
        for (const m of [6, 10, 16, 25, 40, 60, 90, 130]) {
          const off = rise(heading, m) + 2.2 / m + 0.02;
          // Ground that rises into the view hides the rest.
          miss += off > 0 ? 2 * off : -off;
        }
        if (miss < pose.miss) pose = { heading, pitch: rise(heading, 45) - 0.06, miss };
      }
      return { ...pose, eye, morning: rise(Math.PI / 2, 40) < rise(-Math.PI / 2, 40) };
    };
    for (const kind of FINE_KINDS) {
      const poses = found
        .filter((x) => x.kind === kind)
        .sort((a, b) => b.score - a.score)
        .slice(0, 60)
        .map((x) => ({ x, pose: poseOf(x) }))
        .sort((a, b) => a.pose.miss - b.pose.miss);
      // The easiest of each biome first.
      const seen = new Set<number>();
      const first = poses.filter(({ x }) => !seen.has(x.biome) && seen.add(x.biome));
      const chosen = [...first, ...poses.filter((c) => !first.includes(c))].slice(0, 4);
      chosenOf.set(
        kind,
        chosen.map((c) => c.x),
      );
      for (const [k, { x, pose }] of chosen.entries())
        shots.push({
          id: `${kind.replace(/ /g, '-')}-${k}`,
          biome: BIOME_NAMES[x.biome] ?? String(x.biome),
          score: Number(x.score.toFixed(3)),
          day: summer(x.dir.y >= 0),
          morning: pose.morning,
          pose: {
            lat: Math.asin(x.dir.y),
            lon: Math.atan2(x.dir.x, x.dir.z),
            heading: pose.heading,
            pitch: pose.pitch,
            altitude: pose.eye,
            fov: (60 * Math.PI) / 180,
          },
        });
    }
    // Each kind's places from above under a sun 9° up, without the band and with it.
    const rows = FINE_KINDS.map((kind) => chosenOf.get(kind) ?? []).filter((l) => l.length > 0);
    const cell = SHADE.px + 6;
    const width = 6 * cell;
    const height = rows.length * cell;
    const rgb = new Uint8Array(width * height * 3).fill(255);
    for (const [j, l] of rows.entries())
      for (const [i, x] of l.slice(0, 3).entries())
        for (const [k, o] of [plain, banded].entries()) {
          const img = shade((p) => groundAt(x, p, o), x.dir, R);
          const x0 = (i * 2 + k) * cell + (k ? 0 : 3);
          for (let q = 0; q < SHADE.px; q++)
            for (let c = 0; c < SHADE.px; c++)
              rgb.fill(
                img[q * SHADE.px + c]!,
                ((j * cell + q) * width + x0 + c) * 3,
                ((j * cell + q) * width + x0 + c) * 3 + 3,
              );
        }
    writeFileSync(join(out, `shade-${seed}.png`), encodePng(width, height, rgb));
    console.log(`shade-${seed}.png: ${rows.map((l) => l[0]!.kind).join(', ')} from the top`);
    writeFileSync(viewsFile, JSON.stringify({ seed, shots }, null, 1));
    console.log(`views: ${shots.length} in ${viewsFile}`);
  }
}, 3_600_000);

/** Times the kernel's builds of level 9 to 12 tiles without the band and with it, in turns. */
async function cost(
  gpu: NonNullable<Awaited<ReturnType<typeof testGpu>>>,
  synth: TileSynthesizer,
  tiles: TileData[],
  fine: FineRelief,
  plain: MeshOptions,
  geology: DetailOptions['geology'],
  out: string,
  seed: string,
): Promise<void> {
  const reps = Number(env.REPS ?? 7);
  const some = tiles
    .filter((_, i) => i % Math.max(1, Math.floor(tiles.length / 16)) === 0)
    .slice(0, 16);
  const samples = new TileSamplePool(gpu, some.length);
  const pages = new TilePagePool(gpu, 1, plain.radius);
  await synth.synthesize(
    some.map((t, k) => ({ key: t.key, page: null, cpu: false, samples: k })),
    null,
    samples,
  );
  const base: DetailOptions = {
    radius: plain.radius,
    reliefScale: plain.reliefScale,
    detail: plain.detail,
    octaves: (level) => renderDetailOctaves(level, plain.radius).length,
    geology,
  };
  const target = gpu.storage(SLOT_BYTES, 'fineRelief.cost');
  const kernels = [
    new TileDetailKernel(gpu, samples, pages, base),
    new TileDetailKernel(gpu, samples, pages, { ...base, fineRelief: fine }),
  ];
  // DISPATCH=n runs every dispatch n times over, so the kernel outweighs a build's fixed share
  // (the job's upload, the submission, the summary's way back), which hides its cost.
  const times0 = Number(env.DISPATCH ?? 1);
  const encoder = gpu.device.createCommandEncoder.bind(gpu.device);
  gpu.device.createCommandEncoder = (d) => {
    const e = encoder(d);
    const begin = e.beginComputePass.bind(e);
    e.beginComputePass = (o) => {
      const pass = begin(o);
      const go = pass.dispatchWorkgroups.bind(pass);
      pass.dispatchWorkgroups = (x, y, z) => {
        for (let k = 0; k < times0; k++) go(x, y, z);
      };
      return pass;
    };
    return e;
  };
  const lines = [
    `| Level (seed ${seed}, ${times0} dispatches a build) | Tiles | Without the band (ms) | With it (ms) | Ratio |`,
    '| --- | --- | --- | --- | --- |',
  ];
  for (const level of [9, 10, 11, 12]) {
    const sums = [0, 0];
    for (const [k, data] of some.entries()) {
      const m = 1 << (level - 6);
      const t = tileKey(data.key.face, level, data.key.x * m + (m >> 1), data.key.y * m + (m >> 1));
      const times: number[][] = [[], []];
      for (let r = 0; r <= reps; r++)
        for (const s of r % 2 ? [1, 0] : [0, 1]) {
          const t0 = performance.now();
          await kernels[s]!.build(
            t,
            { dataKey: data.key, dataSlot: k, parentPage: null, data },
            target,
            0,
          );
          if (r > 0) times[s]!.push(performance.now() - t0);
        }
      for (const s of [0, 1]) sums[s]! += quantile(times[s]!, 0.5);
    }
    lines.push(
      `| ${level} | ${some.length} | ${(sums[0]! / some.length).toFixed(2)} | ${(sums[1]! / some.length).toFixed(2)} | ×${(sums[1]! / sums[0]!).toFixed(3)} |`,
    );
  }
  writeFileSync(join(out, `cost-${seed}-${times0}.md`), lines.join('\n') + '\n');
  console.log(lines.join('\n'));
  for (const k of kernels) k.dispose();
  target.destroy();
}
