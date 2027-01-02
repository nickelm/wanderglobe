/**
 * `parchmentMap` itself on a page of headless Chromium, with its worker, over kept data in the place
 * of a view and its world (`tools/parchment.preview.ts`, `WORKER=1`): what it holds the page for.
 */
import { setAssetBase } from '../../src/core/assets';
import { directionToCubeFace } from '../../src/core/coords';
import { tileKeyString } from '../../src/core/tiles';
import { Vec3d } from '../../src/core/vec3d';
import { ClimateTexture } from '../../src/render/common/climateTexture';
import { parchmentMap } from '../../src/render/map/parchment/parchmentMap';
import { InfraScene } from '../../src/render/world/infra/infraScene';
import { farmlandOf } from '../../src/render/world/terrain/furlongTable';
import type { WorldScene } from '../../src/render/world/worldScene';
import { MAX_BAKED_LEVEL } from '../../src/world/gpu/tileSynth';
import type { Alignments } from '../../src/world/networks/alignments';
import type { OpenedWorld } from '../../src/world/open/openWorld';
import type { World } from '../../src/world/pipeline';
import { dataHeight } from '../../src/world/tileSurface';
import type { KeptPlace, KeptWorld } from '../parchmentKept';
import { revive } from './parchmentPage';

export async function real(side: number, size: number, reliefScale: number) {
  const get = async <T>(name: string) => revive(await (await fetch(name)).text()) as T;
  const kept = await get<KeptWorld>('world.json');
  const place = await get<KeptPlace>('place.json');
  const al = await get<Alignments | null>('ways.json');
  setAssetBase(new URL('pkg/', location.href));
  const { graph, maps, resolution, radius, seed } = kept;
  const tiles = new Map(place.tiles.map((t) => [tileKeyString(t.key), t]));
  const plans = new Map(place.plans.map((p) => [p.settlement, p.plan]));
  const climate = new ClimateTexture();
  climate.setWorld({ maps, info: { resolution, reliefScale } } as unknown as World);
  const count = place.rivers.length / 12;
  const segments = { count, data: place.rivers, fields: 12 };
  const infra = new InfraScene(graph, radius, al);
  const farmland = farmlandOf(graph, maps, resolution, radius, seed, infra, segments);
  const size6 = 256 << MAX_BAKED_LEVEL;
  farmland.ground = (d) => {
    const { face, u, v } = directionToCubeFace(d);
    const key = { face, level: MAX_BAKED_LEVEL, x: (u * size6) >> 8, y: (v * size6) >> 8 };
    const t = tiles.get(tileKeyString(key));
    return t ? dataHeight(t, u * size6 - key.x * 256, v * size6 - key.y * 256) : null;
  };
  const view = {
    terrain: {
      dataTile: (k: Parameters<typeof tileKeyString>[0]) => tiles.get(tileKeyString(k)),
      requestDataTile: () => undefined,
      currentWorld: { farmland },
    },
    climate,
    cities: { plan: (i: number) => plans.get(i) ?? null },
    sites: { obstacles: () => [] },
  } as unknown as WorldScene;
  const ids = Array.from({ length: count }, (_, i) => i);
  const world = {
    params: { radius, seed, reliefScale },
    graphWorld: { graph },
    global: { height: new Float32Array(6 * 4 * 4), n: 4 },
    riverIndex: { forTile: () => ids, segments },
    alignments: al,
    paths: null,
  } as unknown as OpenedWorld;

  // The page's pulse: the longest time nothing else could run.
  let beating = true;
  let longest = 0;
  let last = performance.now();
  const pulse = new MessageChannel();
  pulse.port1.onmessage = () => {
    const now = performance.now();
    longest = Math.max(longest, now - last);
    last = now;
    if (beating) pulse.port2.postMessage(0);
  };
  pulse.port2.postMessage(0);
  await new Promise((r) => setTimeout(r, 200));
  const runs: object[] = [];
  let url = '';
  for (let k = 0; k < 3; k++) {
    longest = 0;
    const t0 = performance.now();
    const steps: Record<string, number> = {};
    const map = await parchmentMap(view, world, {
      center: new Vec3d(...place.center),
      side,
      size,
      onStep: (s) => (steps[s] = Math.round(performance.now() - t0)),
    });
    await new Promise((r) => setTimeout(r, 50));
    runs.push({ steps, longest, spent: { ...map.spent }, lacks: map.lacks });
    url = map.canvas.toDataURL('image/png').split(',')[1]!;
  }
  beating = false;
  return { runs, png: url };
}
