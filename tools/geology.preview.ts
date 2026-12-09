/**
 * The geology baseline (WP-2.68a, P-040): the benchmark seeds confirmed on their eroded worlds,
 * the rock and province maps of the eroded grid, the land the removed karst towers stood on,
 * and the costs P-040's budgets are measured against, before the geology stage (WP-2.69) changes
 * anything.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/geology.preview.ts
 *
 * Env: SEEDS (default 1983,4,6,9,14, P-040's benchmark seeds), GRES (the global grid, 512),
 * OUT (default tools/out/wp268), TIMING (0: no tile timing; else the level-6 kernel is timed on
 * TIMING_SEED, default 1983, over 16 land tiles, three rounds).
 *
 * Eroded worlds come from tools/previewWorld.ts's disk cache (about ten minutes each on lavapipe
 * the first time). Writes, per seed, `lithology-<seed>.png` and `provinces-<seed>.png` (the
 * eroded grid, equirectangular, hillshaded, rock colors as `MODES=lithology` in `npm run maps`,
 * layered rock lighter), and `geology.md` with the tables.
 */
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'vitest';
import { directionToCubeFace } from '../src/core/coords';
import type { CubeFace } from '../src/core/coords';
import { texelSizeAtLevel, tileKey, TILE_TEXELS } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { PROVINCE_COLORS, ROCK_COLORS } from '../src/render/common/cellColors';
import { Biome } from '../src/world/biomes';
import { CHARACTER_NAMES } from '../src/world/characters';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import { isLayered, Rock, ROCK_COUNT, ROCK_NAMES, rockOf } from '../src/world/lithology';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { propChance, PROP_STRIDE } from '../src/world/props';
import { Province, PROVINCE_NAMES } from '../src/world/provinces';
import { RiverIndex, RIVER_SEGMENT_FIELDS, simplifyTileSegments } from '../src/world/riverIndex';
import { cellCenterDirection } from '../src/world/rivers';
import { buildWorld } from '../src/world/worldBuild';
import { worldKey } from '../src/world/worldStore';
import { testGpu } from '../tests/gpu/device';
import { encodePng } from './png';
import { previewWorld } from './previewWorld';

/** P-040's benchmark seeds and what each is chosen for. */
const WHY: Record<string, string> = {
  '1983': 'the reference seed of every benchmark path and render',
  '4': 'tropical platform, dry extension and young mountains',
  '6': 'two old shields and a dry extension',
  '9': 'young mountains first',
  '14': 'the largest tropical platform',
};

/** The biomes the removed rule counted as wet and warm (tower karst at 30% of cells). */
const WET_WARM = new Set<number>([
  Biome.TropicalRainforest,
  Biome.TropicalSeasonalForest,
  Biome.CloudForest,
  Biome.Mangrove,
  Biome.Savanna,
  Biome.TemperateRainforest,
]);

const W = 1024;
const H = 512;

const pct = (x: number) => `${(100 * x).toFixed(1)}%`;

it('geology baseline', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const env = process.env;
  const seeds = (env.SEEDS ?? '1983,4,6,9,14').split(',').map((s) => s.trim());
  const gres = Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
  const out = env.OUT ?? join(import.meta.dirname, 'out', 'wp268');
  mkdirSync(out, { recursive: true });
  const md: string[] = [
    '# WP-2.68a: the geology baseline',
    '',
    `Eroded global grid ${gres}² per face; shares are of land cells (height over 0).`,
    '',
  ];
  const seedRows: string[] = [];
  const rockRows: string[] = [];
  const provRows: string[] = [];
  const towerRows: string[] = [];
  const sizeRows: string[] = [];
  let timingLine = '';

  for (const name of seeds) {
    const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: name });
    const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
    const R = params.radius;
    const { global } = await previewWorld(gpu, params, COARSE_RESOLUTION, gres);
    const n = global.n;
    const lith = global.finish.lithology!;
    const prov = global.finish.province!;
    const biome = global.finish.biome;
    const h = global.height;
    const cells = h.length;
    const d = new Vec3d();
    // Removed towers per global cell: its area over a prop cell's (PROP_STRIDE level-6 samples).
    const cellM = ((Math.PI / 2) * R) / n;
    const propM = (PROP_STRIDE * ((Math.PI / 2) * R)) / (TILE_TEXELS * 64);
    const propsPerCell = (cellM / propM) ** 2;
    let land = 0;
    const rock = new Float64Array(ROCK_COUNT);
    const layered = new Float64Array(ROCK_COUNT);
    const province = new Float64Array(PROVINCE_NAMES.length);
    let towersWet = 0;
    let towersDry = 0;
    let towerLand = 0;
    let pillars = 0;
    let inselbergs = 0;
    for (let c = 0; c < cells; c++) {
      if (h[c]! <= 0) continue;
      // Shares by cell: the equi-angular cells are near equal in area.
      const w = 1;
      land += w;
      const l = lith[c]!;
      rock[rockOf(l)] += w;
      if (isLayered(l)) layered[rockOf(l)] += w;
      province[prov[c]!] += w;
      // The removed rule (WP-2.68a): towers on limestone and karst platforms, 30% of 190 m
      // cells where wet and warm, 3% elsewhere, with the clump noise averaging to about 1.
      if (rockOf(l) === Rock.Limestone || prov[c] === Province.KarstPlatform) {
        towerLand += w;
        if (WET_WARM.has(biome[c]!)) towersWet += 0.3 * propsPerCell;
        else towersDry += 0.03 * propsPerCell;
      }
      // What stands now: the same site through today's placement (slope from the grid).
      const site = {
        height: h[c]!,
        slope: 0,
        lithology: l,
        province: prov[c]!,
        biome: biome[c]!,
        pillarWonder: Infinity,
        blocked: false,
      };
      // A string: the inselbergs left the kinds in the WP-2.70 follow-up (D-407), counted as 0.
      const kind: string | undefined = propChance(site)?.kind;
      if (kind === 'prop-pillar') pillars += w;
      else if (kind === 'prop-inselberg') inselbergs += w;
    }
    const conts = built.world.info.continents ?? [];
    const chars = conts
      .slice(0, 3)
      .map((k) => `${CHARACTER_NAMES[k.character]} (${Math.round(k.area / 1e9)}k km²)`)
      .join(', ');
    const share = (p: number) => province[p]! / land;
    const verdict = (() => {
      const top = conts.slice(0, 3).map((k) => CHARACTER_NAMES[k.character]);
      switch (name) {
        case '1983':
          return 'yes (reference)';
        case '4': {
          const ok = ['tropical platform', 'dry extension', 'young mountains'].every((c) =>
            top.includes(c),
          );
          return ok && share(Province.KarstPlatform) > 0 && share(Province.BasinAndRange) > 0
            ? 'yes'
            : 'no';
        }
        case '6': {
          const shields = conts
            .slice(0, 3)
            .filter((k) => CHARACTER_NAMES[k.character] === 'old shield');
          return shields.length >= 2 && top.includes('dry extension') ? 'yes' : 'partly';
        }
        case '9':
          return CHARACTER_NAMES[conts[0]?.character ?? 0] === 'young mountains' ? 'yes' : 'no';
        case '14':
          return CHARACTER_NAMES[conts[0]?.character ?? 0] === 'tropical platform' &&
            share(Province.KarstPlatform) > 0.05
            ? 'yes'
            : 'partly';
        default:
          return '—';
      }
    })();
    seedRows.push(`| ${name} | ${WHY[name] ?? '—'} | ${chars} | ${verdict} |`);
    rockRows.push(
      `| ${name} | ${Array.from({ length: ROCK_COUNT - 1 }, (_, i) => {
        const r = i + 1;
        const s = rock[r]! / land;
        return s > 0
          ? `${pct(s)}${layered[r]! > 0 ? ` (${pct(layered[r]! / rock[r]!)} L)` : ''}`
          : '—';
      }).join(' | ')} |`,
    );
    provRows.push(
      `| ${name} | ${PROVINCE_NAMES.slice(1)
        .map((_, i) => (province[i + 1]! > 0 ? pct(province[i + 1]! / land) : '—'))
        .join(' | ')} |`,
    );
    towerRows.push(
      `| ${name} | ${pct(towerLand / land)} | ${Math.round(towersWet + towersDry).toLocaleString('en-US')} | 0 | ${pct(pillars / land)} | ${pct(inselbergs / land)} |`,
    );
    const key = worldKey(params, COARSE_RESOLUTION, gres);
    let bytes: number;
    try {
      bytes = statSync(join(tmpdir(), 'wanderglobe-tools-worlds', `${key}.v8`)).size;
    } catch {
      bytes = 0;
    }
    sizeRows.push(
      `| ${name} | ${(lith.byteLength / 2 ** 20).toFixed(2)} MB | ${(prov.byteLength / 2 ** 20).toFixed(2)} MB | ${bytes ? (bytes / 2 ** 20).toFixed(1) + ' MB' : '—'} |`,
    );

    // The maps: equirectangular, hillshaded from the eroded heights.
    for (const mode of ['lithology', 'provinces'] as const) {
      const img = new Uint8Array(W * H * 3);
      const p = new Vec3d();
      const uv = { face: 0 as CubeFace, u: 0, v: 0 };
      const cellOf = (v: Vec3d) => {
        directionToCubeFace(v, uv);
        const i = Math.min(n - 1, Math.floor(uv.u * n));
        const j = Math.min(n - 1, Math.floor(uv.v * n));
        return (uv.face * n + j) * n + i;
      };
      const step = Math.PI / H;
      for (let py = 0; py < H; py++) {
        const lat = Math.PI / 2 - ((py + 0.5) / H) * Math.PI;
        for (let px = 0; px < W; px++) {
          const lon = ((px + 0.5) / W) * 2 * Math.PI - Math.PI;
          p.set(Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon));
          const c = cellOf(p);
          const hc = h[c]!;
          let rgb: readonly number[];
          if (hc <= 0) rgb = [0.18, 0.22, 0.28];
          else if (mode === 'lithology') {
            const r = ROCK_COLORS[lith[c]! & 0x7f] ?? [0.5, 0.5, 0.5];
            const k = isLayered(lith[c]!) ? 1.12 : 1;
            rgb = [r[0]! * k, r[1]! * k, r[2]! * k];
          } else rgb = PROVINCE_COLORS[prov[c]!] ?? [0.5, 0.5, 0.5];
          let shade = 1;
          if (hc > 0) {
            const lat2 = lat + step;
            const lon2 = lon - step / Math.max(0.2, Math.cos(lat));
            p.set(Math.cos(lat2) * Math.sin(lon2), Math.sin(lat2), Math.cos(lat2) * Math.cos(lon2));
            const h2 = Math.max(0, h[cellOf(p)]!);
            const slope = ((h2 - hc) * 6) / (step * R);
            shade = Math.min(1.2, Math.max(0.6, 1 + slope * 2));
          }
          const o = (py * W + px) * 3;
          for (let k = 0; k < 3; k++)
            img[o + k] = Math.round(Math.min(1, Math.max(0, rgb[k]! * shade)) * 255);
        }
      }
      writeFileSync(join(out, `${mode}-${name}.png`), encodePng(W, H, img));
    }
    console.log(`seed ${name}: done (${chars}; ${verdict})`);

    // The level-6 kernel's time on this adapter (P-040's tile budget's baseline).
    if (env.TIMING !== '0' && name === (env.TIMING_SEED ?? '1983')) {
      const index = new RiverIndex(global.finish.rivers, {
        height: h,
        radius: R,
        lakeDepth: global.finish.drainage.lakeDepth,
        channels: global.finish.channels,
      });
      const synth = new TileSynthesizer(global.grid, {
        seed: params.seed,
        reliefScale: params.reliefScale,
        radius: R,
        biome,
        lakeDepth: global.finish.drainage.lakeDepth,
        height: h,
        forest: global.finish.forest,
        treeline: global.finish.treeline,
        valleyFloor: global.finish.display.valleyFloor,
        lithology: lith,
        province: prov,
        basinCell: global.finish.drainage.basinCell,
        basinLevel: global.finish.drainage.basinLevel,
        index,
        settlements: tileSettlements(built.graph.settlements),
      });
      // Sixteen land tiles of level 6, spread over the land by a fixed stride.
      const keys: TileKey[] = [];
      const seen = new Set<string>();
      const size = TILE_TEXELS * 64;
      for (let c = 0; c < cells && keys.length < 16; c += 9973) {
        if (h[c]! <= 50) continue;
        cellCenterDirection(n, c, d);
        const uv = { face: 0 as CubeFace, u: 0, v: 0 };
        directionToCubeFace(d, uv);
        const k = tileKey(
          uv.face,
          6,
          Math.floor((uv.u * size) / TILE_TEXELS),
          Math.floor((uv.v * size) / TILE_TEXELS),
        );
        const s = `${k.face}/${k.x}/${k.y}`;
        if (seen.has(s)) continue;
        seen.add(s);
        keys.push(k);
      }
      const times: number[] = [];
      for (let round = 0; round < 4; round++) {
        const t0 = performance.now();
        await synth.generate(keys);
        if (round > 0) times.push((performance.now() - t0) / keys.length);
      }
      times.sort((a, b) => a - b);
      // River segments per tile: those within reach, and those the kernel loops over (simplified).
      let rawMax = 0;
      let simpleMax = 0;
      let rawSum = 0;
      let simpleSum = 0;
      for (const k of keys) {
        const ids = index.forTile(k, synth.tuning.riverReach, R);
        const m =
          simplifyTileSegments(index.segments.data, ids, texelSizeAtLevel(k.level, R), R).length /
          RIVER_SEGMENT_FIELDS;
        rawMax = Math.max(rawMax, ids.length);
        simpleMax = Math.max(simpleMax, m);
        rawSum += ids.length;
        simpleSum += m;
      }
      timingLine = `Level-6 tile synthesis on seed ${name}: ${times[1]!.toFixed(1)} ms a tile (median of 3 rounds of ${keys.length} land tiles in a batch, on this machine's adapter). River segments a tile: ${(rawSum / keys.length).toFixed(0)} within reach on average (at most ${rawMax}), ${(simpleSum / keys.length).toFixed(0)} drawn (at most ${simpleMax}).`;
      console.log(timingLine);
      synth.dispose();
    }
  }

  md.push(
    '## The benchmark seeds on their eroded worlds',
    '',
    '| seed | chosen for | largest continents | shows it |',
    '| --- | --- | --- | --- |',
    ...seedRows,
    '',
    '## Rock (share of land; in brackets the layered share of that rock)',
    '',
    `| seed | ${ROCK_NAMES.slice(1).join(' | ')} |`,
    `| --- |${' --- |'.repeat(ROCK_COUNT - 1)}`,
    ...rockRows,
    '',
    '## Provinces (share of land)',
    '',
    `| seed | ${PROVINCE_NAMES.slice(1).join(' | ')} |`,
    `| --- |${' --- |'.repeat(PROVINCE_NAMES.length - 1)}`,
    ...provRows,
    '',
    '## The karst towers removed',
    '',
    "Tower land: limestone or karst platform, where the removed rule placed towers (30% of 190 m cells where wet and warm, 3% elsewhere; drowned towers on shelves not counted). Towers before: the rule's expectation over that land. Pillars and inselbergs: the share of land whose site supports them, unchanged by the removal (the props' own clump noise and blocks thin them further).",
    '',
    '| seed | tower land | towers before (about) | towers now | pillar land | inselberg land |',
    '| --- | --- | --- | --- | --- | --- |',
    ...towerRows,
    '',
    "## Costs (P-040's budgets, the baseline)",
    '',
    timingLine || 'Tile timing not run (TIMING=0).',
    '',
    'Rock and provinces held per world today (the geology record and the domain map come with WP-2.69 and WP-2.70):',
    '',
    '| seed | lithology map | province map | cached world |',
    '| --- | --- | --- | --- |',
    ...sizeRows,
    '',
  );
  writeFileSync(join(out, 'geology.md'), md.join('\n') + '\n');
  console.log(`wrote ${join(out, 'geology.md')}`);
}, 7_200_000);
