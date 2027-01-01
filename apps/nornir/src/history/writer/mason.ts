/** The hand that builds in stone and earth: for the small remains (`remains.ts`) and the villas (`villa.ts`). */
import type { Vec3d } from '@nickelm/wanderglobe/core';
import type { Rng } from '@nickelm/wanderglobe/core';
import { bermOperator } from '@nickelm/wanderglobe/edits';
import type { EditOperator } from '@nickelm/wanderglobe/edits';
import { lerp, sine } from '../maths';
import type { TraceState } from '../record/types';
import { offsetBy } from './site';
import type { Clearing, Stone } from './writer';

const PI = Math.PI;
const cosine = (x: number): number => sine(x + PI / 2);

/** What the years leave of the height of walls, and of their number. */
const LEFT_OF_WALLS: Record<TraceState, readonly [tall: number, kept: number]> = {
  standing: [1, 0.95],
  weathered: [0.8, 0.85],
  broken: [0.6, 0.72],
  overgrown: [0.42, 0.6],
  buried: [0.32, 0.5],
};

/** Sets stones and earth down in meters from a place's middle, x to its right and y ahead of it. */
export class Mason {
  readonly stones: Stone[] = [];
  readonly operators: EditOperator[] = [];
  /** Where no tree stands, though grass does. */
  readonly clear: (Clearing & { grown: true })[] = [];
  readonly tall: number;
  private readonly kept: number;
  private readonly s: number;
  private readonly c: number;

  constructor(
    readonly center: Vec3d,
    readonly heading: number,
    readonly state: TraceState,
    readonly R: number,
    readonly ref: number,
    readonly r: Rng,
  ) {
    [this.tall, this.kept] = LEFT_OF_WALLS[state];
    this.s = sine(heading);
    this.c = cosine(heading);
  }

  at(x: number, y: number): Vec3d {
    return offsetBy(this.center, x * this.c + y * this.s, y * this.c - x * this.s, this.R);
  }

  put(x: number, y: number, turn: number, stone: Omit<Stone, 'dir' | 'heading'>): void {
    const d = this.at(x, y);
    this.stones.push({ dir: [d.x, d.y, d.z], heading: this.heading + turn, ...stone });
  }

  /** A stretch of wall, `turn` from the way ahead; some have gone, and all are lower than they were. */
  wall(x: number, y: number, turn: number, long: number, thick: number, tall: number): void {
    if (this.r.nextFloat() > this.kept) return;
    const height = Math.max(0.28, tall * this.tall * this.r.range(0.65, 1));
    const lean = this.r.range(-0.05, 0.05);
    this.put(x, y, turn, { size: [long, thick, height], lean, shape: 'wall', what: 'wall' });
  }

  /** A room's four walls, with a door in the middle of one long side. */
  room(x: number, y: number, along: number, across: number, tall: number, thick = 0.75): void {
    const side = along - 1.1;
    for (const e of [-1, 1]) {
      this.wall(x, y + e * along, PI / 2, 2 * across, thick, tall);
      this.wall(x - across, y + (e * along) / 2, 0, along, thick, tall);
      this.wall(x + across, y + e * (along - side / 2), 0, side, thick, tall);
    }
  }

  /** Keeps trees, but not grass, `reach` m off the line ahead from `-along` to `along`. */
  open(reach: number, along = 0): void {
    const end = (y: number): [number, number, number] => {
      const d = this.at(0, y);
      return [d.x, d.y, d.z];
    };
    this.clear.push({ a: end(-along), b: end(along), reach, grown: true });
  }

  /** A stone set upright: it may lean, and rarely lies. */
  upright(x: number, y: number, turn: number, wide: number, thick: number, tall: number): void {
    if (this.r.nextFloat() > lerp(this.kept, 1, 0.6)) return;
    const lean = this.r.range(-0.16, 0.16) * (1.5 - this.tall);
    this.put(x, y, turn, { size: [wide, thick, tall], lean, shape: 'standing', what: 'marker' });
  }

  boulder(x: number, y: number, size: number): void {
    const { r } = this;
    this.put(x, y, r.range(0, PI), {
      size: [size * r.range(0.9, 1.5), size * r.range(0.7, 1), size * r.range(0.4, 0.7)],
      lean: r.range(-0.2, 0.2),
      shape: 'boulder',
      what: 'kerb',
    });
  }

  /** What fell from the walls, round a place. */
  rubble(x: number, y: number, far: number, n: number): void {
    for (let k = 0; k < n; k++)
      this.boulder(
        x + this.r.range(-far, far),
        y + this.r.range(-far, far),
        this.r.range(0.4, 0.9),
      );
  }

  /** A bank of earth round the middle, open ahead: `points` directions, a turn from the way ahead each. */
  bank(corners: number, far: number, tall: number, gate: number): void {
    const earth = tall * lerp(1, this.tall, 0.8);
    const n = 24;
    const open = gate / 2 / far;
    const points = new Float64Array(n * 3);
    const height = new Float64Array(n);
    for (let q = 0; q < n; q++) {
      const a = lerp(open, 2 * PI - open, q / (n - 1));
      // A square with round corners, or a ring.
      const k =
        corners === 4 ? Math.min(1.3, 1 / Math.max(Math.abs(sine(a)), Math.abs(cosine(a)))) : 1;
      const d = this.at(far * k * sine(a), far * k * cosine(a));
      points.set([d.x, d.y, d.z], q * 3);
      height[q] = Math.max(0.05, earth * Math.min(1, q, n - 1 - q) * this.r.range(0.85, 1.1));
    }
    // Its crest is wider than the ground's facets of 3 m, or it would show as a row of humps.
    const tan = 0.42;
    this.operators.push(
      bermOperator(
        {
          points,
          height,
          top: new Float64Array(n).fill(1.9),
          tan: new Float64Array(n).fill(tan),
          reach: (1.4 * tall) / tan,
        },
        this.ref,
      ),
    );
  }
}
