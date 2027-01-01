/** What a level map must keep (WP-3.20's done-when), for its test and its tool. */
import { AreaIndex } from './areas';
import { ARRIVAL, Arrivals } from './arrivals';
import { span } from './near';
import { LEVELS, RUN, START, WAY } from './numbers';
import type { DirectorWorld, LevelMap } from './types';
import { pointAt } from './way';

export interface LevelReport {
  /** What is wrong; empty when all is well. */
  faults: string[];
  /** A line per way, for people. */
  lines: string[];
}

/** How far a hero is followed from each start (m), and how often it is asked where it is (s). */
const WALK = { far: 10_000, every: 0.5 };

export interface Told {
  time: number;
  area: number;
}

/** The titles told to one who runs a way from its start on, and the areas it was in for a while. */
export function titlesOn(
  way: LevelMap['ways'][number],
  index: Pick<AreaIndex, 'at'>,
  far = WALK.far,
): { told: Told[]; entered: number[] } {
  const arrivals = new Arrivals();
  const told: Told[] = [];
  const entered: number[] = [];
  let here = -1;
  let since = 0;
  for (let time = 0; time * RUN <= far; time += WALK.every) {
    const at = index.at(...pointAt(way, time * RUN));
    const area = arrivals.step(time, at);
    if (area >= 0) told.push({ time, area });
    if (at !== here) {
      here = at;
      since = time;
    } else if (at >= 0 && time - since === ARRIVAL.gap && !entered.includes(at)) entered.push(at);
  }
  return { told, entered };
}

export function checkLevels(world: DirectorWorld, map: LevelMap): LevelReport {
  const faults: string[] = [];
  const lines: string[] = [];
  const { settlements: s } = world.graph;
  const index = new AreaIndex(map.areas, world);
  for (const { home, because } of map.without)
    faults.push(`${world.homes.homes[home]!.name} has no way: ${because}`);
  if (new Set(map.areas.map((a) => a.name)).size !== map.areas.length)
    faults.push('two areas share a name');
  // What each area holds: somewhere to rest, and something of the past to find.
  const rest = new Set<number>();
  for (let i = 0; i < s.population.length; i++)
    rest.add(index.at(s.points[3 * i]!, s.points[3 * i + 1]!, s.points[3 * i + 2]!));
  const find = new Set(world.sights.map((x) => index.at(...x.dir)));
  for (const way of map.ways) {
    const { name } = world.homes.homes[way.home]!;
    const fault = (what: string) => faults.push(`${name}: ${what}`);
    const areas = way.areas.map((id) => map.areas[id]!);
    const given = s.given?.[way.start];
    const slope = world.grounds?.find((g) => g.given === given)?.slope;
    if (slope !== undefined && !(slope <= START.slope))
      fault(`its start lies on a slope of ${Math.round(100 * slope)}%`);
    if (s.population[way.start]! < START.inn) fault('its start has no inn');
    if (way.length < WAY.length) fault(`its roads end after ${Math.round(way.length / 1000)} km`);
    if (areas[0]!.low !== 1 || areas[areas.length - 1]!.high !== LEVELS.top)
      fault('its way does not run from level 1 to 50');
    let run = 0;
    let from = 0;
    for (let i = 1; i < areas.length; i++) {
      const [a, b] = [areas[i - 1]!, areas[i]!];
      if (b.low - a.high > 3) fault(`a jump from level ${a.high} to ${b.low}`);
      if (b.low < a.low) fault(`the levels fall from ${a.name} to ${b.name}`);
      const minutes = (span(...a.dir, ...b.dir) * world.radius * LEVELS.winding) / RUN / 60;
      if (minutes > (b.low <= 20 ? 15 : 45))
        fault(`${Math.round(minutes)} minutes from ${a.name} to ${b.name}, level ${b.low}`);
      run = Math.max(run, minutes);
    }
    let own = 0;
    let steps = 0;
    for (let d = 0; d < way.length; d += 500, steps++) {
      const at = index.at(...pointAt(way, d));
      if (at >= 0 && map.areas[at]!.way >= 0 && map.ways[map.areas[at]!.way] === way) own++;
      if (at !== from) from = at;
    }
    const { told, entered } = titlesOn(way, index);
    for (const at of entered)
      if (!told.some((t) => t.area === at)) fault(`no title at ${map.areas[at]!.name}`);
    for (let i = 1; i < told.length; i++)
      if (told[i]!.time - told[i - 1]!.time < ARRIVAL.gap)
        fault(`two titles within ${ARRIVAL.gap} s at ${map.areas[told[i]!.area]!.name}`);
    if (own < 0.9 * steps)
      fault(`${Math.round((100 * own) / steps)}% of its road lies in its areas`);
    const count = (set: ReadonlySet<number>) => way.areas.filter((id) => set.has(id)).length;
    lines.push(
      `  ${name}: from ${s.names[way.start]} (${s.population[way.start]!.toFixed(0)} people, slope ${
        slope === undefined ? '?' : `${(100 * slope).toFixed(1)}%`
      }), ${(way.length / 1000).toFixed(0)} km${way.capital ? ' by the capital' : ''}, ${areas.length} areas at most ${run.toFixed(0)} minutes apart, ${count(rest)} with a settlement, ${count(find)} with something of the past: ` +
        areas.map((a) => `${a.name} ${a.low}–${a.high}`).join(' · '),
    );
  }
  for (const f of faults) lines.push(`  FAULT ${f}`);
  return { faults, lines };
}
