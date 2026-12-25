/**
 * The history's answer to the engine (P-059, D-1141): its plan (`plan.ts`) and its names as the
 * `WorldGiven` the engine builds the world's graph on. The history keeps the reasons; what goes
 * over is what stands today.
 */
import type { StyleName, WorldGiven } from '@nickelm/wanderglobe/contract';
import { settlementPlan } from './plan';
import type { HistoryRecord } from './record/types';
import { stockEntity } from './sim/gazetteer';
import type { HistorySnapshot } from './snapshot/format';

/** The engine's style nearest to how a people raises its houses (`buildingOf`, sim/culture.ts). */
const STYLE_OF: readonly (readonly [words: RegExp, style: StyleName])[] = [
  [/flat-roofed/, 'arid'],
  [/stilts/, 'tropical'],
  [/timber|turf|hill|rock|trees|unhewn/, 'nordic'],
  [/tower houses|terraces/, 'mediterranean'],
  [/gabled/, 'western'],
];
export const styleOf = (building: string): StyleName | undefined =>
  STYLE_OF.find(([words]) => words.test(building))?.[1];

export function worldGiven(
  record: HistoryRecord,
  snapshot: Readonly<HistorySnapshot>,
): Required<WorldGiven> {
  const { settlements, roads } = settlementPlan(record, snapshot);
  const byEntity = new Map(record.names.map((n) => [n.entity, n.text]));
  const stock = (what: 'hamlet' | 'country', culture: number): string[] => {
    const out: string[] = [];
    for (;;) {
      const name = byEntity.get(stockEntity(what, culture, out.length));
      if (name === undefined) return out;
      out.push(name);
    }
  };
  const featureNames: string[] = [];
  for (const { feature, names } of record.features)
    featureNames[snapshot.features[feature].id] = record.names[names[names.length - 1].name].text;
  return {
    settlements: {
      points: Float64Array.from(settlements.flatMap((s) => s.dir)),
      population: Float32Array.from(settlements, (s) => s.people),
      names: settlements.map((s) => s.name),
      culture: Int16Array.from(settlements, (s) => s.culture),
    },
    cultures: record.cultures.map((c) => ({
      style: styleOf(c.building),
      names: stock('hamlet', c.id),
      country: stock('country', c.id),
    })),
    links: roads.flatMap((r) => r.legs.map((leg) => Float64Array.from(leg))),
    featureNames,
  };
}
