/**
 * Tells the history of a land off the page's thread, and answers with what stands there today and
 * with what lies there from before (`marks` and `roads`, P-079; `land` and
 * `aqueducts`, P-080), and where its realms are at home (`homes`, P-089).
 *
 * For a world opened before, the land is built again from its seed: an open world's graph has moved
 * on since the history was told of it (peaks on the final ground, the water plan), and a history
 * told of that would be another one.
 */
import { buildWorld } from '@nickelm/wanderglobe/contract';
import type { PhysicalWorld, PlanetParams, WorldGiven } from '@nickelm/wanderglobe/contract';
import {
  aqueductsIn,
  homesOf,
  marksOf,
  oldLandOf,
  oldRoadsOf,
  simulateHistory,
  worldGiven,
} from '../history';
import type { Aqueduct, Homes, Mark, OldLand, OldRoad } from '../history';
import { buildSnapshot } from '../history/snapshot/build';

export type SettleAnswer =
  | { kind: 'progress'; fraction: number; year: number }
  | {
      kind: 'given';
      given: WorldGiven;
      marks: Mark[];
      roads: OldRoad[];
      land: OldLand;
      aqueducts: Aqueduct[];
      homes: Homes;
    }
  | { kind: 'error'; message: string };

const post = (answer: SettleAnswer): void => self.postMessage(answer);

/** A world whose land the worker builds itself. */
export interface LandOf {
  params: PlanetParams;
  resolution: number;
}

const settle = (land: PhysicalWorld): WorldGiven => {
  const snapshot = buildSnapshot(land);
  const record = simulateHistory(snapshot, {
    onProgress: (fraction, year) => post({ kind: 'progress', fraction, year }),
  });
  const given = worldGiven(record, snapshot);
  const marks = marksOf(record, snapshot);
  post({
    kind: 'given',
    given,
    marks,
    roads: oldRoadsOf(record, marks),
    land: oldLandOf(record, snapshot),
    aqueducts: aqueductsIn(record, marks, snapshot),
    homes: homesOf(record, snapshot),
  });
  return given;
};

self.onmessage = ({ data }: MessageEvent<PhysicalWorld | LandOf>) => {
  try {
    if ('params' in data) buildWorld(data.params, { resolution: data.resolution, given: settle });
    else settle(data);
  } catch (error) {
    post({ kind: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};
