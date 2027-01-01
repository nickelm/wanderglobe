/**
 * What stands near enough to be looked for (P-084, WP-2.291b): in a settlement its middle, its inns, guild
 * halls and temples, and outside the ruins the history left. The compass shows the way to each. Plain
 * data; the page says which settlements and sites are laid.
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { GrownPlan } from '@nickelm/wanderglobe/settlements';
import type { SightId } from '../interface/view';
import { bearingOf } from './placeNames';
import type { Near } from './placeNames';

/**
 * How near each has to be (m), when one is there and needs no way, and how many there are at the most. A
 * ruin may lie more than a kilometer from the spot its land is named for (`Site.reach`).
 */
export const SIGHTS = { there: 12, inTown: 500, ruin: 3000, most: 6 };

/** A settlement as it is laid out round the player, its plan null until then. */
export interface TownNear {
  readonly center: Readonly<Vec3d>;
  readonly reach: number;
  readonly plan: { readonly name: string; readonly grown?: { readonly grown: Grown } } | null;
}
/** A ruin of the history, where it was laid. */
export interface RuinNear {
  readonly name: string;
  readonly at: Readonly<Vec3d>;
}

export interface Sight extends Near {
  readonly kind: SightId;
  /** A word or two for under its mark. */
  readonly tag: string;
}

type Grown = Pick<GrownPlan['grown'], 'houses' | 'walk'>;

/** The houses one looks for, and what their marks are called. */
const HOUSES: Readonly<Partial<Record<string, readonly [kind: SightId, tag: string]>>> = {
  inn: ['inn', 'Inn'],
  guildhall: ['guild', 'Guild hall'],
  temple: ['temple', 'Temple'],
};

interface Spot {
  readonly kind: SightId;
  readonly tag: string;
  readonly name: string;
  readonly at: Readonly<Vec3d>;
}

/** A direction so many meters east and north of another, near enough for a town. */
function beside(from: Readonly<Vec3d>, east: number, north: number, radius: number): Vec3d {
  const up = new Vec3d(0, 1, 0).addScaled(from, -from.y);
  if (up.lengthSq() < 1e-12) return from.clone();
  up.normalize();
  const right = up.clone().cross(from);
  return from
    .clone()
    .addScaled(right, east / radius)
    .addScaled(up, north / radius)
    .normalize();
}

/** Where a settlement's people meet: its square or green nearest to the middle, else the middle (m). */
function middleOf(grown: Grown | undefined): readonly [x: number, y: number] {
  const open = (grown?.walk.areas ?? [])
    .filter((a) => (a.kind === 'square' || a.kind === 'green') && a.outline.length > 0)
    .map(({ outline: o }) => {
      const at = [0, 0] as [number, number];
      for (let i = 0; i < o.length; i++) at[i % 2] += (2 * o[i]) / o.length;
      return at;
    });
  return open.sort((a, b) => Math.hypot(...a) - Math.hypot(...b))[0] ?? [0, 0];
}

/** What one looks for in a settlement. */
function spotsIn({ center, plan }: TownNear, radius: number): readonly Spot[] {
  if (!plan) return [];
  const { name } = plan;
  const grown = plan.grown?.grown;
  const middle = beside(center, ...middleOf(grown), radius);
  const spots: Spot[] = [
    { kind: 'center', tag: 'Center', name: `The middle of ${name}`, at: middle },
  ];
  for (const h of grown?.houses ?? []) {
    const [kind, tag] = HOUSES[h.type] ?? [];
    if (!kind || !tag || h.state === 'ruined' || h.state === 'burnt') continue;
    spots.push({ kind, tag, name: h.name ?? tag, at: beside(center, h.x, h.y, radius) });
  }
  return spots;
}

/** The nearest of each kind, the nearest first. */
export class Landmarks {
  private readonly known = new WeakMap<object, readonly Spot[]>();

  constructor(
    private readonly radius: number,
    private readonly towns: (at: Readonly<Vec3d>, reach: number) => readonly TownNear[],
    private readonly ruins: (at: Readonly<Vec3d>, reach: number) => readonly RuinNear[],
  ) {}

  private of(town: TownNear): readonly Spot[] {
    if (!town.plan) return [];
    let spots = this.known.get(town.plan);
    if (!spots) this.known.set(town.plan, (spots = spotsIn(town, this.radius)));
    return spots;
  }

  near(at: Readonly<Vec3d>): Sight[] {
    const away = (d: Readonly<Vec3d>): number => this.radius * at.distanceTo(d);
    const all: Sight[] = [];
    const see = ({ kind, tag, name, at: d }: Spot, reach: number): void => {
      const m = away(d);
      if (m >= SIGHTS.there && m <= reach)
        all.push({ kind, tag, name, bearing: bearingOf(at, d), away: m });
    };
    for (const town of this.towns(at, 1))
      for (const spot of this.of(town)) see(spot, Math.max(SIGHTS.inTown, town.reach));
    for (const { name, at: d } of this.ruins(at, SIGHTS.ruin))
      see({ kind: 'ruin', tag: 'Ruin', name, at: d }, SIGHTS.ruin);
    all.sort((a, b) => a.away - b.away);
    const kinds = new Set<SightId>();
    return all.filter(({ kind }) => !kinds.has(kind) && kinds.add(kind)).slice(0, SIGHTS.most);
  }
}
