/** What `parchmentKeep.preview.ts` keeps of a world, and `parchment.preview.ts` draws from. */
import type { WorldSeed } from '../src/core/rng';
import type { WorldGraph } from '../src/world/graph/graph';
import type { TileData } from '../src/world/gpu/tileSynth';
import type { FieldMaps } from '../src/world/farmland';
import type { PackedPlan } from '../src/world/settlements/pack';

export interface KeptWorld {
  seed: WorldSeed;
  radius: number;
  graph: WorldGraph;
  maps: Omit<FieldMaps, 'resolution'>;
  resolution: number;
}

export interface KeptPlace {
  name: string;
  center: [number, number, number];
  tiles: TileData[];
  /** `RIVER_SEGMENT_FIELDS` and `EXTRA_FIELDS` values a segment, the rivers' and the streams'. */
  rivers: Float64Array;
  extra: Float32Array | null;
  plans: { settlement: number; plan: PackedPlan }[];
}
