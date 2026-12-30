/**
 * The ruins and mounds of seed 1983 for the engine's headless renders (`SITES=` of
 * `tools/render.preview.ts`): the module it imports.
 */
import { readFileSync } from 'node:fs';
import { decodeSnapshot, marksOf, simulateHistory, sitesOf } from '../../src/history';
import type { Mark } from '../../src/history';

const snapshot = decodeSnapshot(
  readFileSync(new URL('../../assets/history/snapshot-1983.json', import.meta.url), 'utf8'),
);
const record = simulateHistory(snapshot);
export const marks: Mark[] = marksOf(record);
export const sites = sitesOf(marks, record.seed, snapshot.source.radius);
