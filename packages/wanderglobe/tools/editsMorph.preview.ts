/**
 * How far the CDLOD morph moves the ground at a fixed place (the earthworks' shiver, TODO's
 * known gap, D-574): a leaf of level L draws mix(parent, own, μ), so as μ runs from 0 to 1 a
 * point of the ground moves from the surface level L − 1 draws to the one level L draws. This
 * tool measures that move, |drawn(L) − drawn(L − 1)| at morph 1 (`EditsTwin.drawn`, the CPU
 * twin of the tiles), on a 1 m raster round benchmark sites, for the edited ground (where the
 * edits move the ground more than `MOVED` m) and for the same places without the edits, and
 * sets it against the error the LOD selection assumes of a node (`reliefError`'s fixed share of
 * the spacing, the one most nodes take; D-144).
 *
 *   SEED=1983 ALIGNMENTS=tools/out/wp293a/after/align-1983.v8 \
 *   AT='junction621:-53.58672:-113.92192' SITES=switchback0,gorge8 \
 *   npx vitest run --config vitest.tools.config.ts tools/editsMorph.preview.ts
 *
 * Env: `SITES` (names in tools/bench/edits.json), `AT` (name:lat:lon;…), `HALF` (m, 60),
 * `LEVELS` (8,9,10,11,12), `MOVED` (m, 0.05), `TAG`, `OUT` (tools/out/wp294) →
 * `edits-morph-<seed>-<tag>.json` and `.md`.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { Vec3d } from '../src/core/vec3d';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { terrainEditsFor } from '../src/world/edits';
import { localFrame } from '../src/world/edits/frame';
import { TileSynthesizer } from '../src/world/gpu/tileSynth';
import { alignmentCorridors, mouthTerraform } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { boreHolds, tunnelInteriors, tunnelRecords } from '../src/world/networks/tunnels';
import { DEFAULT_LOD, vertexSpacing } from '../src/render/common/terrain/quadtree';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { GENERATOR_VERSION } from '../src/world/worldStore';
import { testGpu } from '../tests/gpu/device';
import { EditsTwin, squareAround } from './editsTwin';
import { previewWorld } from './previewWorld';

const env = process.env;
const DEG = Math.PI / 180;

const quantile = (xs: number[], q: number): number => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]!;
};
const r2 = (x: number) => Math.round(x * 100) / 100;

it(
  'measures the morph’s move on edited and natural ground',
  async () => {
    if (!env.ALIGNMENTS) throw new Error('ALIGNMENTS=path to a saved record is required');
    const seed = env.SEED ?? '1983';
    const tag = env.TAG ?? `g${GENERATOR_VERSION}`;
    const outDir = env.OUT ?? join(import.meta.dirname!, 'out', 'wp294');
    mkdirSync(outDir, { recursive: true });
    const half = Number(env.HALF ?? 60);
    const levels = (env.LEVELS ?? '8,9,10,11,12').split(',').map(Number);
    const moved = Number(env.MOVED ?? 0.05);

    const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
    const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
    const R = params.radius;
    const gpu = await testGpu();
    if (!gpu) throw new Error('No WebGPU adapter');
    const { global } = await previewWorld(
      gpu,
      params,
      COARSE_RESOLUTION,
      Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION),
      built.graph,
    );
    const al = deserialize(readFileSync(env.ALIGNMENTS)) as Alignments;
    const riverIndex = new RiverIndex(global.finish.rivers, {
      height: global.height,
      radius: R,
      lakeDepth: global.finish.drainage.lakeDepth,
      channels: global.finish.channels,
    });
    const records = tunnelRecords(al);
    const edits = terrainEditsFor({
      radius: R,
      channels: riverIndex,
      corridors: alignmentCorridors(al, params.seed),
      mouths: mouthTerraform(al),
      bores: boreHolds(records),
      interiors: tunnelInteriors(records, R),
    });
    const none = terrainEditsFor({ radius: R });
    const synth = new TileSynthesizer(global.grid, {
      seed: params.seed,
      reliefScale: params.reliefScale,
      radius: R,
      biome: global.finish.biome,
      lakeDepth: global.finish.drainage.lakeDepth,
      height: global.height,
      forest: global.finish.forest,
      treeline: global.finish.treeline,
      lithology: global.finish.lithology,
      geology: global.geology,
      province: global.finish.province,
      basinCell: global.finish.drainage.basinCell,
      basinLevel: global.finish.drainage.basinLevel,
      index: riverIndex,
    });
    const twin = new EditsTwin(synth, edits, params);
    const plain = new EditsTwin(synth, none, params);

    const sites: { name: string; c: Vec3d }[] = [];
    const file = JSON.parse(
      readFileSync(join(import.meta.dirname!, 'bench', 'edits.json'), 'utf8'),
    ) as { seeds: Record<string, { sites: { name: string; lat: number; lon: number }[] }> };
    for (const n of (env.SITES ?? '').split(',').filter(Boolean)) {
      const s = file.seeds[seed]?.sites.find((x) => x.name === n);
      if (s) sites.push({ name: n, c: latLonToDirection(s.lat * DEG, s.lon * DEG) });
    }
    for (const a of (env.AT ?? '').split(';').filter(Boolean)) {
      const [name, lat, lon] = a.split(':');
      sites.push({ name: name!, c: latLonToDirection(Number(lat) * DEG, Number(lon) * DEG) });
    }

    const rows: Record<string, unknown>[] = [];
    const md: string[] = [
      `# The morph's move, seed ${seed} (${tag})`,
      '',
      `|drawn(L) − drawn(L − 1)| at a fixed place on a 1 m raster of ${2 * half} m round each site (m): where the edits move the ground more than ${moved} m (edited) and the same places without the edits (natural). _assumed_ is the fixed node error of \`reliefError\` (${DEFAULT_LOD.reliefPerSpacing} × the spacing), which the morph's screen-space range is set against.`,
      '',
      '| site | level | spacing | assumed | edited p50 / p95 / max | natural p50 / p95 / max | samples |',
      '| ---- | ----: | ------: | ------: | ---------------------- | ----------------------- | ------: |',
    ];
    for (const site of sites) {
      await twin.load(squareAround(site.c, half + 30, R));
      await plain.load(squareAround(site.c, half + 30, R));
      const { east, north } = localFrame(site.c);
      const pts: Vec3d[] = [];
      for (let y = -half; y <= half; y += 1)
        for (let x = -half; x <= half; x += 1)
          pts.push(
            site.c
              .clone()
              .addScaled(east, x / R)
              .addScaled(north, y / R)
              .normalize(),
          );
      const edited = pts.filter((p) => Math.abs(twin.final(p) - twin.base(p)) > moved);
      for (const L of levels) {
        const e = edited.map((p) => Math.abs(twin.drawn(p, L) - twin.drawn(p, L - 1)));
        const n = edited.map((p) => Math.abs(plain.drawn(p, L) - plain.drawn(p, L - 1)));
        const s = vertexSpacing(L, R);
        const assumed = DEFAULT_LOD.reliefPerSpacing * s;
        const row = {
          site: site.name,
          level: L,
          spacing: r2(s),
          assumed: r2(assumed),
          edited: [r2(quantile(e, 0.5)), r2(quantile(e, 0.95)), r2(Math.max(0, ...e))],
          natural: [r2(quantile(n, 0.5)), r2(quantile(n, 0.95)), r2(Math.max(0, ...n))],
          samples: e.length,
        };
        rows.push(row);
        md.push(
          `| ${site.name} | ${L} | ${row.spacing} | ${row.assumed} | ${row.edited.join(' / ')} | ${row.natural.join(' / ')} | ${row.samples} |`,
        );
        console.log(md[md.length - 1]);
      }
    }
    writeFileSync(join(outDir, `edits-morph-${seed}-${tag}.json`), JSON.stringify(rows, null, 1));
    writeFileSync(join(outDir, `edits-morph-${seed}-${tag}.md`), md.join('\n') + '\n');
  },
  3 * 3600 * 1000,
);
