/**
 * What lies on a forest's floor and what its placing costs (WP-2.231a), headless: the chunks round
 * each given place, their set pieces with kind, distance to the next and place, the thin cover by
 * kind and hectare, and the time of each step of the placer.
 *
 *   SEED=1983 SPOTS=<json: [{seed, name, lat, lon}]> REACH=250 npx vitest run \
 *     --config vitest.tools.config.ts tools/floorPieces.preview.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { cubeFaceUvToDirection, latLonToDirection } from '../src/core/coords';
import { tileForDirection } from '../src/core/tiles';
import { DEG } from '../src/core/units';
import { coverGround } from '../src/render/common/terrain/placementGround';
import { floorSeed } from '../src/world/forestFloor';
import { COVER_SPLIT, COVER_TILE_LEVEL } from '../src/world/placement/cover';
import { floorPlanter } from '../src/world/placement/floor';
import type { FloorPiece } from '../src/world/placement/floor';
import { TrunkSites } from '../src/world/placement/trunkSites';
import { testGpu } from '../tests/gpu/device';
import { forestWorld } from './forestWorld';

interface Spot {
  seed: string | number;
  name: string;
  lat: number;
  lon: number;
}

it('lists the forest floors', { timeout: 3_600_000 }, async () => {
  const gpu = await testGpu();
  expect(gpu).toBeTruthy();
  const seed = process.env.SEED ?? '1983';
  const reach = Number(process.env.REACH ?? 250);
  const spots = (JSON.parse(readFileSync(process.env.SPOTS!, 'utf8')) as Spot[]).filter(
    (s) => String(s.seed) === seed,
  );
  const w = await forestWorld(gpu!, seed);
  const { R } = w;
  const size = COVER_SPLIT * (1 << COVER_TILE_LEVEL);
  const found: object[] = [];
  for (const spot of spots) {
    const c = latLonToDirection(spot.lat * DEG, spot.lon * DEG);
    await w.load([c]);
    const k = tileForDirection(c, COVER_TILE_LEVEL + Math.log2(COVER_SPLIT));
    const chunkM = ((Math.PI / 2) * R) / size;
    const n = Math.ceil(reach / chunkM);
    const pieces: FloorPiece[] = [];
    const counts = new Map<string, number>();
    /** Each step's time (ms) and which of its chunk's it was. */
    const steps: [ms: number, step: number][] = [];
    const trunks = new TrunkSites(w.params.seed, R);
    let chunks = 0;
    for (let y = k.y - n; y <= k.y + n; y++)
      for (let x = k.x - n; x <= k.x + n; x++) {
        const t = { face: k.face, level: 9, x: Math.floor(x / 8), y: Math.floor(y / 8) };
        const m = cubeFaceUvToDirection(t.face, (x + 0.5) / size, (y + 0.5) / size);
        if (m.distanceTo(c) * R > reach) continue;
        await w.load([m]);
        const data = w.data(t);
        if (!data) continue;
        chunks++;
        const it = floorPlanter(
          coverGround(t, data, w.opts),
          { i: x % 8, j: y % 8 },
          floorSeed(w.params.seed),
          { ...w.ctx, trunks, note: (p) => pieces.push(p) },
          (item) => counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1),
        );
        for (let k = 0; ; k++) {
          const t0 = performance.now();
          const done = it.next().done;
          steps.push([performance.now() - t0, k]);
          if (done) break;
        }
      }
    const ha = (chunks * chunkM * chunkM) / 1e4;
    steps.sort((a, b) => b[0] - a[0]);
    const sum = steps.reduce((a, b) => a + b[0], 0);
    console.log(
      `\n${seed} ${spot.name}: ${chunks} chunks, ${ha.toFixed(1)} ha, ${pieces.length} pieces; ` +
        `${(sum / Math.max(1, chunks)).toFixed(1)} ms a chunk, longest steps ${steps
          .slice(0, 5)
          .map(([ms, k]) => `${ms.toFixed(1)} (step ${k})`)
          .join(', ')} ms`,
    );
    const near = pieces.map((p) =>
      Math.min(...pieces.filter((o) => o !== p).map((o) => o.at.distanceTo(p.at) * R)),
    );
    const sorted = [...near].sort((a, b) => a - b);
    console.log(
      `  to the next piece: least ${sorted[0]?.toFixed(0)}, median ${sorted[sorted.length >> 1]?.toFixed(0)}, most ${sorted.at(-1)?.toFixed(0)} m`,
    );
    const kinds = new Map<string, number>();
    for (const p of pieces) kinds.set(p.kind, (kinds.get(p.kind) ?? 0) + 1);
    console.log(`  ${[...kinds].map(([a, b]) => `${a} ${b}`).join(', ')}`);
    console.log(
      `  per hectare: ${[...counts]
        .sort((a, b) => b[1] - a[1])
        .map(([a, b]) => `${a} ${(b / ha).toFixed(1)}`)
        .join(', ')}`,
    );
    for (const p of pieces) {
      const lat = Math.asin(p.at.y);
      const lon = Math.atan2(p.at.x, p.at.z);
      const d = p.at.distanceTo(c) * R;
      found.push({
        spot: spot.name,
        kind: p.kind,
        main: p.main,
        scale: p.scale,
        items: p.items,
        lat: lat / DEG,
        lon: lon / DEG,
        height: p.height,
        angle: p.angle,
        d,
      });
    }
  }
  writeFileSync(`tools/out/floors/pieces-${seed}.json`, JSON.stringify(found, null, 1));
  w.dispose();
});
