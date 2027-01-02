/**
 * Which trees have boughs that a body meets (WP-2.228c), and where they stand: for every shape of the
 * grown trees' file, at three sizes, how many of its leaf cards begin under `REACH` m and how far from
 * the trunk; then, round each place of `AT`, the wild trees by kind and shape with how many of them
 * reach that low, and the nearest of those with their places and sizes.
 *
 *   AT=53.7194,-132.118 npx vitest run --config vitest.tools.config.ts tools/lowBoughs.preview.ts
 *
 * Env: AT (lat,lon in degrees, several with `;`; none for the table alone, which needs no GPU), SEED
 * (1983), HALF (how far round a place, m; 200), LIST (how many trees are listed; 12), REACH (2.2).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { it } from 'vitest';
import { directionToCubeFace, latLonToDirection } from '../src/core/coords';
import type { CubeFace } from '../src/core/coords';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import { tileKey, tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { ClimateTexture } from '../src/render/common/climateTexture';
import { habitabilityAt } from '../src/render/common/habitabilityTexture';
import { CARD_REACH, parseTrees, treeKitUrl } from '../src/render/common/models/treeKit';
import type { GrownTree } from '../src/render/common/models/treeKit';
import {
  INSTANCE_FLOATS,
  placeTrees,
  riverStretches,
  TREE_SPLIT,
  TREE_TILE_LEVEL,
  treeDataTile,
} from '../src/render/world/forest/forestLayer';
import type { TreeContext } from '../src/render/world/forest/forestLayer';
import { canopySeed } from '../src/world/canopy';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { grownShapes, shapeScale, treeShaper } from '../src/world/placement/treeShapes';
import type { TreeKind } from '../src/world/placement/trees';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';

const { env } = process;
const REACH = Number(env.REACH ?? 2.2);
const HALF = Number(env.HALF ?? 200);
const LIST = Number(env.LIST ?? 12);

/** The near form's leaf cards that begin under `REACH` at a size: how many of all, and how far out. */
function low(t: GrownTree, size: number) {
  const { position, offset, index } = t.forms[0];
  let count = 0;
  let all = 0;
  let from = Infinity;
  let to = 0;
  let least = Infinity;
  for (let i = 0; i < index.length; i += 6) {
    const v = [0, 1, 2, 5].map((k) => index[i + k]!);
    if (offset[v[0]! * 4 + 3]! === 0) {
      i -= 3;
      continue;
    }
    all++;
    // Leaves fill some 0.8 of a card.
    const at = v.map((q) =>
      [0, 1, 2].map(
        (k) => size * (position[q * 3 + k]! - 0.2 * (offset[q * 4 + k]! / 127) * CARD_REACH),
      ),
    );
    const y = Math.min(...at.map((p) => p[1]!));
    least = Math.min(least, y);
    if (y > REACH) continue;
    count++;
    for (const p of at) {
      from = Math.min(from, Math.hypot(p[0]!, p[2]!));
      to = Math.max(to, Math.hypot(p[0]!, p[2]!));
    }
  }
  return { count, all, from, to, least };
}

it('finds the trees with low boughs', async () => {
  const glb = readFileSync(fileURLToPath(treeKitUrl()));
  const kit = parseTrees(
    glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer,
  );
  for (const [id, t] of kit) {
    if (t.about.plant) continue;
    const at = [0.7, 1, 1.3].map((size) => {
      const l = low(t, size);
      const out = l.count ? ` ${l.from.toFixed(1)} to ${l.to.toFixed(1)} m out` : '';
      return `x${size}: ${l.count}/${l.all} from ${l.least.toFixed(1)} m${out}`;
    });
    console.log(`${id.padEnd(16)} ${at.join('; ')}`);
  }
  if (!env.AT) return;

  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: env.SEED ?? '1983' });
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const R = params.radius;
  const { world, global } = await previewWorld(
    gpu,
    params,
    COARSE_RESOLUTION,
    DEFAULT_GLOBAL_RESOLUTION,
    built.graph,
  );
  const { finish } = global;
  const index = new RiverIndex(finish.rivers, {
    height: global.height,
    radius: R,
    lakeDepth: finish.drainage.lakeDepth,
    channels: finish.channels,
  });
  const synth = new TileSynthesizer(global.grid, {
    seed: params.seed,
    reliefScale: params.reliefScale,
    radius: R,
    biome: finish.biome,
    lakeDepth: finish.drainage.lakeDepth,
    height: global.height,
    forest: finish.forest,
    treeline: finish.treeline,
    windEast: world.maps.windEast,
    windNorth: world.maps.windNorth,
    lithology: finish.lithology!,
    geology: global.geology,
    province: finish.province!,
    basinCell: finish.drainage.basinCell,
    basinLevel: finish.drainage.basinLevel,
    index,
    settlements: tileSettlements(built.graph.settlements),
  });
  const climate = new ClimateTexture();
  climate.setWorld(world);
  climate.setValleyFloor(finish.display.valleyFloor ?? null, world.maps.height);
  const hab = built.graph.habitability;
  const coarseN = Math.round(Math.sqrt(hab.length / 6));
  const shapes = grownShapes(kit.values());
  const ctx: TreeContext = {
    climate: (d, o) => climate.sampleAt(d, o),
    habitability: (d) => habitabilityAt(hab, coarseN, d),
    rivers: (k) => riverStretches(index, k, R),
    shape: treeShaper(shapes, canopySeed(params.seed)),
  };
  const mesh = {
    radius: R,
    reliefScale: params.reliefScale,
    mode: 'biome' as const,
    detail: new Noise3(rng(params.seed, 'render-detail')),
    edits: null,
  };
  for (const place of env.AT.split(';')) {
    const [lat, lon] = place.split(',').map(Number) as [number, number];
    const center = latLonToDirection(lat * DEG, lon * DEG);
    const east = new Vec3d(0, 1, 0).cross(center).normalize();
    const north = center.clone().cross(east);
    const parts = new Map<string, { k: TileKey; i: number; j: number }>();
    const size = 1 << TREE_TILE_LEVEL;
    for (let y = -HALF; y <= HALF; y += 50)
      for (let x = -HALF; x <= HALF; x += 50) {
        const d = center.clone().addScaled(east, x / R);
        const uv = directionToCubeFace(d.addScaled(north, y / R).normalize());
        const [u, v] = [uv.u * size, uv.v * size];
        const k = tileKey(uv.face as CubeFace, TREE_TILE_LEVEL, Math.floor(u), Math.floor(v));
        const [i, j] = [u % 1, v % 1].map((f) => Math.floor(f * TREE_SPLIT)) as [number, number];
        parts.set(`${tileKeyString(k)}/${i}/${j}`, { k, i, j });
      }
    const count = new Map<string, { all: number; low: number }>();
    const near: { away: number; line: string }[] = [];
    for (const { k, i, j } of parts.values()) {
      const [data] = await synth.generate([treeDataTile(k)]);
      const p = placeTrees(k, data!, mesh, params.seed, ctx, { i, j });
      for (const [key, v] of p.lists) {
        const kind = key.split('/')[0] as TreeKind;
        const own = shapes[kind];
        if (!own) continue;
        for (let n = 0; n * INSTANCE_FLOATS < v.length; n++) {
          const o = n * INSTANCE_FLOATS;
          const at = new Vec3d(
            p.origin.x + v[o]!,
            p.origin.y + v[o + 1]!,
            p.origin.z + v[o + 2]!,
          ).normalize();
          const away = Math.acos(Math.min(1, at.dot(center))) * R;
          if (away > HALF) continue;
          const shape = own[p.shapes!.get(key)![n]!]!;
          const scale = shapeScale(kind, shape, v[o + 7]!);
          const l = low(kit.get(shape.id)!, scale);
          const c = count.get(shape.id) ?? { all: 0, low: 0 };
          count.set(shape.id, c);
          c.all++;
          if (l.count < 4) continue;
          c.low++;
          const la = Math.asin(at.y) / DEG;
          const lo = Math.atan2(at.x, at.z) / DEG;
          near.push({
            away,
            line: `  ${shape.id} x${scale.toFixed(2)} ${away.toFixed(0)} m off at ${la.toFixed(6)},${lo.toFixed(6)}: ${l.count} cards from ${l.least.toFixed(1)} m, ${l.from.toFixed(1)} to ${l.to.toFixed(1)} m out`,
          });
        }
      }
    }
    console.log(`\n${place}, trees within ${HALF} m, of them with boughs under ${REACH} m:`);
    for (const [id, c] of [...count].sort((a, b) => b[1].all - a[1].all))
      console.log(`  ${id.padEnd(16)} ${c.all}, ${c.low}`);
    near.sort((a, b) => a.away - b.away);
    for (const t of near.slice(0, LIST)) console.log(t.line);
  }
  synth.dispose();
}, 3_600_000);
