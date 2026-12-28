/** Messages between the main thread and the world-generation worker. */
import type { PhysicalWorld } from '../world/coarsePass';
import type { WorldGiven } from '../world/graph/given';
import type { GraphWorld } from '../world/worldBuild';
import type { FinishInput, FinishResult } from '../world/finishWorld';
import type { GeologyRecord } from '../world/geology/record';
import type { RockMap } from '../world/geology/rockMap';
import type { PlanetParams } from '../world/params';
import type { WorldInfo, WorldMaps } from '../world/pipeline';

export interface GenerateRequest {
  type: 'generate';
  id: number;
  params: PlanetParams;
  resolution: number;
  /** Stop when the land is done, send it, and wait for what its peoples made of it (P-059). */
  settled?: boolean;
}

/** The answer to `LandMessage`: the rest of the coarse pass runs on it. */
export interface GivenRequest {
  type: 'given';
  id: number;
  given: WorldGiven;
}

/** CPU stages after GPU erosion: drainage, rivers, biomes, display maps. */
export interface FinishRequest {
  type: 'finish';
  id: number;
  input: FinishInput;
}

/** The rock map on the global grid, before the GPU erosion (WP-2.70). */
export interface RockMapRequest {
  type: 'rockMap';
  id: number;
  geology: GeologyRecord;
  n: number;
}

export type ToWorldgenWorker = GenerateRequest | GivenRequest | FinishRequest | RockMapRequest;

export interface ProgressMessage {
  type: 'progress';
  id: number;
  stage: string;
  fraction: number;
}

/** The world before anyone has settled it, copied: the worker keeps its own for the rest. */
export interface LandMessage {
  type: 'land';
  id: number;
  land: PhysicalWorld;
}

export interface ResultMessage {
  type: 'result';
  id: number;
  maps: WorldMaps;
  info: WorldInfo;
  /** The world graph from the coarse pass. */
  map: GraphWorld;
}

export interface ErrorMessage {
  type: 'error';
  id: number;
  message: string;
}

export interface FinishResultMessage {
  type: 'finished';
  id: number;
  result: FinishResult;
}

export interface RockMapMessage {
  type: 'rockMapped';
  id: number;
  result: RockMap;
}

export type FromWorldgenWorker =
  | ProgressMessage
  | LandMessage
  | ResultMessage
  | FinishResultMessage
  | RockMapMessage
  | ErrorMessage;
