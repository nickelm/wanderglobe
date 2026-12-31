/** How dangerous a place is: tame by the towns and roads, wild away from them, low round the starts. */
import { NO_HOME } from '../../history/homes';
import { cellCenter } from './cells';
import { along, LEVELS } from './numbers';
import type { Line } from './numbers';
import { Near, span } from './near';
import type { DirectorWorld, Way } from './types';
import { wayLevel } from './way';

const TOWN = 1_000;
const VILLAGE = 100;
/** How far from its line a way can be felt: half its widest area and its pull. */
const FELT = 10_000 + LEVELS.pull;
/** Cells of the homelands looked at to rank them. */
const SAMPLES = 2_500;

export class Danger {
  private readonly settled: Near;
  private readonly people: number[] = [];
  /** The level by how peopled the country is. */
  private readonly byPeople: Line;
  private readonly ways: Near;
  private readonly stops: { level: number; half: number }[] = [];
  private readonly starts: [number, number, number][] = [];

  constructor(private readonly world: Pick<DirectorWorld, 'graph' | 'homes' | 'radius'>) {
    const { homes, radius } = world;
    const s = world.graph.settlements;
    this.settled = new Near(LEVELS.felt / 2, radius);
    for (let i = 0; i < s.population.length; i++) {
      if (s.population[i]! < VILLAGE) continue;
      this.settled.add(s.points[3 * i]!, s.points[3 * i + 1]!, s.points[3 * i + 2]!);
      this.people.push(s.population[i]!);
    }
    this.ways = new Near(FELT, radius);
    const own: number[] = [];
    for (let c = 0; c < homes.land.length; c++) if (homes.land[c] !== NO_HOME) own.push(c);
    const every = Math.max(1, Math.floor(own.length / SAMPLES));
    const peopled = own
      .filter((_, k) => k % every === 0)
      .map((c) => this.peopled(...cellCenter(homes.n, c)))
      .sort((a, b) => a - b);
    this.byPeople = LEVELS.wild.map(
      ([rank, level]) => [peopled[Math.round(rank * (peopled.length - 1))] ?? 0, level] as const,
    );
  }

  /** How peopled the country round a place is: near and large settlements count for most. */
  private peopled(x: number, y: number, z: number): number {
    let sum = 0;
    this.settled.each(x, y, z, LEVELS.felt, (id, d) => {
      const people = this.people[id]!;
      const far = d / LEVELS.felt;
      const near = people >= TOWN ? Math.max(0, 1 - d / LEVELS.fields) : 0;
      const k = 1 - far * far;
      sum += Math.sqrt(people) * (k * k + 3 * near);
    });
    return sum;
  }

  /** The level of a place by its country and the shards alone. */
  wild(x: number, y: number, z: number): number {
    let level = along(this.byPeople, this.peopled(x, y, z));
    const [from, to] = LEVELS.shard;
    for (const [sx, sy, sz] of this.world.homes.shards) {
      const d = span(x, y, z, sx, sy, sz) * this.world.radius;
      if (d < to!)
        level = Math.max(
          level,
          LEVELS.top - ((LEVELS.top - level) * Math.max(0, d - from!)) / (to! - from!),
        );
    }
    return level;
  }

  /** Lets a way be felt in the land round it. */
  add(way: Way, line: readonly (readonly [number, number, number])[], step: number): void {
    this.starts.push([way.points[0]!, way.points[1]!, way.points[2]!]);
    line.forEach((p, i) => {
      const level = wayLevel(way, Math.min(way.length, i * step));
      this.ways.add(...p);
      this.stops.push({ level, half: along(LEVELS.size, level) / 2 });
    });
  }

  /** The level of a place, the ways and their starts told. */
  level(x: number, y: number, z: number): number {
    let level = this.wild(x, y, z);
    for (const [sx, sy, sz] of this.starts) {
      const d = span(x, y, z, sx, sy, sz) * this.world.radius;
      level = Math.min(level, along(LEVELS.curve, d * LEVELS.winding));
    }
    const at = this.ways.nearest(x, y, z, FELT);
    if (at.id < 0) return level;
    const way = this.stops[at.id]!;
    const beyond = Math.max(0, at.distance - way.half);
    const t = Math.max(0, 1 - beyond / LEVELS.pull);
    return level + (way.level - level) * t;
  }
}
