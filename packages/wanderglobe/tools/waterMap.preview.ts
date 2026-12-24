/**
 * Plan views of the drawn ground and its water from the CPU twin: a relief map with the rivers,
 * lakes and sea painted where the renderer paints them, for judging planforms and carving
 * without a scene.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/waterMap.preview.ts
 *
 * Env: SEED, AT=lat,lon[;lat,lon…] (degrees), KM (the map's width, default 8), PX (default 640),
 * TAG, OUT (default tools/out/water), WATER=0 (the ground before the water stage),
 * EX (the relief's exaggeration in the shading, default 1.6), CELL=n (the cells of the global
 * drainage every n-th drawn as dots; 0 off).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { DEG } from '../src/core/units';
import { waterWorld } from './waterWorld';
import { planView } from './waterPlan';
import { encodePng } from './png';

it('draws plan views of the water', async () => {
  const out = process.env.OUT ?? 'tools/out/water';
  mkdirSync(out, { recursive: true });
  const w = await waterWorld();
  const km = Number(process.env.KM ?? 8);
  const px = Number(process.env.PX ?? 640);
  const tag = process.env.TAG ?? (process.env.WATER === '0' ? 'before' : 'after');
  for (const at of (process.env.AT ?? '0,0').split(';')) {
    const [lat, lon] = at.split(',').map(Number) as [number, number];
    const t0 = performance.now();
    const rgb = await planView(w, latLonToDirection(lat * DEG, lon * DEG), km * 1000, px);
    const file = join(
      out,
      `map-${w.params.seed}-${lat.toFixed(3)}_${lon.toFixed(3)}-${km}km-${tag}.png`,
    );
    writeFileSync(file, encodePng(px, px, rgb));
    console.log(`${file} in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  }
}, 7_200_000);
