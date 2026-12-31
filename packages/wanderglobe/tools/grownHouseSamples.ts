/**
 * House records made up from a style pack's own ranges, for the sheet of composed houses
 * (`grownHouses.preview.ts`) and their tests: every size, wing and wealth a layout might ask for.
 */
import { rng } from '../src/core/rng';
import type { StylePack } from '../src/world/settlements/grown/stylePack';
import type { House, HouseState, HouseType } from '../src/world/settlements/grown/types';

export interface SampleOptions {
  /** Its bell tower on it. */
  tower?: boolean;
  /** The lowest ground's depth under the floor beyond the plinth (m). */
  slope?: number;
  state?: HouseState;
  wealth?: number;
  party?: [boolean, boolean];
  gableFront?: boolean;
  trade?: string | null;
}

export function sampleHouse(
  pack: StylePack,
  type: HouseType,
  seed: number,
  o: SampleOptions = {},
): House {
  const rule = pack.houses[type]!;
  const r = rng(seed, `sample/${type}`);
  const length = r.range(rule.length[0], rule.length[1]);
  const width = Math.min(length * 0.98, r.range(rule.width[0], rule.width[1]));
  const stories = rule.stories[0] + r.int(rule.stories[1] - rule.stories[0] + 1);
  const gableFront =
    o.gableFront ?? (rule.ridge === 'across' || (rule.ridge === 'either' && r.chance(0.5)));
  const wing = r.chance(rule.wing);
  const wingHalf = Math.min(length * 0.22, width * 0.375, 3.6);
  const wingLong = Math.min(4.8, width * 0.5);
  const end = r.chance(0.5) ? 1 : -1;
  const back = r.chance(0.5) ? 1 : -1;
  const floorZ = 100;
  const slope = o.slope ?? 0;
  return {
    id: `sample/building/${seed}`,
    type,
    x: 0,
    y: 0,
    angle: 0,
    halfLength: (gableFront ? width : length) / 2,
    halfWidth: (gableFront ? length : width) / 2,
    ...(gableFront ? { gableFront } : {}),
    floorZ,
    lowZ: floorZ - rule.plinth - slope,
    frontZ: floorZ - rule.plinth,
    lowSide: 'back',
    stories,
    ...(o.tower ? { tower: true as const } : {}),
    wing:
      wing && !gableFront
        ? {
            u: end * (length / 2 - wingHalf),
            v: back * (width / 2 + wingLong - 0.02),
            halfLength: wingLong,
            halfWidth: wingHalf,
          }
        : null,
    seed: r.nextUint32(),
    era: 0,
    built: 1200,
    state: o.state ?? 'sound',
    wealth: o.wealth ?? r.nextFloat(),
    trade: o.trade === undefined ? 'bread' : o.trade,
    name: null,
    reason: null,
    quarter: 0,
    plot: 0,
    partyLeft: o.party?.[0] ?? false,
    partyRight: o.party?.[1] ?? false,
  };
}
