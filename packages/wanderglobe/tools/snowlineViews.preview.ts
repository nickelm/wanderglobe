/**
 * WP-2.80's snow line views: lays out poses toward the saga's range (still 5's line from its
 * lake) so the render preview (`VIEWS=snowline`) frames the same snow line from afar, at the
 * hand-over of the snow's finer patches and near. Walks the still's heading from the lake over
 * the global height and takes the range's crest (the highest ground within 45 km); the eyes
 * stand `BACKS` m short of it (default 12000, 5000 and 2000), `EYE` m (default 400, 150, 60)
 * over the ground, facing it, and one more 8 km to the side of the 5 km eye, facing across the
 * range's flank (its exposures side by side). The distances count back from where the ground
 * first reaches `LINE_AT` m (default 3800, about still 5's snow line on the default day), not
 * from the crest, which lies deep in the snow. Writes tools/out/wp280/snowline-views.json and
 * the height profile along the heading (snowline-profile.txt).
 *
 *   npx vitest run --config vitest.tools.config.ts tools/snowlineViews.preview.ts
 *
 * Env: SEED (1983), GRES, BACKS, EYE, OUT (the file).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { globalMapSampler } from '../src/world/edits';
import { offsetPoint } from '../src/world/edits/frame';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';

const env = process.env;

it('lays out the snow line views toward the saga range', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const seed = env.SEED ?? '1983';
  const gres = Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const R = params.radius;
  const { global } = await previewWorld(gpu, params, COARSE_RESOLUTION, gres, built.graph);
  const h = globalMapSampler(global.height, global.n);
  const saga = (
    JSON.parse(readFileSync(join(import.meta.dirname, 'bench', 'saga.json'), 'utf8')) as {
      seed: string;
      lake: { lat: number; lon: number; heading: number };
    }[]
  ).find((s) => s.seed === seed);
  if (!saga) throw new Error(`no saga stills for seed ${seed}`);
  const from = latLonToDirection(saga.lake.lat, saga.lake.lon);
  const heading = saga.lake.heading;
  let crest = 0;
  let top = -Infinity;
  const profile: string[] = [];
  for (let d = 0; d <= 45_000; d += 250) {
    const z = h(offsetPoint(from, heading, d, 0, R).normalize());
    if (d % 2500 === 0) profile.push(`${(d / 1000).toFixed(1)} km ${z.toFixed(0)} m`);
    if (z > top) {
      top = z;
      crest = d;
    }
  }
  console.log(profile.join('\n'));
  mkdirSync(join(import.meta.dirname, 'out', 'wp280'), { recursive: true });
  writeFileSync(
    join(import.meta.dirname, 'out', 'wp280', 'snowline-profile.txt'),
    profile.join('\n') + '\n',
  );
  console.log(`crest ${top.toFixed(0)} m at ${(crest / 1000).toFixed(1)} km`);
  // The eyes stand short of where the ground first reaches LINE_AT m (default 3800: about where
  // still 5's snow line lies on the default day), not of the crest, which lies in the snow.
  const lineAt = Number(env.LINE_AT ?? 3800);
  for (let d = 0; d <= crest; d += 250)
    if (h(offsetPoint(from, heading, d, 0, R).normalize()) >= lineAt) {
      crest = d;
      break;
    }
  console.log(`ground at ${lineAt} m: ${(crest / 1000).toFixed(1)} km`);
  const backs = (env.BACKS ?? '12000,5000,2000').split(',').map(Number);
  const eyes = (env.EYE ?? '400,150,60').split(',').map(Number);
  const pose = (p: Vec3d, facing: number, height: number, pitch: number) => ({
    lat: Math.asin(p.y),
    lon: Math.atan2(p.x, p.z),
    heading: facing,
    pitch,
    height,
  });
  const names = ['far', 'handover', 'near'];
  const views = backs.map((b, k) => ({
    seed,
    name: `sl-${names[k] ?? `back${b}`}`,
    pose: pose(
      offsetPoint(from, heading, crest - b, 0, R).normalize(),
      heading,
      eyes[k] ?? 100,
      (k === 0 ? 3 : k === 1 ? 7 : 10) * DEG,
    ),
  }));
  // Across the flank: 8 km to the side of the hand-over's eye, facing back along the range.
  const side = offsetPoint(from, heading, crest - 5000, 8000, R).normalize();
  const mid = offsetPoint(from, heading, crest - 2500, 0, R).normalize();
  const t = side.clone().scale(-1).add(mid);
  const up = side;
  const east = new Vec3d(0, 1, 0).cross(up).normalize();
  const north = up.clone().cross(east);
  const across = Math.atan2(t.dot(east), t.dot(north));
  views.push({ seed, name: 'sl-flank', pose: pose(side, across, 150, 4 * DEG) });
  const out = env.OUT ?? join(import.meta.dirname, 'out', 'wp280', 'snowline-views.json');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(views, null, 2) + '\n');
  for (const v of views) console.log(v.name, JSON.stringify(v.pose));
}, 600_000);
