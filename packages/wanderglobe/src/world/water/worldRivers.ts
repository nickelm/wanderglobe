/**
 * The rivers a world is opened with: the water plan's index, or without it (`?water=0`, `WATER=0`
 * in the tools) the index of before the water stage. `riverTerrain` makes them together with the
 * tile synthesizer, since each needs the other: the plan reads the kernel's ground before any
 * water, and the kernel carves the plan's rivers.
 */
import type { GlobalWorld } from '../globalPipeline';
import type { TileSynthesizer } from '../gpu/tileSynth';
import type { PlanetParams } from '../params';
import { RiverIndex } from '../riverIndex';
import { drawnGround } from './drawnGround';
import type { BuiltDam } from './dams';
import type { DrawnGround } from './drawnGround';
import type { TileWater } from './tileWater';
import { WATER_VERSION } from './types';
import type { WaterPlanInput } from './plan';
import { WaterIndex, waterIndexOf, waterInputOf } from './waterIndex';
import type { FinishedWater, WaterIndexOptions } from './waterIndex';

export interface WorldRivers {
  index: RiverIndex;
  /** The plan's reaches for the tile kernel (`TileSynthesizer`'s `water`); absent without a plan. */
  tiles?: TileWater;
  /** What a stored record made against these rivers holds for: `waterVersion`, 0 without a plan. */
  version: number;
}

type WorldId = Pick<PlanetParams, 'seed' | 'radius'>;

/**
 * What a record made against the plan holds for: `WATER_VERSION`, plus a fraction told by the built
 * dams, whose lakes and walls the roads must know.
 */
export function waterVersion(dams: readonly BuiltDam[] = []): number {
  if (dams.length === 0) return WATER_VERSION;
  let h = 2166136261;
  for (const { at, height } of dams)
    for (const v of [at.x, at.y, at.z, height]) h = Math.imul(h ^ Math.round(v * 1e6), 16777619);
  return WATER_VERSION + (((h >>> 0) % 999_983) + 1) / 1e6;
}

export function worldRivers(
  global: GlobalWorld,
  params: WorldId,
  planned = true,
  options: WaterIndexOptions = {},
): WorldRivers {
  if (planned) {
    const index = waterIndexOf(global, params, options);
    return { index, tiles: index.tiles, version: waterVersion(options.dams) };
  }
  const f = global.finish;
  const index = new RiverIndex(f.rivers, {
    height: global.height,
    radius: params.radius,
    lakeDepth: f.drainage.lakeDepth,
    channels: f.channels,
  });
  return { index, version: 0 };
}

export interface RiverTerrain extends WorldRivers {
  /** The plan; null without one. */
  water: WaterIndex | null;
  synth: TileSynthesizer;
  drawn: DrawnGround | null;
}

export interface RiverTerrainOptions extends Omit<WaterIndexOptions, 'drawn'> {
  /** False opens the rivers of before the plan. */
  planned?: boolean;
  /** The drawn ground of `synth`, where a tool has kept it from an earlier run. */
  kept?: (synth: TileSynthesizer) => DrawnGround | null;
  keep?: (g: DrawnGround, synth: TileSynthesizer) => void;
  /**
   * Makes the plan on another thread (`planInWorker` in `workers/`, which this layer does not
   * know); null, or without it, the plan is made here, in one call of many seconds.
   */
  elsewhere?: (input: WaterPlanInput, options: WaterIndexOptions) => Promise<FinishedWater | null>;
  /**
   * Does not wait for the kernel that draws the tiles: the caller does (`TileSynthesizer.ready`),
   * before it asks for one.
   */
  soon?: boolean;
  /** Told of the synthesizer once the drawn ground is read: its GPU is free while the plan is made. */
  onGround?: (synth: TileSynthesizer) => void;
}

/** An index without rivers: what the ground before any water is drawn with. */
export function dryIndex(
  global: Pick<GlobalWorld, 'height' | 'finish'>,
  params: Pick<PlanetParams, 'radius'>,
): RiverIndex {
  return new RiverIndex(global.finish.rivers, {
    height: global.height,
    radius: params.radius,
    assembled: {
      segments: { count: 0, data: new Float64Array(0) },
      lines: new Uint32Array(global.finish.rivers.count + 1),
      oxbows: new Uint32Array(1),
      deltas: new Float64Array(0),
    },
  });
}

/** The rivers and the tile synthesizer `make` builds with them. */
export async function riverTerrain(
  global: GlobalWorld,
  params: WorldId,
  make: (index: RiverIndex, water: 'planned' | undefined) => TileSynthesizer,
  options: RiverTerrainOptions = {},
): Promise<RiverTerrain> {
  const { planned = true, kept, keep, elsewhere, onGround, soon, ...rest } = options;
  if (!planned) {
    const rivers = worldRivers(global, params, false);
    const synth = make(rivers.index, undefined);
    await synth.ready();
    return { ...rivers, water: null, synth, drawn: null };
  }
  // A plan without its pools is a tool's: its kernel is not the one that waits for them.
  const synth = make(dryIndex(global, params), 'planned');
  let drawn = kept?.(synth) ?? null;
  if (!drawn) {
    drawn = await drawnGround(synth, global.height, global.n);
    keep?.(drawn, synth);
  }
  const wanted = { ...rest, drawn };
  // The kernel that draws the tiles is compiled while the plan is made.
  const ready = synth.ready();
  ready.catch(() => undefined);
  onGround?.(synth);
  const input = waterInputOf(global, params, wanted);
  const made = (await elsewhere?.(input, wanted)) ?? undefined;
  const water = new WaterIndex(input, wanted, made);
  if (!soon) await ready;
  synth.plan(water, water.tiles);
  const version = waterVersion(rest.dams);
  return { index: water, tiles: water.tiles, version, water, synth, drawn };
}
