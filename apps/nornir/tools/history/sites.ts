/**
 * The ruins and mounds of seed 1983 for the engine's headless renders (`SITES=` of
 * `tools/render.preview.ts`): the module it imports.
 */
import { readFileSync } from 'node:fs';
import {
  decodeSnapshot,
  marksOf,
  oldLandOf,
  oldRoadsOf,
  remainsOn,
  roadHost,
  simulateHistory,
  sitesOf,
} from '../../src/history';
import type { Mark } from '../../src/history';

const snapshot = decodeSnapshot(
  readFileSync(new URL('../../assets/history/snapshot-1983.json', import.meta.url), 'utf8'),
);
const record = simulateHistory(snapshot);
export const marks: Mark[] = marksOf(record, snapshot);
export const sites = sitesOf(marks, record.seed, snapshot.source.radius);

/** The small remains near a place (WP-3.12); `standing` tells where a ruin came to stand. */
export const field = (standing: Parameters<typeof remainsOn>[4]) =>
  remainsOn(oldLandOf(record, snapshot), record.seed, snapshot.source.radius, sites, standing);

/** The stretches of its old roads (WP-3.8b), as the engine's ways. */
export const oldRoads = oldRoadsOf(record, marks);

/** What the engine asks of whoever lays them; `placed` lays the ruin a road leads to. */
export const oldWayHost = (placed: Parameters<typeof roadHost>[3]) =>
  roadHost(oldRoads, record.seed, snapshot.source.radius, placed);
