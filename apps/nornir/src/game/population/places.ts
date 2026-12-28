/**
 * Where in a cell someone is in a given hour, on the ground and in words.
 *
 * Everyone keeps to one settlement of their cell (`baseOf`), and an hour's activity puts them at one
 * of a few places round it: its inn, its hunting grounds, its roads. A journey to another cell takes
 * its time: the traveler is on the straight line between the two settlements, at `speed`, until the
 * hour of arrival. So from one hour to the next nobody is ever farther than a rider gets.
 */
import { sine } from '../../history/maths';
import { FOR } from './draws';
import type { Lots } from './draws';
import type { Heroes } from './heroes';
import { ACTIVITIES, POPULATION } from './numbers';
import type { Activity } from './numbers';
import { metersBetween } from './region';
import type { Cell, Direction, Hamlet, Region } from './region';

const unit = (x: number, y: number, z: number): Direction => {
  const l = Math.sqrt(x * x + y * y + z * z);
  return [x / l, y / l, z / l];
};

/** A point `meters` from `d` at an angle (radians) round it. */
function off(d: Direction, meters: number, angle: number, radius: number): Direction {
  // Any axis not along d gives two tangents.
  const [ax, ay, az] = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const e = unit(ay * d[2] - az * d[1], az * d[0] - ax * d[2], ax * d[1] - ay * d[0]);
  const n = [d[1] * e[2] - d[2] * e[1], d[2] * e[0] - d[0] * e[2], d[0] * e[1] - d[1] * e[0]];
  const s = (meters / radius) * sine(angle);
  const c = (meters / radius) * sine(angle + Math.PI / 2);
  return unit(d[0] + c * e[0] + s * n[0], d[1] + c * e[1] + s * n[1], d[2] + c * e[2] + s * n[2]);
}

export const RESTING = ACTIVITIES.indexOf('resting');
export const TRAVELING = ACTIVITIES.indexOf('traveling');

export class Places {
  constructor(
    private readonly region: Region,
    private readonly heroes: Heroes,
    private readonly lots: Lots,
  ) {}

  /** The settlement a person keeps to in a cell, larger ones more often. */
  baseOf(key: number, cell: number): number {
    const { settlements, people } = this.region.cells[cell];
    let left = this.lots.at(FOR.base, key, cell) * people;
    for (let i = 0; i < settlements.length; i++) if ((left -= settlements[i].people) < 0) return i;
    return 0;
  }
  base(i: number, cell = this.heroes.cell[i]): Hamlet {
    return this.region.cells[cell].settlements[this.baseOf(this.heroes.key(i), cell)];
  }

  /** The hour a hero's last journey ends or ended. */
  arrival(i: number): number {
    const h = this.heroes;
    if (h.from[i] === h.cell[i]) return h.moved[i];
    const { radius } = this.region;
    const far = metersBetween(this.base(i, h.from[i]).dir, this.base(i).dir, radius);
    return h.moved[i] + Math.ceil(far / POPULATION.speed / 3600);
  }
  /** From the hour they are told to go: they set out with the next (`moved`). */
  isOnTheWay(i: number, hour: number): boolean {
    return hour < this.arrival(i);
  }
  /** The cell whose ground they are on, or will be when they arrive. */
  private cellAt(i: number, hour: number): number {
    const h = this.heroes;
    return hour < h.moved[i] ? h.from[i] : h.cell[i];
  }
  /** On the road this hour. */
  isTraveling(i: number, hour: number): boolean {
    return hour >= this.heroes.moved[i] && this.isOnTheWay(i, hour);
  }

  /** Where someone at an activity is in an hour. */
  at(i: number, activity: number, hour: number): Direction {
    const h = this.heroes;
    const { radius } = this.region;
    const cell = this.cellAt(i, hour);
    const base = this.base(i, cell);
    if (this.isTraveling(i, hour)) {
      const a = this.base(i, h.from[i]).dir;
      const b = base.dir;
      const t = ((hour - h.moved[i]) * 3600 * POPULATION.speed) / metersBetween(a, b, radius);
      return unit(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
    }
    if (activity === RESTING) return base.dir;
    // Three places to a settlement for each activity: whoever does the same thing may meet.
    const which = Math.floor(3 * this.lots.at(FOR.place, h.key(i), hour));
    const spot = cell * 256 + this.baseOf(h.key(i), cell);
    const u = this.lots.at(FOR.look, spot, activity, which);
    const v = this.lots.at(FOR.look, spot, activity, which + 3);
    return off(base.dir, POPULATION.round * (0.3 + 0.7 * u), 2 * Math.PI * v, radius);
  }

  words(i: number, activity: number, hour: number): string {
    const h = this.heroes;
    const cell = this.cellAt(i, hour);
    const to = this.near(cell, this.base(i, cell));
    if (this.isTraveling(i, hour))
      return `on the road from ${this.near(h.from[i], this.base(i, h.from[i]))} to ${to}`;
    const open = this.base(i, cell).id < 0;
    const said: Record<Activity, string> = {
      resting: open ? `at a campfire in ${to}` : `at the inn of ${to}`,
      hunting: open ? `hunting in ${to}` : `hunting in the country round ${to}`,
      questing: open ? `on an errand in ${to}` : `on an errand for the people of ${to}`,
      delving: open ? `under the ground in ${to}` : `under the ground near ${to}`,
      traveling: open ? `on a path in ${to}` : `on the road by ${to}`,
      skirmishing: open ? `in a skirmish in ${to}` : `in a skirmish near ${to}`,
    };
    return said[ACTIVITIES[activity]];
  }

  /** A settlement by name; empty country by the nearest name. */
  near(cell: number, base: Hamlet = this.region.cells[cell].settlements[0]): string {
    if (base.id >= 0) return base.name;
    const { cells, radius } = this.region;
    let best: Cell | undefined;
    for (const c of cells)
      if (
        c.settlements[0].id >= 0 &&
        (!best ||
          metersBetween(c.dir, base.dir, radius) < metersBetween(best.dir, base.dir, radius))
      )
        best = c;
    return `the empty country beyond ${best?.settlements[0].name ?? 'the last farm'}`;
  }
}
