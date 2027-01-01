/**
 * What lies on the ground where foes fell (WP-3.39): it is taken up by whoever steps to it, and is gone
 * after a while.
 */
import type { Vec3d } from '@nickelm/wanderglobe/core';

export const LYING = {
  /** One takes up what lies this near (m): who fights hand to hand has it at once. */
  reach: 4,
  /** And it lies so long (s). */
  stays: 300,
};

export interface Lies<T> {
  readonly id: string;
  /** The ground it lies on, a direction. */
  readonly at: Readonly<Vec3d>;
  readonly what: T;
  readonly until: number;
}

export class Lying<T> {
  private there: Lies<T>[] = [];

  constructor(private readonly radius: number) {}

  get all(): readonly Lies<T>[] {
    return this.there;
  }

  put(id: string, at: Readonly<Vec3d>, what: T, time: number): void {
    this.there.push({ id, at: at.clone().normalize(), what, until: time + LYING.stays });
  }

  /** What one standing at `spot` takes up now; what has lain too long goes. */
  take(spot: Readonly<Vec3d>, time: number): Lies<T>[] {
    const near = (l: Lies<T>) => l.at.distanceTo(spot) * this.radius <= LYING.reach;
    const taken = this.there.filter(near);
    this.there = this.there.filter((l) => !near(l) && time < l.until);
    return taken;
  }

  clear(): void {
    this.there = [];
  }
}
