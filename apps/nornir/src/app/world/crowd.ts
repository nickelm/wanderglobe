/**
 * Many animals at once, to measure what they cost (`?crowd=test`, WP-3.42). They stand in a fan ahead of
 * the hero, of every kind by turns, neutral and each for itself: all of them are in the picture, which is
 * the worst a wood can do. However many are asked for, they are spread alike from near to far.
 */
import type { Vec3d } from '@nickelm/wanderglobe/core';
import { offsetPoint } from '@nickelm/wanderglobe/edits';
import type { Haunt, Unmade } from '../../game/director';
import { BEAST_IDS } from '../../game/wolves';
import type { WorldGroup, WorldGroups } from './worldGroups';

export const FAN = {
  /** How near and how far (m), and how wide to each side (degrees). */
  near: 9,
  far: 110,
  wide: 32,
  /** So many come in one step, and so many places are tried for each. */
  atOnce: 2,
  tries: 400,
} as const;

const KINDS: readonly Haunt['kind'][] = [...BEAST_IDS, 'varg'];
const frac = (x: number): number => x - Math.floor(x);

/** The place tried `k`-th: how far ahead (m), and how far round from the heading (rad). */
export function inFan(k: number): { far: number; round: number } {
  // Two steps that never fall into rows, and as many to each square meter near as far.
  const [u, v] = [frac(0.5 + k * 0.7548776662), frac(0.5 + k * 0.5698402911)];
  const { near, far, wide } = FAN;
  return {
    far: Math.sqrt(near * near + u * (far * far - near * near)),
    round: ((2 * v - 1) * wide * Math.PI) / 180,
  };
}

export class Crowd {
  private groups: WorldGroup[] = [];
  private wanted = 0;
  private tried = 0;
  private from: { spot: Vec3d; heading: number } | null = null;

  constructor(
    private readonly host: Pick<WorldGroups, 'spawn' | 'dismiss'>,
    private readonly radius: number,
  ) {}

  get standing(): number {
    return this.groups.length;
  }

  /** Whether all came that were asked for, or no place was left for the rest. */
  get complete(): boolean {
    return this.standing >= this.wanted || this.tried >= FAN.tries;
  }

  gather(n: number, spot: Readonly<Vec3d>, heading: number): void {
    this.clear();
    this.wanted = n;
    this.from = { spot: spot.clone(), heading };
  }

  clear(): void {
    for (const g of this.groups) this.host.dismiss(g);
    this.groups = [];
    this.wanted = this.tried = 0;
  }

  step(): void {
    if (!this.from) return;
    const { spot, heading } = this.from;
    for (let i = 0; i < FAN.atOnce && !this.complete; i++) {
      const { far, round } = inFan(this.tried);
      const a = heading + round;
      const d = offsetPoint(spot, 0, far * Math.cos(a), far * Math.sin(a), this.radius);
      const made: WorldGroup | Unmade = this.host.spawn({
        id: `crowd-${this.tried}`,
        dir: [d.x, d.y, d.z],
        kind: KINDS[this.standing % KINDS.length]!,
        count: 1,
        level: 1,
        temper: 'neutral',
        range: 6,
      });
      if (made === 'wait') return;
      this.tried++;
      if (made !== 'never') this.groups.push(made);
    }
  }
}
