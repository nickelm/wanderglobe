/**
 * The terrain of the tests' small planet (`helpers/waterInput.ts`) for the readers of its data tiles: tiles
 * sampled from the plan's own ground in place of the synthesizer's, with a road's pad and a bank of
 * earth over a river, a lake, and the fine relief.
 */
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import {
  TILE_BORDER,
  tileForDirection,
  tileKeyString,
  tileSampleDirection,
  tileSampleIndex,
  TILE_STRIDE,
  TILE_TEXELS,
} from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import type { MeshOptions } from '../src/render/common/terrain/tileMesh';
import { Biome } from '../src/world/biomes';
import { TerrainEdits } from '../src/world/edits/terrainEdits';
import { FineRelief } from '../src/world/fineRelief';
import type { TileData } from '../src/world/gpu/tileSynth';
import { NO_LAKE } from '../src/world/gpu/tileSynth';
import { RIVER_SEGMENT_FIELDS } from '../src/world/riverIndex';
import { planGround } from '../src/world/water/drawnGround';
import { WaterIndex } from '../src/world/water/waterIndex';
import { waterInput } from './helpers/waterInput';

export function plannedTiles() {
  const input = waterInput();
  const { radius } = input;
  const index = new WaterIndex(input);
  const ground = planGround(input.height, input.n, null);
  /** The middle of the segment a share of the way through the rivers' list. */
  const river = (share: number): Vec3d => {
    const o = Math.floor(share * index.segments.count) * RIVER_SEGMENT_FIELDS;
    const d = index.segments.data;
    return new Vec3d(d[o]! + d[o + 3]!, d[o + 1]! + d[o + 4]!, d[o + 2]! + d[o + 5]!).normalize();
  };
  // A pad 15 m over the ground beside a river: the river's bed is held under it.
  const crossed = river(0.5);
  const pad = {
    center: crossed,
    heading: 0.4,
    along0: -300,
    along1: 300,
    across0: -80,
    across1: 80,
    elevation: ground(crossed) + 15,
    margin: 60,
  };
  const edits = new TerrainEdits({ radius, channels: index, pads: [pad] });
  const lake = new Vec3d(crossed.x, crossed.y + 900 / radius, crossed.z).normalize();
  const level = ground(lake) + 1;
  const relief = new FineRelief({
    radius,
    noise: new Noise3(rng(input.seed, 'render-detail')),
    wind: {
      east: Float32Array.from({ length: 6 * 300 * 300 }, (_, i) => 4 + 3 * Math.sin(i / 777)),
      north: Float32Array.from({ length: 6 * 300 * 300 }, (_, i) => 2 * Math.cos(i / 501)),
      n: 300,
    },
    calm: [{ dir: river(0.3), inner: 100, outer: 300, fieldInner: 500, fieldOuter: 800 }],
    seed: input.seed,
  });
  const opts = {
    radius,
    reliefScale: 1,
    mode: 'biome',
    detail: new Noise3(rng(input.seed, 'render-detail')),
    fineRelief: relief,
    edits,
  } as MeshOptions;

  const made = new Map<string, TileData>();
  const tile = (key: TileKey): TileData => {
    const id = tileKeyString(key);
    let t = made.get(id);
    if (t) return t;
    const count = TILE_STRIDE * TILE_STRIDE;
    const height = new Float32Array(count);
    const water = new Float32Array(count).fill(NO_LAKE);
    const d = new Vec3d();
    for (let y = -TILE_BORDER; y <= TILE_TEXELS + TILE_BORDER; y++)
      for (let x = -TILE_BORDER; x <= TILE_TEXELS + TILE_BORDER; x++) {
        const q = tileSampleIndex(x, y);
        tileSampleDirection(key, x, y, d);
        const far = d.distanceTo(lake) * radius;
        height[q] = ground(d) - 8 * Math.exp(-((far / 150) ** 2));
        if (far < 400) water[q] = level;
      }
    t = {
      key,
      height,
      lake: water,
      material: new Uint32Array(count).fill(((120 << 24) | Biome.Alpine) >>> 0),
      minHeight: height.reduce((a, b) => Math.min(a, b)),
      maxHeight: height.reduce((a, b) => Math.max(a, b)),
    };
    made.set(id, t);
    return t;
  };
  return { input, radius, index, edits, opts, river, crossed, lake, ground, tile };
}
export type PlannedTiles = ReturnType<typeof plannedTiles>;

/** The tile of a level at a place. */
export const tileOver = (d: Readonly<Vec3d>, level: number): TileKey => tileForDirection(d, level);
