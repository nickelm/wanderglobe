/**
 * What the peoples of a given world call the country round their settlements (P-059,
 * `GivenCulture.country`): the zones, heights and roads the engine finds after the settlements
 * stand are called after the names of the culture that lives nearest, each name once.
 */
import { Vec3d } from '../../core/vec3d';
import type { WorldGiven } from '../graph/given';
import type { WorldGraph } from '../graph/graph';
import type { ZoneRecord } from '../zones';
import type { Toponymy } from './toponymy';

export class CountryNames {
  private readonly free: string[][];

  /** Names that stand in the graph already are taken. */
  constructor(
    private readonly given: WorldGiven,
    graph: Pick<WorldGraph, 'features' | 'routes'>,
  ) {
    const said = [...graph.features.names, ...graph.routes.names].join('\n');
    this.free = (given.cultures ?? []).map((c) =>
      // Last first: `pop` takes them in their order.
      (c.country ?? []).filter((name) => !said.includes(name)).reverse(),
    );
  }

  /** The next name of the culture nearest a unit direction; undefined when it has none left. */
  at(d: Readonly<Vec3d>): string | undefined {
    return this.stock(d)?.pop();
  }

  private stock(d: Readonly<Vec3d>): string[] | undefined {
    const { points, culture } = this.given.settlements ?? {};
    if (!points || !culture) return undefined;
    let near = -1;
    let best = -2;
    for (let i = 0; i < culture.length; i++) {
      const dot = points[i * 3]! * d.x + points[i * 3 + 1]! * d.y + points[i * 3 + 2]! * d.z;
      if (dot > best) [near, best] = [i, dot];
    }
    return near < 0 ? undefined : this.free[culture[near]!];
  }

  /**
   * Makes `t` ask here first for the names of something at `xyz[o..o+2]`, then make up its own.
   * False when the culture there has no name to give.
   */
  serve(t: Toponymy, xyz: ArrayLike<number>, o: number): boolean {
    const free = this.stock(new Vec3d(xyz[o]!, xyz[o + 1]!, xyz[o + 2]!));
    t.native = () => free?.pop();
    return !!free?.length;
  }
}

/** Calls the zones after the country they lie in, keeping what kind of country each is. */
export function nameZones(
  records: readonly ZoneRecord[],
  graph: Pick<WorldGraph, 'features' | 'routes'>,
  given: WorldGiven,
): void {
  const country = new CountryNames(given, graph);
  // The largest first, while the names last.
  for (const zone of [...records].sort((a, b) => b.area - a.area || a.id - b.id)) {
    const name = country.at(new Vec3d(...zone.anchor));
    // "the Kessar Moors": the kind is the last word (`zoneTerm`, zones.ts).
    if (name) zone.name = `the ${name} ${zone.name.slice(zone.name.lastIndexOf(' ') + 1)}`;
  }
}
