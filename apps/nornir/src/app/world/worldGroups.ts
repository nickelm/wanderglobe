/**
 * The groups of foes in the walk (WP-3.22b): the director's haunts come to life here (`WakeHost`, WP-3.22a),
 * vargar with the wolves' host and everybody else with the foes'. One comes once the finest ground is in
 * where it lives; what it looks like and how it decides is drawn by its haunt's own name, so that the same
 * people live there at every visit.
 */
import { rng, Vec3d } from '@nickelm/wanderglobe/core';
import { offsetPoint } from '@nickelm/wanderglobe/edits';
import { campOn } from '../../game/director';
import type { CampGround, Haunt, Haunts, Unmade, WakeHost } from '../../game/director';
import type { FoeGroup } from '../../game/foes';
import { isBeast } from '../../game/wolves';
import type { BeastId, WolfPack } from '../../game/wolves';
import type { FoeHost } from '../proving/foeHost';
import type { WolfHost } from '../proving/wolfHost';

export type WorldGroup = { pack: WolfPack } | { foes: FoeGroup };
const bodies = (g: WorldGroup) => ('pack' in g ? g.pack.wolves : g.foes.foes);
/** Whether a fighter is of a group. */
export const holds = (g: WorldGroup, id: string): boolean => bodies(g).some((f) => f.id === id);

/** What a group is made of. */
type Lodging = Pick<
  Haunt,
  'id' | 'dir' | 'kind' | 'people' | 'count' | 'level' | 'temper' | 'range' | 'close' | 'way'
>;
/** One to try a fight with. */
export type Asked = Pick<Haunt, 'kind' | 'people'> & { count?: number };

/**
 * Where those that are asked for stand: the first so far ahead, each so much farther, and aside (m);
 * where nobody can stand, so much farther again, so many times.
 */
const AHEAD = { first: 50, next: 60, aside: 12, on: 90, tries: 8 } as const;
const USUAL = 2;
/** One who is alone wanders this far round its place (m), where the director does not say. */
const ALONE = 6;
/** Of a camp of so many one keeps watch, up and down so long a line so far outside it (m). */
const SENTRY = { from: 3, out: 11, half: 14 } as const;

/** The line the watch of a camp walks, the same at every visit; none for a smaller group. */
export function sentryWay(
  key: string,
  home: Readonly<Vec3d>,
  count: number,
  radius: number,
): Vec3d[] | undefined {
  if (count < SENTRY.from) return undefined;
  const bearing = 2 * Math.PI * rng(key, 'nornir-sentry').nextFloat();
  return [-SENTRY.half, SENTRY.half].map((aside) =>
    offsetPoint(home, bearing, SENTRY.out, aside, radius),
  );
}

export interface GroupsGround {
  query(): CampGround | null;
  /** Whether the finest ground is in; asks for it. */
  ready(d: Readonly<Vec3d>): boolean;
  /** The first animal of its kind is about to come, whose figure is to be fetched. */
  first(animal: BeastId | 'varg'): void;
}

export class WorldGroups implements WakeHost<WorldGroup> {
  /** How far a place is from the houses (m), which the director knows. */
  outside: Haunts['outside'] = () => Infinity;
  private asked: { tries: number; lodging: (again: number) => Lodging }[] = [];
  /** Those of them that came. */
  private came: WorldGroup[] = [];
  private readonly met = new Set<BeastId | 'varg'>();

  constructor(
    private readonly wolves: WolfHost,
    private readonly foes: FoeHost,
    private readonly ground: GroupsGround,
  ) {}

  spawn(haunt: Lodging): WorldGroup | Unmade {
    const { wolves, foes, ground } = this;
    const on = ground.query();
    if (!on) return 'wait';
    const home = campOn(on, this, haunt, foes.ground.radius);
    if (typeof home === 'string') return home;
    if (!ground.ready(home)) return 'wait';
    const { kind, people, count, level, temper, range, id: key } = haunt;

    const beast = isBeast(kind) ? kind : undefined;
    if (!isBeast(kind) && kind !== 'varg' && kind !== 'jattevarg') {
      const way =
        haunt.way?.map((d) => new Vec3d(...d)) ?? sentryWay(key, home, count, foes.ground.radius);
      const own = range ?? (count === 1 ? ALONE : undefined);
      return { foes: foes.spawn(kind, home, { count, people, level, key, range: own, way }) };
    }
    const animal = beast ?? 'varg';
    if (!this.met.has(animal)) ground.first(animal);
    this.met.add(animal);
    const leader = kind === 'jattevarg';
    return { pack: wolves.spawn(home, count, { leader, level, key, beast, temper, range }) };
  }

  /** One that roams has gone on. People do not, so far. */
  move(g: WorldGroup, [x, y, z]: Haunt['dir']): void {
    if ('pack' in g) this.wolves.rules.moveHome(g.pack, new Vec3d(x, y, z));
  }

  dismiss(g: WorldGroup): void {
    if ('pack' in g) this.wolves.dismiss(g.pack);
    else this.foes.dismiss(g.foes);
  }

  living(g: WorldGroup): number {
    return bodies(g).filter((f) => !f.removed && !f.fighter.dead).length;
  }

  fighting(g: WorldGroup): boolean {
    return bodies(g).some((f) => !f.fighter.dead && f.fighter.inCombat);
  }

  /** Groups to try a fight with (`?foes=`): each ahead of `spot`, as its ground comes in, and none of those before. */
  ahead(asks: readonly Asked[], spot: Readonly<Vec3d>, heading: number, level: number): void {
    const { first, next, aside, on } = AHEAD;
    for (const g of this.came) this.dismiss(g);
    this.came = [];
    const from = new Vec3d(spot.x, spot.y, spot.z);
    this.asked = asks.map(({ kind, people, count = USUAL }, i) => ({
      tries: 0,
      lodging: (again) => {
        const far = first + next * i + on * again;
        const d = offsetPoint(from, heading, far, i % 2 ? aside : -aside, this.foes.ground.radius);
        return { id: `asked-${i}`, dir: [d.x, d.y, d.z], kind, people, count, level };
      },
    }));
  }

  step(): void {
    const next = this.asked[0];
    if (!next) return;
    const made = this.spawn(next.lodging(next.tries));
    if (made === 'wait') return;
    if (made === 'never' && ++next.tries < AHEAD.tries) return;
    if (made === 'never') console.warn('No ground here for a group that was asked for.');
    else this.came.push(made);
    this.asked.shift();
  }

  forget(): void {
    this.asked = [];
    this.came = [];
  }
}
