/**
 * The places list's highest summit and landforms per seed (WP-2.85): what `findLandformSites`
 * finds on the global grid, what `landformsOnTiles` keeps, the summit on the grid and on the
 * tiles with its viewpoint, and what each costs.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/landformPlaces.preview.ts
 *
 * Env: SEEDS (1983,4,9), GRES (the app's default), OUT (tools/out/wp285; writes places.md).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { DEG } from '../src/core/units';
import { placeRegistry } from '../src/dev/places';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import {
  findLandformSites,
  highestSummit,
  LANDFORM_KINDS,
  landformsOnTiles,
  summitOnTiles,
} from '../src/world/geology/landformSites';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import { FeatureKind } from '../src/world/graph/graph';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { Vec3d } from '../src/core/vec3d';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';

const ll = (p: Readonly<Vec3d>) =>
  `${(Math.asin(p.y) / DEG).toFixed(3)}°, ${(Math.atan2(p.x, p.z) / DEG).toFixed(3)}°`;

it('finds the places list highest summit and landforms (WP-2.85)', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const env = process.env;
  const out = env.OUT ?? join(import.meta.dirname, 'out', 'wp285');
  mkdirSync(out, { recursive: true });
  const gres = Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
  const lines: string[] = [
    '# The highest summit and the landforms in the places list (WP-2.85)',
    '',
  ];
  for (const seed of (env.SEEDS ?? '1983,4,9').split(',')) {
    const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
    const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
    const R = params.radius;
    const { world, global } = await previewWorld(gpu, params, COARSE_RESOLUTION, gres, built.graph);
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
      geology: global.geology,
      province: global.finish.province,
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
    let t0 = performance.now();
    const summit = highestSummit(global.height, global.n, R)!;
    const found = findLandformSites({
      radius: R,
      height: global.height,
      n: global.n,
      lakeDepth: global.finish.drainage.lakeDepth,
      basinCell: global.finish.drainage.basinCell,
      forest: global.finish.forest,
      geology: global.geology!,
      roads: built.graph.roads,
    });
    const findMs = performance.now() - t0;
    t0 = performance.now();
    const top = await summitOnTiles(synth, summit, R);
    const summitMs = performance.now() - t0;
    t0 = performance.now();
    const kept = await landformsOnTiles(synth, found, R);
    const tilesMs = performance.now() - t0;
    // The named peaks near the summit: the coarse pass's (`extractRelief`).
    const f = built.graph.features;
    const peaks: { name: string; km: number; height: number }[] = [];
    for (let i = 0; i < f.count; i++) {
      if (f.kind[i] !== FeatureKind.Peak) continue;
      const a = new Vec3d(f.anchor[3 * i]!, f.anchor[3 * i + 1]!, f.anchor[3 * i + 2]!);
      const km = (Math.acos(Math.min(1, a.dot(summit.at))) * R) / 1000;
      peaks.push({ name: f.names[i] ?? '', km, height: f.height[i]! });
    }
    peaks.sort((a, b) => a.km - b.km);
    const highestPeak = peaks.reduce((a, b) => (b.height > a.height ? b : a), peaks[0]!);
    const places = placeRegistry({
      radius: R,
      alignments: null,
      graph: null,
      summit: top,
      landforms: kept,
    });
    lines.push(`## Seed ${seed}`, '');
    lines.push(
      `- The highest summit: the global grid's highest cell ${summit.height.toFixed(0)} m at ${ll(summit.at)}; on the level-6 tiles ${top.tile!.height.toFixed(0)} m at ${ll(top.tile!.at)}; seen from ${(top.distance / 1000).toFixed(0)} km at ${ll(top.eye)}, ${(top.eyeGround + top.eyeHeight).toFixed(0)} m (${top.eyeHeight.toFixed(0)} m over the ground).`,
      `- The named peaks (the coarse pass's grid): ${peaks.length}; the nearest to the summit ${peaks
        .slice(0, 3)
        .map((p) => `${p.name} ${p.km.toFixed(1)} km off, listed at ${p.height.toFixed(0)} m`)
        .join(
          '; ',
        )}; the highest ${highestPeak.name}, ${highestPeak.height.toFixed(0)} m, ${highestPeak.km.toFixed(0)} km off.`,
      `- Landforms: ${LANDFORM_KINDS.map((k) => `${k} ${kept.filter((s) => s.kind === k).length} of ${found.filter((s) => s.kind === k).length}`).join(', ')} (kept on the tiles of found on the grid).`,
      `- Cost: the summit and the landforms on the grid ${findMs.toFixed(0)} ms (Node); the summit on the tiles ${summitMs.toFixed(0)} ms, the landforms on the tiles ${tilesMs.toFixed(0)} ms (lavapipe).`,
      '',
      '| place | at | eye | rise |',
      '| --- | --- | --- | --- |',
      ...places.map((p) => {
        const s = kept.find((x) => x.at.equals(p.position));
        return `| ${p.label}: ${p.description} | ${ll(p.position)} | ${ll(p.view.spot)}, ${p.view.height.toFixed(0)} m up | ${s?.rise !== undefined ? `${(s.rise / DEG).toFixed(1)}°` : ''} |`;
      }),
      '',
    );
    console.log(lines.slice(-places.length - 8).join('\n'));
  }
  writeFileSync(join(out, 'places.md'), lines.join('\n') + '\n');
}, 3_600_000);
