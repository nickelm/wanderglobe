/** What the groups of the land must keep (WP-3.22's done-when), for the test and the tool. */
import type { FoeKindId } from '../foes';
import { housesReach } from './haunts';
import type { Haunt, Haunts } from './haunts';
import { span } from './near';
import { HAUNTS, RUN } from './numbers';
import type { LevelReport } from './check';
import type { DirectorWorld, LevelMap } from './types';
import type { WayLine } from './drawn';
import { pointAt } from './way';

export const SIGHT = {
  /** How near (m) a group is in sight from the road: trees and folds of the ground hide what is farther. */
  seen: 150,
  /** How far along each way one looks, and where the looking goes on for the sake of the later levels. */
  far: 10_000,
  /** The mean time (s) from one sight to the next, and the longest: a village on the way has none round it. */
  every: 180,
  longest: 300,
};

/** The groups one sees by day who runs a stretch of a way, and when (s). */
export function seenOn(
  way: WayLine,
  haunts: Pick<Haunts, 'near'>,
  from = 0,
  to = SIGHT.far,
): { time: number; haunt: Haunt }[] {
  const seen = new Map<string, { time: number; haunt: Haunt }>();
  for (let s = from; s <= to; s += 25)
    for (const haunt of haunts.near(...pointAt(way, s), SIGHT.seen))
      // The dead lie in the ground by day.
      if (haunt.kind !== 'draug' && !seen.has(haunt.id))
        seen.set(haunt.id, { time: (s - from) / RUN, haunt });
  return [...seen.values()];
}

export function checkHaunts(
  world: Pick<DirectorWorld, 'homes' | 'graph' | 'radius'>,
  map: LevelMap,
  haunts: Haunts,
  /** The ways as their roads are laid, where they are known. */
  laid: readonly WayLine[] = map.ways,
): LevelReport {
  const faults: string[] = [];
  const lines: string[] = [];
  const { points, population } = world.graph.settlements;
  for (const [i, way] of map.ways.entries()) {
    const line = laid[i]!;
    const { name } = world.homes.homes[way.home]!;
    const fault = (what: string) => faults.push(`${name}: ${what}`);
    const seen = seenOn(line, haunts);
    const times = [0, ...seen.map((s) => s.time), SIGHT.far / RUN];
    const longest = Math.max(...times.slice(1).map((t, i) => t - times[i]!));
    const mean = SIGHT.far / RUN / Math.max(1, seen.length);
    if (mean > SIGHT.every) fault(`a foe in sight only every ${minutes(mean)}`);
    if (longest > SIGHT.longest) fault(`${minutes(longest)} without a foe in sight`);
    const kinds = new Map<FoeKindId, number>();
    let all = 0;
    let hard = 0;
    const met = new Set<string>();
    for (let s = 0; s <= line.length; s += 500)
      for (const h of haunts.near(...pointAt(line, s), 1_500)) {
        if (met.has(h.id)) continue;
        met.add(h.id);
        all++;
        if (h.hard) hard++;
        kinds.set(h.kind, (kinds.get(h.kind) ?? 0) + 1);
      }
    // Nobody camps at a village's door, the start's least of all.
    const k = 3 * way.start;
    const start = [points[k]!, points[k + 1]!, points[k + 2]!] as const;
    const reach = housesReach(population[way.start]!) + HAUNTS.clear;
    for (const h of haunts.near(...start, 1_000))
      if (span(...h.dir, ...start) * world.radius < reach)
        fault(`${h.kind} at the door of its start`);
    lines.push(
      `  ${name}: ${seen.length} groups seen on the first 10 km, one every ${minutes(mean)}, never more than ${minutes(longest)} without; ` +
        `of ${all} within 1.5 km of the whole way ${Math.round((100 * hard) / all)}% hard; ` +
        [...kinds]
          .sort((a, b) => b[1] - a[1])
          .map(([kind, n]) => `${kind} ${n}`)
          .join(', ') +
        `; first: ${seen
          .slice(0, 8)
          .map(
            ({ haunt: h }) =>
              `${h.count} ${h.people && h.people !== 'human' ? h.people + ' ' : ''}${h.kind} ${h.level}`,
          )
          .join(', ')}`,
    );
  }
  for (const f of faults) lines.push(`  FAULT ${f}`);
  return { faults, lines };
}

const minutes = (s: number): string => `${(s / 60).toFixed(1)} min`;
