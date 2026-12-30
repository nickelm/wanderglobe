/**
 * Keeps settlements with their ground patches for the grown generator's tools and tests (P-065,
 * grownSites.ts):
 *
 *   SITES=69,480 ALIGNMENTS=<record> GROWN_SITES=<folder> \
 *   npx vitest run --config vitest.tools.config.ts tools/grownSites.preview.ts --disable-console-intercept
 *
 * `SITES=towns` keeps every city and town, `SITES=towns/0/4` the first of four parts of them.
 * `EARTHEN=0` keeps them out of the kit of their region, without their neighbors' houses (WP-2.211),
 * `GIVEN` a world its history settled (`previewWorld.ts`), `SEED` (1983), `TERRACES=0` leaves the terraced fields out, `DRAW=1` also draws each patch
 * hillshaded, its water blue and its outline red (`<index>.png`).
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { neighborCities } from '../src/world/settlements/specialties';
import { TOWN_POPULATION } from '../src/world/settlements/tiers';
import { testGpu } from '../tests/gpu/device';
import type { GrownSite } from './grownSites';
import { readSite, sitesDir, siteWorld, writeSite } from './grownSites';
import { encodePng } from './png';

const SITES = '69,480,2,386,12691,881,23,3154,5,840,33,8,41,88,6742,47,1';

/** The patch from above, north up: light from the north-west, water blue, the outline red. */
export function drawSite(s: GrownSite): Uint8Array {
  const { nx, ny, cell, x0, y0, height, water } = s.patch;
  const rgb = new Uint8Array(nx * ny * 3);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      const o = ((ny - 1 - j) * nx + i) * 3;
      const gx =
        (height[j * nx + Math.min(nx - 1, i + 1)]! - height[j * nx + Math.max(0, i - 1)]!) /
        (2 * cell);
      const gy =
        (height[Math.min(ny - 1, j + 1) * nx + i]! - height[Math.max(0, j - 1) * nx + i]!) /
        (2 * cell);
      const lit = Math.min(
        1,
        Math.max(0, (0.7 + 1.6 * gx - 1.6 * gy) / Math.sqrt(1 + gx * gx + gy * gy)),
      );
      const x = x0 + i * cell;
      const y = y0 + j * cell;
      const n = s.input.outline.length;
      const b = ((Math.atan2(y, x) / (2 * Math.PI) + 1) % 1) * n;
      const r0 = s.input.outline[Math.floor(b) % n]!;
      const r = r0 + (s.input.outline[(Math.floor(b) + 1) % n]! - r0) * (b % 1);
      const edge = Math.abs(Math.hypot(x, y) - r) < cell;
      const c = edge
        ? [220, 40, 40]
        : water[k]
          ? [60, 110, 190]
          : [lit * 235, lit * 225, lit * 200];
      for (let m = 0; m < 3; m++) rgb[o + m] = c[m]!;
    }
  return encodePng(nx, ny, rgb);
}

it('keeps the sites', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const t0 = performance.now();
  const lap = (what: string) =>
    console.log(`[${((performance.now() - t0) / 1000).toFixed(1)} s] ${what}`);
  const w = await siteWorld(gpu, {
    seed: Number(process.env.SEED ?? 1983),
    alignments: process.env.ALIGNMENTS,
    terraces: process.env.TERRACES !== '0',
  });
  lap(`world with ${w.edits.count} edits`);
  const { population } = w.built.graph.settlements;
  const goods = w.settlements.specialties;
  console.log(goods.map((q, i) => `${i} ${w.built.graph.settlements.names[i]}: ${q}`).join('\n'));
  const alike = neighborCities(w.built.graph).some((n, i) => n.some((j) => goods[j] === goods[i]));
  if (alike) throw new Error('neighboring cities known for one good');
  // Every city and town, or one part of them: `towns`, `towns/0/4`.
  const [towns, part, of] = (process.env.SITES ?? '').split('/');
  const sites =
    towns === 'towns'
      ? Array.from(population.keys()).filter(
          (i) => population[i]! >= TOWN_POPULATION && i % Number(of ?? 1) === Number(part ?? 0),
        )
      : (process.env.SITES ?? SITES).split(',').map(Number);
  lap(`${sites.length} sites, ${goods.length} cities`);
  for (const i of sites) {
    const t = performance.now();
    const s = await readSite(w, i, process.env.EARTHEN !== '0');
    writeSite(s);
    if (process.env.DRAW === '1') writeFileSync(join(sitesDir(), `${i}.png`), drawSite(s));
    const p = s.patch;
    let lo = Infinity;
    let hi = -Infinity;
    let wet = 0;
    p.height.forEach((h, k) => {
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
      wet += p.water[k]!;
    });
    lap(
      `${i} ${s.input.name}: ${p.nx} x ${p.ny} at ${p.cell} m, ${lo.toFixed(1)} to ${hi.toFixed(1)} m, ` +
        `${((100 * wet) / p.water.length).toFixed(1)}% water, ${(performance.now() - t).toFixed(0)} ms`,
    );
  }
  if (gpu.errors.length > 0) throw new Error(gpu.errors.join('\n'));
});
