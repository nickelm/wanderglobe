/**
 * Rock in the erosion (WP-2.70, P-040): the eroded relief before and after, P-040's edge check,
 * the karst's springs, and lakes and sea on the benchmark seeds.
 *
 *   npx vitest run tools/rockErosion.preview.ts --config vitest.tools.config.ts
 *
 * Env: SEEDS (1983,4,6,9,14), GRES (512), OUT (tools/out/wp270), BEFORE_VERSION (13: the
 * generator whose cached worlds in tools/previewWorld.ts's disk cache are the before), WIN (160:
 * a crop's edge in global cells), PX (2: pixels per cell), EXAGGERATION (3).
 *
 * **The edge check** (P-040): in layered domains (basin, carbonate platform, plateau, fold belt),
 * a hard-over-soft contact is a pair of land cells side by side in one column whose surface units
 * are in order (the higher cell's unit above the lower cell's in the column) and whose
 * erodibility rises by at least half again from the hard to the soft cell. Along the line through
 * the pair (the cell behind the hard one, the pair, the cell beyond the soft one) the slope
 * changes by more than 0.3 (physical m per m) across one cell at a slope break; P-040 asks for
 * breaks at 60% of the contacts. Both worlds are measured on the same record and rock function,
 * band-limited and despeckled as the erosion sees it (`ROCK_BAND_CELLS`). One-cell bands: the
 * share of layered land cells whose unit differs from both neighbors along a row or column, which
 * agree (striping), in the band-limited rock before the despeckle removes them.
 *
 * Writes OUT/rock-erosion.md (the tables) and per seed OUT/relief-<seed>.png: three crops chosen
 * on the after world (the layered ground with the most contacts, the fold belt with the most, the
 * karst with the most soluble outcrop and springs), each as the hillshade before, after, and the
 * band-limited rock the erosion sees at the after surface, breaks in red, springs in blue.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { cubeFaceUvToDirection } from '../src/core/coords';
import { neighborCell } from '../src/core/faceAdjacency';
import type { CubeFace } from '../src/core/coords';
import { hashString64 } from '../src/core/rng';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { GeoSetting } from '../src/world/geology/record';
import { RockFunction } from '../src/world/geology/rockAt';
import { buildRockMap, rockBandStep, surfaceRockAt } from '../src/world/geology/rockMap';
import type { RockMap } from '../src/world/geology/rockMap';
import { ROCK_KIND_NAMES, ROCK_PROFILES } from '../src/world/geology/rocks';
import type { PlanetParams } from '../src/world/params';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import type { StoredWorld } from '../src/world/worldStore';
import { GENERATOR_VERSION, worldKey } from '../src/world/worldStore';
import { testGpu } from '../tests/gpu/device';
import { encodePng } from './png';
import { previewWorld } from './previewWorld';
import { ROCK_KIND_RGB } from './rockColors';
import { composeSheet } from './sheet';

const env = process.env;
const SEEDS = (env.SEEDS ?? '1983,4,6,9,14').split(',');
const GRES = Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
const OUT = env.OUT ?? join(import.meta.dirname, 'out', 'wp270');
const BEFORE_VERSION = Number(env.BEFORE_VERSION ?? 13);
const WIN = Number(env.WIN ?? 160);
const PX = Number(env.PX ?? 2);
const EXAGGERATION = Number(env.EXAGGERATION ?? 3);
const CACHE_DIR = join(tmpdir(), 'wanderglobe-tools-worlds');
const LAYERED_SETTINGS = new Set<number>([
  GeoSetting.Basin,
  GeoSetting.Platform,
  GeoSetting.Plateau,
  GeoSetting.FoldBelt,
]);
const BREAK = 0.3;

/** worldKey for another generator version (the cached before worlds). */
function keyFor(params: PlanetParams, t: number, g: number, version: number): string {
  const p = params as unknown as Record<string, unknown>;
  const sorted = Object.keys(p)
    .sort()
    .map((k) => [k, typeof p[k] === 'bigint' ? String(p[k]) : p[k]]);
  const text = JSON.stringify({ v: version, p: sorted, t, g });
  return `${String(params.seed)}-${hashString64(text).toString(16).padStart(16, '0')}`;
}

interface Edge {
  contacts: number;
  breaks: number;
  /** Contacts whose largest slope change passes 0.1 and 0.2. */
  b1: number;
  b2: number;
  /** Per cell: 1 at a contact's hard cell, 2 where it breaks. */
  mark: Uint8Array;
  /** Layered land cells, and those in a one-cell band (both line neighbors in another, equal unit). */
  layeredCells: number;
  oneCell: number;
  /** Per cell: the band-limited rock at the surface, as the erosion sees it. */
  rock: Uint8Array;
}

/** P-040's edge check on heights `h` (m) with lakes `lake`. */
function edgeCheck(
  h: Float32Array,
  lake: Float32Array,
  map: RockMap,
  layered: Uint8Array,
  n: number,
  L: number,
): Edge {
  const nn = n * n;
  const rock = new Uint8Array(h.length);
  const unit = new Int32Array(h.length);
  const k = new Float32Array(h.length);
  const s = { rock: 0, hardness: 1, unit: -1 } as ReturnType<typeof surfaceRockAt>;
  const nbs = [0, 0, 0, 0];
  const nbh = [0, 0, 0, 0];
  for (let c = 0; c < h.length; c++) {
    // The band-limited rock, as the erosion sees it.
    let g = 0;
    if (h[c]! > 0) {
      nbs[0] = neighborCell(n, c, 1, 0);
      nbs[1] = neighborCell(n, c, -1, 0);
      nbs[2] = neighborCell(n, c, 0, 1);
      nbs[3] = neighborCell(n, c, 0, -1);
      for (let k = 0; k < 4; k++) nbh[k] = nbs[k]! >= 0 ? h[nbs[k]!]! : 0;
      g = rockBandStep(map, c, nbs, nbh);
    }
    surfaceRockAt(map, c, h[c]!, s, g);
    rock[c] = s.rock;
    unit[c] = s.unit;
    k[c] = ROCK_PROFILES[s.rock]!.k / s.hardness;
  }
  const colOf = (c: number) => map.cells[4 * c]! & 0xffff;
  // Grid-scale striping: a cell whose unit differs from both neighbors along a line, which agree.
  let layeredCells = 0;
  let oneCell = 0;
  for (let f = 0; f < 6; f++)
    for (let j = 1; j < n - 1; j++)
      for (let i = 1; i < n - 1; i++) {
        const b = f * nn + j * n + i;
        if (h[b]! <= 0 || !layered[b] || unit[b]! < 0) continue;
        layeredCells++;
        for (const [di, dj] of [
          [1, 0],
          [0, 1],
        ] as const) {
          const a = b - dj * n - di;
          const c = b + dj * n + di;
          if (h[a]! <= 0 || h[c]! <= 0 || colOf(a) !== colOf(b) || colOf(c) !== colOf(b)) continue;
          if (unit[a] === unit[c] && unit[a] !== unit[b]) {
            oneCell++;
            break;
          }
        }
      }
  // The erosion's despeckle: a cell whose rock differs from both its neighbors along a row or a
  // column, which agree, takes theirs.
  {
    const r0 = rock.slice();
    const u0 = unit.slice();
    const k0 = k.slice();
    const same = (a: number, b: number) => r0[a] === r0[b] && k0[a] === k0[b] && u0[a] === u0[b];
    for (let c = 0; c < h.length; c++) {
      if (h[c]! <= 0) continue;
      for (const [di, dj] of [
        [1, 0],
        [0, 1],
      ] as const) {
        const a = neighborCell(n, c, di, dj);
        const b = neighborCell(n, c, -di, -dj);
        if (a < 0 || b < 0 || h[a]! <= 0 || !same(a, b) || same(a, c)) continue;
        rock[c] = r0[a]!;
        unit[c] = u0[a]!;
        k[c] = k0[a]!;
        break;
      }
    }
  }
  const mark = new Uint8Array(h.length);
  let contacts = 0;
  let breaks = 0;
  let b1 = 0;
  let b2 = 0;
  const col = (c: number) => map.cells[4 * c]! & 0xffff;
  for (let f = 0; f < 6; f++)
    for (let j = 2; j < n - 2; j++)
      for (let i = 2; i < n - 2; i++) {
        const a = f * nn + j * n + i;
        if (h[a]! <= 0 || lake[a]! > 0 || !layered[a] || unit[a]! < 0) continue;
        for (const [di, dj] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const b = a + dj * n + di;
          if (h[b]! <= 0 || lake[b]! > 0 || !layered[b] || unit[b]! < 0) continue;
          if (col(a) !== col(b) || h[a]! <= h[b]!) continue;
          // Hard over soft: the higher cell's unit lies above the lower cell's, and is harder.
          if (!(unit[a]! < unit[b]!) || !(k[b]! >= 1.5 * k[a]!)) continue;
          const a2 = a - dj * n - di;
          const b2c = b + dj * n + di;
          const s01 = (h[a2]! - h[a]!) / L;
          const s12 = (h[a]! - h[b]!) / L;
          const s23 = (h[b]! - h[b2c]!) / L;
          const change = Math.max(Math.abs(s12 - s01), Math.abs(s23 - s12));
          contacts++;
          if (change > 0.1) b1++;
          if (change > 0.2) b2++;
          if (change > BREAK) {
            breaks++;
            mark[a] = 2;
          } else mark[a] ||= 1;
        }
      }
  return { contacts, breaks, b1, b2, mark, rock, layeredCells, oneCell };
}

function hillshade(
  h: Float32Array,
  lake: Float32Array,
  n: number,
  face: number,
  i0: number,
  j0: number,
  L: number,
  overlay?: (c: number) => [number, number, number] | null,
): Uint8Array {
  const W = WIN * PX;
  const out = new Uint8Array(W * W * 3);
  const lx = -Math.SQRT1_2 * Math.cos(40 * DEG);
  const ly = Math.SQRT1_2 * Math.cos(40 * DEG);
  const lz = Math.sin(40 * DEG);
  const nn = n * n;
  const at = (i: number, j: number) =>
    h[face * nn + Math.min(n - 1, Math.max(0, j)) * n + Math.min(n - 1, Math.max(0, i))]!;
  for (let y = 0; y < WIN; y++)
    for (let x = 0; x < WIN; x++) {
      const i = i0 + x;
      const j = j0 + y;
      const c = face * nn + j * n + i;
      const gx = (EXAGGERATION * (at(i + 1, j) - at(i - 1, j))) / (2 * L);
      const gy = (EXAGGERATION * (at(i, j + 1) - at(i, j - 1))) / (2 * L);
      const nrm = Math.hypot(gx, gy, 1);
      const shade = Math.max(0, (-gx * lx - gy * ly + lz) / nrm);
      let rgb: [number, number, number];
      if (h[c]! <= 0) rgb = [40, 62, 92];
      else if (lake[c]! > 0) rgb = [70, 110, 160];
      else {
        const base = overlay?.(c) ?? [224, 218, 200];
        const sh = 0.35 + 0.65 * shade;
        rgb = [base[0] * sh, base[1] * sh, base[2] * sh];
      }
      for (let dy = 0; dy < PX; dy++)
        for (let dx = 0; dx < PX; dx++) {
          const o = (((WIN - 1 - y) * PX + dy) * W + x * PX + dx) * 3;
          out[o] = Math.round(rgb[0]);
          out[o + 1] = Math.round(rgb[1]);
          out[o + 2] = Math.round(rgb[2]);
        }
    }
  return out;
}

/** The window (face, i0, j0) inside one face with the largest sum of `score`. */
function bestWindow(
  score: Float32Array,
  n: number,
  taken: readonly { face: number; i0: number; j0: number }[] = [],
): { face: number; i0: number; j0: number; sum: number } {
  const nn = n * n;
  let best = { face: 0, i0: 0, j0: 0, sum: -1 };
  const I = new Float64Array((n + 1) * (n + 1));
  for (let f = 0; f < 6; f++) {
    I.fill(0);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++)
        I[(j + 1) * (n + 1) + i + 1] =
          score[f * nn + j * n + i]! +
          I[j * (n + 1) + i + 1]! +
          I[(j + 1) * (n + 1) + i]! -
          I[j * (n + 1) + i]!;
    for (let j0 = 0; j0 + WIN <= n; j0 += 8)
      for (let i0 = 0; i0 + WIN <= n; i0 += 8) {
        const s =
          I[(j0 + WIN) * (n + 1) + i0 + WIN]! -
          I[j0 * (n + 1) + i0 + WIN]! -
          I[(j0 + WIN) * (n + 1) + i0]! +
          I[j0 * (n + 1) + i0]!;
        const overlaps = taken.some(
          (t) => t.face === f && Math.abs(t.i0 - i0) < WIN && Math.abs(t.j0 - j0) < WIN,
        );
        if (s > best.sum && !overlaps) best = { face: f, i0, j0, sum: s };
      }
  }
  return best;
}

it('rock in the erosion: relief, edges, springs, lakes', { timeout: 6 * 3600_000 }, async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No GPU (install mesa-vulkan-drivers for lavapipe)');
  mkdirSync(OUT, { recursive: true });
  const rows: string[] = [];
  const edgeRows: string[] = [];
  const karstRows: string[] = [];
  const rockRows: string[] = [];
  for (const seed of SEEDS) {
    const params: PlanetParams = { ...DEFAULT_PLANET_PARAMS, seed };
    const n = GRES;
    const beforeFile = join(
      CACHE_DIR,
      `${keyFor(params, COARSE_RESOLUTION, n, BEFORE_VERSION)}.v8`,
    );
    if (!existsSync(beforeFile)) throw new Error(`No before world for seed ${seed}: ${beforeFile}`);
    const afterCached = existsSync(join(CACHE_DIR, `${worldKey(params, COARSE_RESOLUTION, n)}.v8`));
    const t0 = performance.now();
    const after = await previewWorld(gpu, params, COARSE_RESOLUTION, n);
    const buildS = afterCached ? NaN : (performance.now() - t0) / 1000;
    const erosionMs = after.global.timings.find((t) => t.stage === 'erosion')?.ms;
    const rockMapMs = after.global.timings.find((t) => t.stage === 'rock map')?.ms;
    const before = (deserialize(readFileSync(beforeFile)) as StoredWorld).global;
    const geology = after.world.info.geology!;
    const rocks = new RockFunction(geology);
    const map = buildRockMap(rocks, n);
    const R = params.radius;
    const L = ((Math.PI / 2) * R) / n;
    const cellKm2 = (4 * Math.PI * R * R) / (6 * n * n) / 1e6;
    // Layered domains per cell.
    const layered = new Uint8Array(6 * n * n);
    const d = new Vec3d();
    const nn = n * n;
    for (let c = 0; c < layered.length; c++) {
      const face = Math.floor(c / nn) as CubeFace;
      const j = Math.floor((c - face * nn) / n);
      const i = c - face * nn - j * n;
      cubeFaceUvToDirection(face, (i + 0.5) / n, (j + 0.5) / n, d);
      const setting = geology.domainSetting[rocks.domainAt(d)]!;
      layered[c] = LAYERED_SETTINGS.has(setting) ? (setting === GeoSetting.FoldBelt ? 2 : 1) : 0;
    }
    const worlds = [
      {
        name: 'before',
        h: before.height,
        lake: before.finish.drainage.lakeDepth,
        f: before.finish,
      },
      {
        name: 'after',
        h: after.global.height,
        lake: after.global.finish.drainage.lakeDepth,
        f: after.global.finish,
      },
    ];
    const edges: Edge[] = [];
    for (const w of worlds) {
      let land = 0;
      let lake = 0;
      let sum = 0;
      for (let c = 0; c < w.h.length; c++) {
        if (w.h[c]! <= 0) continue;
        land++;
        sum += w.h[c]!;
        if (w.lake[c]! > 0) lake++;
      }
      rows.push(
        `| ${seed} | ${w.name} | ${((100 * land) / w.h.length).toFixed(2)} | ${((100 * lake) / land).toFixed(2)} | ${Math.round(lake * cellKm2).toLocaleString('en-US')} | ${w.f.rivers.count} | ${(sum / land).toFixed(0)} |`,
      );
      const e = edgeCheck(w.h, w.lake, map, layered, n, L);
      edges.push(e);
      const pc = (x: number) => (e.contacts ? ((100 * x) / e.contacts).toFixed(1) : '–');
      edgeRows.push(
        `| ${seed} | ${w.name} | ${e.contacts} | ${pc(e.b1)} | ${pc(e.b2)} | **${pc(e.breaks)}** | ${((100 * e.oneCell) / Math.max(1, e.layeredCells)).toFixed(1)} |`,
      );
    }
    // The change in height on land, and the surface rock's shares after.
    let moved = 0;
    let land = 0;
    const share = new Float64Array(ROCK_KIND_NAMES.length);
    const s = { rock: 0, hardness: 1, unit: -1 } as ReturnType<typeof surfaceRockAt>;
    let soluble = 0;
    const solubleMap = new Float32Array(6 * nn);
    for (let c = 0; c < 6 * nn; c++) {
      const h = after.global.height[c]!;
      if (h <= 0) continue;
      land++;
      moved += Math.abs(h - before.height[c]!);
      surfaceRockAt(map, c, h, s);
      share[s.rock]!++;
      if (ROCK_PROFILES[s.rock]!.solubility > 0) {
        soluble++;
        solubleMap[c] = 1;
      }
    }
    const springs = after.global.finish.springs;
    let springSum = 0;
    if (springs) for (const v of springs.discharge) springSum += v;
    const springSet = new Set(springs ? Array.from(springs.cells) : []);
    karstRows.push(
      `| ${seed} | ${((100 * soluble) / land).toFixed(2)} | ${springs?.cells.length ?? '–'} | ${springSum.toFixed(0)} | ${(moved / land).toFixed(1)} | ${Number.isNaN(buildS) ? 'cached' : buildS.toFixed(1)} | ${rockMapMs?.toFixed(0) ?? '–'} | ${erosionMs?.toFixed(0) ?? '–'} |`,
    );
    rockRows.push(
      `| ${seed} | ${Array.from(share)
        .map((v, kk) => ({ v, kk }))
        .filter((x) => x.v > 0)
        .sort((a, b) => b.v - a.v)
        .slice(0, 6)
        .map((x) => `${ROCK_KIND_NAMES[x.kk]} ${((100 * x.v) / land).toFixed(1)}%`)
        .join(', ')} |`,
    );

    // Crops: layered ground, fold belt, karst.
    const ea = edges[1]!;
    const scoreLayered = new Float32Array(6 * nn);
    const scoreFold = new Float32Array(6 * nn);
    const scoreKarst = new Float32Array(6 * nn);
    for (let c = 0; c < 6 * nn; c++) {
      if (ea.mark[c]) {
        if (layered[c] === 2) scoreFold[c] = 1;
        else scoreLayered[c] = 1;
      }
      scoreKarst[c] = solubleMap[c]! + (springSet.has(c) ? 20 : 0);
    }
    // Each crop away from the ones before it.
    const taken: { face: number; i0: number; j0: number }[] = [];
    const crops = (
      [
        ['LAYERED', scoreLayered],
        ['FOLD BELT', scoreFold],
        ['KARST', scoreKarst],
      ] as const
    ).map(([name, score]) => {
      const w = bestWindow(score, n, taken);
      if (w.sum > 0) taken.push(w);
      return { name, w };
    });
    const tiles: (Uint8Array | null)[][] = [];
    const cropRows: string[] = [];
    for (const { name, w } of crops) {
      if (w.sum <= 0) {
        tiles.push([null, null, null]);
        cropRows.push(`${name} (NONE)`);
        continue;
      }
      const rockColor = (c: number): [number, number, number] => {
        if (springSet.has(c)) return [40, 140, 255];
        if (ea.mark[c] === 2) return [230, 40, 40];
        const rgb = ROCK_KIND_RGB[ea.rock[c]!] ?? [128, 128, 128];
        return [rgb[0], rgb[1], rgb[2]];
      };
      tiles.push([
        hillshade(before.height, before.finish.drainage.lakeDepth, n, w.face, w.i0, w.j0, L),
        hillshade(
          after.global.height,
          after.global.finish.drainage.lakeDepth,
          n,
          w.face,
          w.i0,
          w.j0,
          L,
        ),
        hillshade(
          after.global.height,
          after.global.finish.drainage.lakeDepth,
          n,
          w.face,
          w.i0,
          w.j0,
          L,
          rockColor,
        ),
      ]);
      cropRows.push(`${name} F${w.face} ${w.i0},${w.j0}`);
    }
    const sheet = composeSheet({
      tileW: WIN * PX,
      tileH: WIN * PX,
      columns: [
        `BEFORE (GEN ${BEFORE_VERSION})`,
        `AFTER (GEN ${GENERATOR_VERSION})`,
        'ROCK, BREAKS RED, SPRINGS BLUE',
      ],
      rows: cropRows,
      tiles,
      title: `SEED ${seed}: ERODED RELIEF, ${WIN} CELLS (${Math.round((WIN * L) / 1000)} KM) A SIDE`,
    });
    writeFileSync(join(OUT, `relief-${seed}.png`), encodePng(sheet.width, sheet.height, sheet.rgb));
    after.global.grid.dispose();
    console.log(`seed ${seed} done`);
  }
  const md = [
    '# Rock in the erosion (WP-2.70)',
    '',
    `Generator ${BEFORE_VERSION} (before) and ${GENERATOR_VERSION} (after), global grid ${GRES}². Written by \`tools/rockErosion.preview.ts\`.`,
    '',
    '## Land, lakes and rivers',
    '',
    '| Seed | World | Land % of globe | Lake % of land | Lake km² | Rivers | Mean land height (m) |',
    '| ---- | ----- | --------------: | -------------: | -------: | -----: | -------------------: |',
    ...rows,
    '',
    `## The edge check (P-040: slope breaks over ${BREAK} at 60% of hard-over-soft contacts)`,
    '',
    '| Seed | World | Contacts | Change > 0.1 % | > 0.2 % | > 0.3 % | One-cell bands % |',
    '| ---- | ----- | -------: | -------------: | ------: | ------: | ---------------: |',
    ...edgeRows,
    '',
    '## Karst and costs (after)',
    '',
    '| Seed | Soluble outcrop % of land | Springs | Spring water (km²·m/yr) | Mean height change on land (m) | Build (s, lavapipe) | Rock map (ms) | Erosion (ms) |',
    '| ---- | ------------------------: | ------: | ----------------------: | -----------------------------: | ------------------: | ------------: | -----------: |',
    ...karstRows,
    '',
    '## The rock at the eroded surface (after; six largest shares of land)',
    '',
    '| Seed | Rock |',
    '| ---- | ---- |',
    ...rockRows,
    '',
  ].join('\n');
  writeFileSync(join(OUT, 'rock-erosion.md'), md);
  console.log(md);
});
