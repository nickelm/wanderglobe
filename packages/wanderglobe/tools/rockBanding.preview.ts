/**
 * The banded share of mountain land (the WP-2.74 follow-up, D-446, D-447): on the CPU's tile
 * meshes (the detail kernel's twin) at mountain spots, the share of the ground where bare rock
 * shows strong bands, for the paint as WP-2.74 handed it over and as it is now.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/rockBanding.preview.ts
 *
 * Env: SEEDS (1983,4,9), GRES (512), LEVEL (10: about 12 m between vertices), SPOTS (24 per
 * seed), RELIEF (900: the least relief, m, over the window of 5 global cells each way round a
 * spot's cell), STRONG (0.12: the least contrast in value along s within ±15 m that counts as
 * strong banding), OUT (tools/out/wp274b; `banding.md`, appended).
 *
 * Per vertex of land (the skirts left out): the steepness from the mesh's slope; bare rock by
 * the paint's rule (the slope over a threshold that vegetation raises, softened over 0.05 of
 * tan, the detail noise left out); a CPU value noise of 256 m stands in for the detail noise in
 * the new rule's patches and faces. The bands' contrast: the luminance of the paint's band color
 * at the vertex's depth and every meter within ±15 m along s (crossing contacts), (max − min)
 * over the mean, before the regional blend and weathering. A vertex shows strong banding where
 * the rock covers over half of it and the contrast passes STRONG; the share counts all mountain
 * land vertices. Before: WP-2.74 as handed over (P-040's shades × 1.5 saturation + 0.06, three
 * shades 1.8 times apart, a package one of them by hash, beds ±9% with a foot at 0.8, bands on
 * all bare rock). After: `ROCK_PAINT`, `ROCK_FACE` and `bandFactorCpu` as the shader has them.
 * The snow is left out on both sides (it hides bands alike; the new paint fades them near it).
 */
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import { cubeFaceUvToDirection } from '../src/core/coords';
import type { CubeFace } from '../src/core/coords';
import { parentTile, tileForDirection, tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { LAPSE_RATE, earthElevation } from '../src/world/climate';
import { bedSlopeTable } from '../src/world/geology/layeredRock';
import { BASEMENT } from '../src/world/geology/record';
import type { GeologyRecord } from '../src/world/geology/record';
import { decodeStrata, TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { ClimateTexture } from '../src/render/common/climateTexture';
import { latticeHash } from '../src/render/common/latticeHash';
import { buildTileMesh, dataTileFor } from '../src/render/common/terrain/tileMesh';
import { TILE_SEGMENTS } from '../src/render/common/terrain/quadtree';
import {
  bandFactorCpu,
  columnColors,
  ROCK_PAINT,
  rockShades,
  striking,
} from '../src/render/world/terrain/rockPaint';
import type { PaletteTuning } from '../src/render/world/terrain/rockPaint';
import { ROCK_FACE } from '../src/render/world/terrain/landShading';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';

const V = TILE_SEGMENTS + 1;
/** WP-2.74's palette as handed over (D-435 before the follow-up). */
const LEGACY: PaletteTuning = { saturation: 1.5, chroma: 0.06, lightness: 0.84, contrast: 1.8 };

const lum = (c: readonly number[]) => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** The shader's kilometer value noise (rockPaint.ts, `valueNoise`) on the CPU. */
function valueNoise(p: Vec3d, cell: number, offset: number): number {
  const qx = p.x / cell + offset;
  const qy = p.y / cell + offset;
  const qz = p.z / cell + offset;
  const ix = Math.floor(qx);
  const iy = Math.floor(qy);
  const iz = Math.floor(qz);
  const s = (f: number) => f * f * (3 - 2 * f);
  const ux = s(qx - ix);
  const uy = s(qy - iy);
  const uz = s(qz - iz);
  const at = (dx: number, dy: number, dz: number) => latticeHash(ix + dx, iy + dy, iz + dz);
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const x0 = lerp(lerp(at(0, 0, 0), at(1, 0, 0), ux), lerp(at(0, 1, 0), at(1, 1, 0), ux), uy);
  const x1 = lerp(lerp(at(0, 0, 1), at(1, 0, 1), ux), lerp(at(0, 1, 1), at(1, 1, 1), ux), uy);
  return lerp(x0, x1, uz) * 2 - 1;
}

/** A column's units for the CPU: top depth, thickness (basement 1e9), bed, rock, tint. */
function unitsOf(r: GeologyRecord, column: number) {
  const start = r.columnStart[column]!;
  const len = Math.min(r.columnLength[column]!, 16);
  const out: { u: number; top: number; thick: number; bed: number; rock: number; tint: number }[] =
    [];
  let z = 0;
  for (let q = 0; q < len; q++) {
    const u = start + q;
    const t = r.unitThickness[u]!;
    const basement = t >= BASEMENT || q === len - 1;
    out.push({
      u,
      top: z,
      thick: basement ? 1e9 : t,
      bed: Math.max(0.5, r.unitBed[u]!),
      rock: r.unitRock[u]!,
      tint: r.unitTint[u]! & 3,
    });
    z += basement ? 0 : t;
  }
  return out;
}

it('measures the banded share of mountain land', async () => {
  const env = process.env;
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const out = env.OUT ?? join(import.meta.dirname, 'out', 'wp274b');
  mkdirSync(out, { recursive: true });
  const seeds = (env.SEEDS ?? '1983,4,9').split(',');
  const gres = Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
  const level = Number(env.LEVEL ?? 10);
  const spots = Number(env.SPOTS ?? 24);
  const minRelief = Number(env.RELIEF ?? 900);
  const strong = Number(env.STRONG ?? 0.12);
  const lines: string[] = [
    `\n## ${new Date().toISOString().slice(0, 16)}: level ${level}, ${spots} spots per seed, relief over ${minRelief} m, strong at ${strong}\n`,
    '| seed | vertices | bare rock (before → after) | faces (after) | strong bands, share of mountain land (before → after) | of bare rock (before → after) | median contrast on bare rock (before → after) | visible bands (half the contrast), share of mountain land (before → after) |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const name of seeds) {
    const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: name });
    const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
    const R = params.radius;
    const { world, global } = await previewWorld(gpu, params, COARSE_RESOLUTION, gres, built.graph);
    const record = global.geology!;
    const climate = new ClimateTexture();
    climate.setWorld(world);
    const index = new RiverIndex(global.finish.rivers, {
      height: global.height,
      radius: R,
      lakeDepth: global.finish.drainage.lakeDepth,
      channels: global.finish.channels,
    });
    const synth = new TileSynthesizer(global.grid, {
      seed: params.seed,
      reliefScale: params.reliefScale,
      radius: R,
      biome: global.finish.biome,
      lakeDepth: global.finish.drainage.lakeDepth,
      height: global.height,
      forest: global.finish.forest,
      treeline: global.finish.treeline,
      // The prevailing wind of the climate stage, for the tree line's lee shelter (WP-2.108, D-559).
      windEast: world.maps.windEast,
      windNorth: world.maps.windNorth,
      valleyFloor: global.finish.display.valleyFloor,
      lithology: global.finish.lithology,
      geology: record,
      province: global.finish.province,
      basinCell: global.finish.drainage.basinCell,
      basinLevel: global.finish.drainage.basinLevel,
      index,
      settlements: tileSettlements(built.graph.settlements),
    });
    const detail = new Noise3(rng(params.seed, 'render-detail'));
    const bed = { table: bedSlopeTable(record), radius: R };
    const dataCache = new Map<string, TileData>();
    const dataOf = async (k: TileKey) => {
      const key = tileKeyString(k);
      let d = dataCache.get(key);
      if (!d) {
        d = (await synth.generate([k]))[0]!;
        dataCache.set(key, d);
      }
      return d;
    };
    // Mountain cells: relief over the window, land.
    const n = global.n;
    const h = global.height;
    const win = 5;
    const cells: number[] = [];
    for (let f = 0; f < 6; f++)
      for (let j = win; j < n - win; j += 3)
        for (let i = win; i < n - win; i += 3) {
          const c = (f * n + j) * n + i;
          if (h[c]! < 200) continue;
          let lo = Infinity;
          let hi = -Infinity;
          for (let dj = -win; dj <= win; dj += 2)
            for (let di = -win; di <= win; di += 2) {
              const k = (f * n + j + dj) * n + i + di;
              lo = Math.min(lo, h[k]!);
              hi = Math.max(hi, h[k]!);
            }
          if (hi - lo >= minRelief) cells.push(c);
        }
    const pick = rng(params.seed, 'tool-rock-banding');
    const chosen: number[] = [];
    for (let q = 0; q < spots && cells.length; q++)
      chosen.push(cells.splice(pick.int(cells.length), 1)[0]!);
    // The colors: units' after (pulled to the column's mean) and before (legacy shades).
    const { columnMean, unitColor } = columnColors(record);
    const legacy = new Map<number, ReturnType<typeof rockShades>>();
    const legacyOf = (rock: number, tint: number) => {
      const k = rock * 4 + tint;
      let s = legacy.get(k);
      if (!s) legacy.set(k, (s = rockShades(rock, tint, LEGACY)));
      return s;
    };
    const ratiosOf = (rock: number, tint: number) => {
      const s = rockShades(rock, tint);
      return s.shades.map((sh) => sh.map((v, c) => v / Math.max(s.mean[c]!, 1e-4)));
    };
    let total = 0;
    let rockB = 0;
    let rockA = 0;
    let faceA = 0;
    let strongB = 0;
    let strongA = 0;
    let faintB = 0;
    let faintA = 0;
    const contrastB: number[] = [];
    const contrastA: number[] = [];
    const p = new Vec3d();
    const dir = new Vec3d();
    const clim = new Float32Array(4);
    for (const c of chosen) {
      const f = Math.floor(c / (n * n));
      const rr = c - f * n * n;
      const j = Math.floor(rr / n);
      cubeFaceUvToDirection(f as CubeFace, (rr - j * n + 0.5) / n, (j + 0.5) / n, dir);
      const t = tileForDirection(dir, level);
      const data = await dataOf(dataTileFor(t));
      const par = parentTile(t);
      const parentData = par ? await dataOf(dataTileFor(par)) : null;
      const m = buildTileMesh(
        t,
        { data, parentData },
        {
          radius: R,
          reliefScale: params.reliefScale,
          mode: 'biome',
          detail,
          lakeShore: true,
          bedSlopes: bed,
        },
      );
      for (let v = 0; v < V * V; v++) {
        const height = m.height[v]!;
        if (height <= 0 || m.water[v]! > 0) continue;
        total++;
        const sx = m.slope[3 * v]!;
        const sy = m.slope[3 * v + 1]!;
        const sz = m.slope[3 * v + 2]!;
        const steep = Math.hypot(sx, sy, sz);
        p.set(
          m.origin.x + m.base[3 * v]! + m.up[3 * v]! * height,
          m.origin.y + m.base[3 * v + 1]! + m.up[3 * v + 1]! * height,
          m.origin.z + m.base[3 * v + 2]! + m.up[3 * v + 2]! * height,
        );
        dir.copy(p).normalize();
        climate.sampleAt(dir, clim);
        const moisture = clim[2]!;
        const annual = clim[0]! - earthElevation(height, clim[3]!, params.reliefScale) * LAPSE_RATE;
        const vegetated = smooth(0.3, 0.55, moisture) * smooth(3, 10, annual);
        const noise = valueNoise(p, 256, 0.37) * 0.6;
        // Bare rock before (as WP-2.74) and after (the soil's lift and the patches, D-447).
        const th = 0.52 + vegetated * 0.45;
        const rb = smooth(th - 0.05, th + 0.05, steep);
        const grow =
          smooth(ROCK_FACE.grow.moisture[0], ROCK_FACE.grow.moisture[1], moisture) *
          smooth(ROCK_FACE.grow.mean[0], ROCK_FACE.grow.mean[1], annual);
        const arid = smooth(0.3, 0.8, m.landform[3 * v]!);
        const face = smooth(
          ROCK_FACE.steep[0],
          ROCK_FACE.steep[1],
          steep + noise * ROCK_FACE.noise + arid * ROCK_FACE.arid,
        );
        const ta = th + grow * ROCK_FACE.soilLift;
        const patches =
          grow *
          (1 - face) *
          smooth(ROCK_FACE.patchNoise[0], ROCK_FACE.patchNoise[1], noise) *
          ROCK_FACE.patches;
        const ra = smooth(ta - 0.05, ta + 0.05, steep) * (1 - patches);
        rockB += rb;
        rockA += ra;
        faceA += ra * face;
        const st = decodeStrata(m.strata[v]!);
        if (st.domain < 0 || st.domain >= record.domainCount) continue;
        const column = record.domainColumn[st.domain]!;
        const units = unitsOf(record, column);
        const z0 = -st.s;
        // Dry land (D-446): the bands less faded, the units less pulled to the column's mean.
        const dry = smooth(0.35, 0.8, m.landform[3 * v]!) * ROCK_PAINT.arid.share;
        const lateral = Math.max(
          smooth(
            ROCK_PAINT.lateral.from,
            ROCK_PAINT.lateral.to,
            valueNoise(p, ROCK_PAINT.lateral.cell, 0) * 0.7 + noise * 0.3,
          ),
          ROCK_PAINT.lateral.floor,
          dry * ROCK_PAINT.arid.lateral,
        );
        const amp =
          face * lateral * (1 + (ROCK_PAINT.humid.bands - 1) * smooth(0.35, 0.8, moisture));
        const before: number[] = [];
        const after: number[] = [];
        for (let dz = -15; dz <= 15; dz++) {
          const z = z0 + dz;
          let q = 0;
          while (q < units.length - 1 && z >= units[q]!.top + units[q]!.thick) q++;
          const u = units[q]!;
          const within = Math.max(z - u.top, 0);
          // Before: a package one of the three legacy shades by hash, the bed ± and foot.
          const L = legacyOf(u.rock, u.tint);
          const pk = Math.min(45, Math.max(12, u.bed * 5));
          const hp = latticeHash(Math.floor(within / pk), u.u, 11);
          const pkShade = hp < 0.45 ? L.shades[0]! : hp < 0.75 ? L.shades[2]! : L.shades[1]!;
          const hb = latticeHash(Math.floor(within / u.bed), u.u, 29);
          const fr = within / u.bed - Math.floor(within / u.bed);
          const foot = smooth(1 - 0.18, 1 - 0.09, fr);
          const bedShade = (1 + (hb * 2 - 1) * 0.09) * (1 + (0.8 - 1) * foot);
          before.push(lum(pkShade) * bedShade);
          // After: the unit's color, its bands by the face, regolith off the faces.
          const factor = bandFactorCpu(
            within,
            u.bed,
            u.u,
            striking(u.rock, u.tint),
            ratiosOf(u.rock, u.tint),
            amp,
          );
          const keep = 1 - ROCK_PAINT.regolith + ROCK_PAINT.regolith * face;
          const col = [0, 1, 2].map((ch) => {
            const mean = columnMean[column * 3 + ch]!;
            const unitKeep = ROCK_PAINT.unitKeep[striking(u.rock, u.tint) ? 1 : 0];
            const spread = (unitKeep + (1 - unitKeep) * dry) / unitKeep;
            return mean + (unitColor[u.u * 3 + ch]! * factor[ch]! - mean) * keep * spread;
          });
          after.push(lum(col));
        }
        const contrast = (a: number[]) => {
          const mean = a.reduce((s, x) => s + x, 0) / a.length;
          return (Math.max(...a) - Math.min(...a)) / Math.max(mean, 1e-4);
        };
        const cb = contrast(before);
        const ca = contrast(after);
        if (rb > 0.5) contrastB.push(cb);
        if (ra > 0.5) contrastA.push(ca);
        if (rb > 0.5 && cb >= strong) strongB++;
        if (ra > 0.5 && ca >= strong) strongA++;
        if (rb > 0.5 && cb >= strong / 2) faintB++;
        if (ra > 0.5 && ca >= strong / 2) faintA++;
      }
    }
    const pct = (x: number) => `${((100 * x) / Math.max(1, total)).toFixed(0)}%`;
    const med = (a: number[]) => {
      const s = [...a].sort((x, y) => x - y);
      return s.length ? s[Math.floor(s.length / 2)]!.toFixed(3) : '-';
    };
    lines.push(
      `| ${name} | ${total} | ${pct(rockB)} → ${pct(rockA)} | ${pct(faceA)} | ${pct(strongB)} → ${pct(strongA)} | ${((100 * strongB) / Math.max(1, contrastB.length)).toFixed(0)}% → ${((100 * strongA) / Math.max(1, contrastA.length)).toFixed(0)}% | ${med(contrastB)} → ${med(contrastA)} | ${pct(faintB)} → ${pct(faintA)} |`,
    );
    console.log(lines.at(-1));
  }
  appendFileSync(join(out, 'banding.md'), lines.join('\n') + '\n');
  console.log(lines.join('\n'));
});
