/**
 * The room left between what stands (P-065): every house, step, street, wall, door path and prop
 * of a plan as a rectangle, hashed, so that a thing is only set down where it fits.
 */
import { atan2, cos, hypot, sin } from '../../../core/exact';
import { SpatialHash } from '../geom';
import type { Poly } from '../geom';
import { footprint, footprintCorners, footprintsMeet } from './lines';
import type { Footprint } from './lines';

/** What a rectangle is, as a set of bits. */
export const Taken = {
  House: 1,
  Street: 2,
  /** The way from a door to the street, or the step before a door. */
  Path: 4,
  Terrace: 8,
  Wall: 16,
  Fence: 32,
  Prop: 64,
  /** Things a body walks through or over: flowers, a garden's beds. */
  Soft: 128,
  /** A house's steps and porches: nothing stands there, and one walks on them. */
  Step: 256,
  /** A garden gate: a way leads through its middle. */
  Gate: 512,
  All: 1023,
} as const;

export interface Claim extends Footprint {
  what: number;
  /** The prop it is, an index into the plan's, or −1. */
  prop: number;
}

export class Room {
  private readonly hash = new SpatialHash<Claim>(6);

  constructor(private readonly wet: (x: number, y: number) => boolean) {}

  take(what: number, f: Footprint, prop = -1): void {
    const c = footprintCorners(f);
    const xs = [c[0]!, c[2]!, c[4]!, c[6]!];
    const ys = [c[1]!, c[3]!, c[5]!, c[7]!];
    this.hash.addBox(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), {
      ...f,
      what,
      prop,
    });
  }

  /**
   * A strip of `half` m on each side of a line, the outsides of its bends included; it runs `ends` m
   * past the line's own ends.
   */
  strip(
    what: number,
    p: ArrayLike<number>,
    half: number,
    closed = false,
    ends = Math.min(half, 0.3),
  ): void {
    const n = p.length / 2;
    const least = Math.min(half, 0.3);
    /** How far a piece runs on past point `i`, between its neighbors `h` and `j`, to fill the corner. */
    const past = (h: number, i: number, j: number): number => {
      if (!closed && (h < 0 || j >= n)) return ends;
      const [a, o, b] = [2 * ((h + n) % n), 2 * i, 2 * (j % n)];
      const [ux, uy] = [p[o]! - p[a]!, p[o + 1]! - p[a + 1]!];
      const [vx, vy] = [p[b]! - p[o]!, p[b + 1]! - p[o + 1]!];
      const l = hypot(ux, uy) * hypot(vx, vy);
      if (l < 1e-9) return least;
      const c = Math.min(1, (ux * vx + uy * vy) / l);
      // The tangent of half the turn; a hairpin's corner is as wide as the strip.
      return Math.max(least, c <= 0 ? half : half * Math.sqrt((1 - c) / (1 + c)));
    };
    for (let i = 0; i + (closed ? 0 : 1) < n; i++) {
      const j = (i + 1) % n;
      const dx = p[2 * j]! - p[2 * i]!;
      const dy = p[2 * j + 1]! - p[2 * i + 1]!;
      const l = hypot(dx, dy);
      if (l < 1e-6) continue;
      const [e0, e1] = [past(i - 1, i, i + 1), past(i, j, i + 2)];
      const mid = (e1 - e0) / 2 / l;
      this.take(what, {
        x: 0.5 * (p[2 * i]! + p[2 * j]!) + mid * dx,
        y: 0.5 * (p[2 * i + 1]! + p[2 * j + 1]!) + mid * dy,
        ux: dx / l,
        uy: dy / l,
        hu: (l + e0 + e1) / 2,
        hv: half,
      });
    }
  }

  /** What of `mask` a rectangle meets with `gap` m to spare, as bits; 0 where it is free. */
  meets(f: Footprint, gap: number, mask: number = Taken.All): number {
    let hit = 0;
    const r = hypot(f.hu, f.hv) + Math.max(0, gap);
    this.hash.near(f.x, f.y, r, (c) => {
      if (c.what & mask & ~hit && footprintsMeet(f, c, gap)) hit |= c.what;
    });
    return hit;
  }

  /** Calls `f` for each claim of `mask` a rectangle meets with `gap` m to spare. */
  each(f: Footprint, gap: number, mask: number, call: (c: Claim) => void): void {
    this.hash.near(f.x, f.y, hypot(f.hu, f.hv) + Math.max(0, gap), (c) => {
      if (c.what & mask && footprintsMeet(f, c, gap)) call(c);
    });
  }

  /** Whether a rectangle lies on dry, free ground. */
  free(f: Footprint, gap = 0.1, mask: number = Taken.All): boolean {
    if (this.wet(f.x, f.y)) return false;
    const c = footprintCorners(f, 0.3);
    for (let i = 0; i < 8; i += 2) if (this.wet(c[i]!, c[i + 1]!)) return false;
    return !this.meets(f, gap, mask);
  }

  dry(x: number, y: number): boolean {
    return !this.wet(x, y);
  }
}

/** A rectangle between two points, `half` m to each side. */
export function between(ax: number, ay: number, bx: number, by: number, half: number): Footprint {
  return footprint(
    0.5 * (ax + bx),
    0.5 * (ay + by),
    atan2(by - ay, bx - ax),
    0.5 * hypot(bx - ax, by - ay),
    half,
  );
}

/** Whether all of a rectangle lies in a polygon. */
export function inside(
  f: Footprint,
  p: Poly,
  has: (x: number, y: number, p: Poly) => boolean,
): boolean {
  const c = footprintCorners(f);
  for (let i = 0; i < 8; i += 2) if (!has(c[i]!, c[i + 1]!, p)) return false;
  return true;
}

/** Half the reach of a garden gate's open leaf, to the back of the part (m). */
const LEAF = 0.45;
/** The room to a house an open leaf looks for, best first (m); a body is 0.56 m wide. */
const LEAF_ROOM = [0.75, 0.6, 0.4];

/**
 * The angle of a garden gate in a fence that runs along `line`: its leaf stands open to one side,
 * the roomier, so that a porch leaves a way past it.
 */
export function gateAngle(room: Room, x: number, y: number, line: number, stretch: number): number {
  const [c, s] = [cos(line), sin(line)];
  /** How many of the wishes the leaf fails on one side. */
  const tight = (side: number): number => {
    const leaf = footprint(x - side * s, y + side * c, line, 0.5 * stretch, LEAF);
    return LEAF_ROOM.filter((gap) => room.meets(leaf, gap, Taken.House)).length;
  };
  return tight(-LEAF) < tight(LEAF) ? line + Math.PI : line;
}
