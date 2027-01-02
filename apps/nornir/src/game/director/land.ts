/**
 * Who lives round a start (WP-3.43): its sheet, which was laid by hand, the life of the land on all the
 * ground between, and the lairs at what stands there. So far this reaches as far as `LAND.reach`; the rest
 * of the world follows with WP-3.45.
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { WorldSeed } from '@nickelm/wanderglobe/core';
import type { Country } from './country';
import type { Haunt, Haunts } from './haunts';
import type { Ground } from './hunting';
import { lairOf } from './lairs';
import type { Landmarks } from './lairs';
import type { SheetHaunts, SheetPlace } from './sheet';
import { Wild } from './wild';

export const LAND = {
  /** How far from the village the land is filled (m). */
  reach: 5_000,
  /** How far beside a ground of the sheet others live (m). */
  beside: 45,
} as const;

export class Land implements Pick<Haunts, 'near'> {
  readonly fires: SheetHaunts['fires'];
  readonly grounds: readonly Ground[];
  private readonly wild: Wild;
  /** Whether somebody of the sheet has a place, or it is beyond the land that is filled. */
  private readonly taken: (d: Readonly<Vec3d>) => boolean;
  /** Who lives at each landmark met so far. */
  private readonly lairs = new Map<string, readonly Haunt[]>();

  constructor(
    readonly sheet: SheetHaunts,
    private readonly world: { readonly seed: WorldSeed; readonly radius: number },
    private readonly country: Pick<Country, 'outside' | 'levelAt' | 'biomeAt'>,
    private readonly marks: Landmarks = () => [],
  ) {
    this.fires = sheet.fires;
    this.grounds = sheet.grounds;
    const { radius } = world;
    const middle = sheet.at([0, 0]);
    this.taken = (d) =>
      middle.distanceTo(d) * radius > LAND.reach ||
      sheet.grounds.some((g) => g.at.distanceTo(d) * radius < g.over + LAND.beside);
    this.wild = new Wild(world, country, this.taken);
  }

  near(x: number, y: number, z: number, reach: number): Haunt[] {
    return [
      ...this.sheet.near(x, y, z, reach),
      ...this.wild.near(x, y, z, reach),
      ...this.atMarks(new Vec3d(x, y, z), reach),
    ];
  }

  private *atMarks(at: Vec3d, reach: number): Generator<Haunt> {
    const { world, country, lairs } = this;
    for (const mark of this.marks(at, reach)) {
      let who = lairs.get(mark.key);
      if (!who) {
        who = this.taken(mark.at) ? [] : lairOf(mark, world.seed, country, world.radius);
        lairs.set(mark.key, who);
      }
      yield* who;
    }
  }

  foundAt(spot: Readonly<Vec3d>): SheetPlace | null {
    return this.sheet.foundAt(spot);
  }

  placeOf(haunt: string): SheetPlace | null {
    return this.sheet.placeOf(haunt);
  }
}
