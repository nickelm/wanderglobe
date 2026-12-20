/** Messages between the main thread and the world-generation worker. */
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

export type ToWorldgenWorker = GenerateRequest | FinishRequest | RockMapRequest;

export interface ProgressMessage {
  type: 'progress';
  id: number;
  stage: string;
  fraction: number;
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
  ProgressMessage | ResultMessage | FinishResultMessage | RockMapMessage | ErrorMessage;
