/**
 * What the place where one stands is called, and which settlements lie round it (P-084, WP-2.275), from
 * the world graph alone: a settlement within its walls and fields, else the smallest named wood, moor,
 * range or plain that holds the spot, else its land or its water. Plain data, no page.
 */
import { CubeGrid, Vec3d } from '@nickelm/wanderglobe/core';
import type { WorldGraph } from '@nickelm/wanderglobe/contract';

/** How far off a settlement stands on the ribbon (m), how many, and from how many people on. */
export const ROUND = { away: 8000, most: 3, people: 100 };
/** Over what is built, a settlement's name holds this much farther out: its fields and lanes. */
const FIELDS = 1.6;
/** The least radius of a settlement (m): a hamlet has a few houses round a yard. */
const LEAST = 90;

export interface Near {
  readonly name: string;
  /** Clockwise from north (rad), and how far (m). */
  readonly bearing: number;
  readonly away: number;
}

/** A name as a headline: `the Ashen Hills` is `The Ashen Hills`. */
export const titled = (name: string): string => name && name[0].toUpperCase() + name.slice(1);

export class PlaceNames {
  private readonly grid: CubeGrid;
  private readonly d = new Vec3d();

  constructor(private readonly graph: WorldGraph) {
    this.grid = new CubeGrid(graph.resolution);
  }

  /** How far a settlement's name reaches from its middle (m). */
  private reach(i: number): number {
    return Math.max(LEAST, FIELDS * Math.sqrt((this.graph.urban.area[i] ?? 0) / Math.PI));
  }

  /** The settlement that one stands in, −1 for none, and the nearest large enough for the ribbon. */
  private look(at: Readonly<Vec3d>): { here: number; round: { i: number; away: number }[] } {
    const { settlements: s, radius } = this.graph;
    const round: { i: number; away: number }[] = [];
    let here = -1;
    let least = Infinity;
    // All but the near ones are told by one product: the cosine of the farthest.
    const cos = Math.cos(ROUND.away / radius);
    for (let i = 0; i < s.population.length; i++) {
      this.d.set(s.points[3 * i], s.points[3 * i + 1], s.points[3 * i + 2]);
      if (at.dot(this.d) < cos) continue;
      const away = radius * 2 * Math.asin(Math.min(1, at.distanceTo(this.d) / 2));
      if (away < this.reach(i) && away < least) {
        here = i;
        least = away;
      }
      if (s.population[i] >= ROUND.people) round.push({ i, away });
    }
    round.sort((a, b) => a.away - b.away);
    return { here, round: round.filter(({ i }) => i !== here).slice(0, ROUND.most) };
  }

  /** The place at a unit direction, `wet` where its water is meant; and the settlements round it. */
  at(at: Readonly<Vec3d>, wet = false): { name: string; round: Near[] } {
    const { settlements: s, features: f } = this.graph;
    const { here, round } = this.look(at);
    const near = round.map(({ i, away }): Near => {
      this.d.set(s.points[3 * i], s.points[3 * i + 1], s.points[3 * i + 2]);
      return { name: s.names[i], bearing: bearingOf(at, this.d), away };
    });
    if (here >= 0) return { name: s.names[here], round: near };
    const cell = this.grid.cellOfDirection(at);
    const [relief, cover, land, water] = (['relief', 'cover', 'land', 'water'] as const).map(
      (layer) => f.layers[layer][cell] ?? -1,
    );
    const small = [relief, cover].filter((i) => i >= 0).sort((a, b) => f.size[a] - f.size[b])[0];
    const of = (wet ? [water, small, land] : [small, land, water]).find((i) => i >= 0);
    return { name: of === undefined ? '' : titled(f.names[of] ?? ''), round: near };
  }
}

/** The way from one unit direction to another, clockwise from north (rad). */
export function bearingOf(from: Readonly<Vec3d>, to: Readonly<Vec3d>): number {
  const north = new Vec3d(0, 1, 0).addScaled(from, -from.y);
  if (north.lengthSq() < 1e-12) return 0;
  const east = north.normalize().clone().cross(from);
  return Math.atan2(to.dot(east), to.dot(north));
}
