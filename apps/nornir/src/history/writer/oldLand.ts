/**
 * The farms, forts and shrines of the past as a count (P-080, WP-3.12): for each district who lived
 * there in which centuries and how much of theirs is left, all that `remains.ts` needs to draw the
 * places themselves near the player. Plain data, for the world database.
 */
import type { Vec3d } from '@nickelm/wanderglobe/core';
import { exp } from '../maths';
import { RegionMap } from '../record/timeline';
import type { Base, HistoryRecord, TraceState } from '../record/types';
import { ROCKS } from '../snapshot/tables';
import type { HistorySnapshot } from '../snapshot/format';
import { isBuried, weathered, weatherSpeed } from '../sim/weathering';
import { colorOf, dampOf } from './marks';

/** The years one people lived in a district, and what they left. */
export interface Tenure {
  base: Base | null;
  from: number;
  to: number;
  /** Remains to a square kilometer. */
  per: number;
}

export interface OldLand {
  /** Unit directions of the districts' seats, xyz interleaved. */
  seats: Float32Array;
  /** By district: its tenures, how fast things weather there, and whether earth covers them, not wood. */
  tenures: Tenure[][];
  speed: Float32Array;
  covers: Uint8Array;
  /** The color of its stone, and how well moss grows there (0 to 1). */
  color: string[];
  damp: Float32Array;
  /** How far from its seat a district may reach (km); beyond lies the sea. */
  reach: Float32Array;
  /** Unit directions of the villages where a player may begin, xyz interleaved. */
  starts: Float32Array;
  /** The last year of the history. */
  now: number;
}

export const OLD_LAND_TUNING = {
  /** The most remains to a square kilometer, however long people lived there. */
  most: 1.4,
  /** Person-centuries to a km² that leave nothing, and those that leave about 0.6 of the most. */
  none: 3,
  much: 20,
  /** A district's farthest corner by the root of its area. */
  reach: 1.8,
} as const;

export function oldLandOf(
  record: HistoryRecord,
  { regions }: Pick<HistorySnapshot, 'regions'>,
): OldLand {
  const T = OLD_LAND_TUNING;
  const { sampleYears, people, under, culture } = record.regions;
  const n = regions.count;
  const now = record.endYear;
  const cultures = new RegionMap(culture, n);
  const tenures: Tenure[][] = Array.from({ length: n }, () => []);
  const centuries: number[][] = Array.from({ length: n }, () => []);
  const at = new Int16Array(n);
  for (let k = 0; k < sampleYears.length; k++) {
    const from = sampleYears[k];
    const to = sampleYears[k + 1] ?? now;
    cultures.at(from, at);
    for (let r = 0; r < n; r++) {
      const above = people[k * n + r] - under[k * n + r];
      if (at[r] < 0 || above <= 0 || to <= from) continue;
      const { base } = record.cultures[at[r]];
      const last = tenures[r].at(-1);
      if (last && last.base === base && last.to === from) last.to = to;
      else {
        tenures[r].push({ base, from, to, per: 0 });
        centuries[r].push(0);
      }
      centuries[r][tenures[r].length - 1] += ((above / regions.area[r]) * (to - from)) / 100;
    }
  }
  tenures.forEach((list, r) => {
    const all = centuries[r].reduce((a, b) => a + b, 0);
    const per = all > T.none ? T.most * (1 - exp(-(all - T.none) / T.much)) : 0;
    list.forEach((t, i) => (t.per = all > 0 ? (per * centuries[r][i]) / all : 0));
  });
  return {
    seats: Float32Array.from(regions.dir),
    tenures: tenures.map((list) => list.filter((t) => t.per > 0)),
    speed: Float32Array.from({ length: n }, (_, r) => weatherSpeed(regions, r)),
    covers: Uint8Array.from({ length: n }, (_, r) => (isBuried(regions, r) ? 1 : 0)),
    color: Array.from({ length: n }, (_, r) => colorOf(ROCKS[regions.stone[r]])),
    damp: Float32Array.from(regions.moisture, dampOf),
    reach: Float32Array.from(regions.area, (a) => T.reach * Math.sqrt(a)),
    starts: Float32Array.from(
      record.factions.flatMap((f) => f.starts.flatMap((x) => record.settlements[x.settlement].dir)),
    ),
    now,
  };
}

/** The district a place lies in, that of the nearest seat; −1 far out at sea. */
export function districtAt(
  { seats, reach }: Pick<OldLand, 'seats' | 'reach'>,
  d: Readonly<Vec3d>,
  radius: number,
): number {
  let best = 0;
  let most = -2;
  for (let i = 0; i < seats.length; i += 3) {
    const dot = seats[i] * d.x + seats[i + 1] * d.y + seats[i + 2] * d.z;
    if (dot > most) [most, best] = [dot, i / 3];
  }
  // The chord between two unit directions.
  const far = Math.sqrt(Math.max(0, 2 - 2 * most)) * radius;
  return far < reach[best] * 1000 ? best : -1;
}

/** What `age` years have done to a place of district `r`. */
export const stateAt = (land: OldLand, r: number, age: number): TraceState =>
  weathered(age * land.speed[r], land.covers[r] === 1);
